<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Schemas\SchemaValidator;
use App\Ai\Support\TaskTimeouts;
use Closure;
use Throwable;

/** NFR-AI-01/02/04: panggil LLM, validasi skema, ulang sesuai jatah. */
final class LlmService
{
    public function __construct(
        private readonly LlmProviderInterface $provider,
        private readonly PromptLoader $prompts,
        private readonly array $retries = ['indicator_scoring' => 2],
        private readonly TaskTimeouts $taskTimeouts = new TaskTimeouts,
    ) {}

    /** @param Closure(array):bool|null $check aturan tambahan di luar skema */
    public function run(string $task, array $vars, ?Closure $check = null): array
    {
        $timeoutSeconds = $this->taskTimeouts->secondsFor($task);
        $deadline = hrtime(true) + ($timeoutSeconds * 1_000_000_000);
        $prompt = $this->prompts->load($task, $vars);
        $attempts = 1 + ($this->retries[$task] ?? 1);

        for ($i = 0; $i < $attempts; $i++) {
            $remainingNanoseconds = $deadline - hrtime(true);
            $remainingSeconds = $remainingNanoseconds > 0
                ? intdiv($remainingNanoseconds, 1_000_000_000)
                : 0;
            if ($remainingSeconds < 1) {
                throw new AiUnavailable('AI_TIMEOUT');
            }

            try {
                $raw = $this->provider->complete($prompt['system'], $prompt['user'], $prompt['schema'], [
                    'temperature' => $prompt['temperature'],
                    'timeout' => $remainingSeconds,
                ]);
            } catch (Throwable $e) {
                $code = hrtime(true) >= $deadline ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE';

                throw new AiUnavailable($code, 0, $e);
            }

            if (hrtime(true) >= $deadline) {
                throw new AiUnavailable('AI_TIMEOUT');
            }

            $json = preg_replace('/^\s*```(?:json)?|```\s*$/', '', $raw) ?? $raw;
            $data = json_decode(trim($json), true);
            $isValid = is_array($data)
                && ! SchemaValidator::validate($data, $prompt['schema'])
                && (! $check || $check($data));

            if (hrtime(true) >= $deadline) {
                throw new AiUnavailable('AI_TIMEOUT');
            }

            if ($isValid) {
                return ['model_version' => $this->provider->id().'/'.$prompt['name'], 'data' => $data];
            }
        }
        throw new AiOutputInvalid('AI_OUTPUT_INVALID');
    }
}
