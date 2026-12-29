<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Providers\UsageAwareLlmProvider;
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
        private readonly ?CostLogger $costLogger = null,
        private readonly ?AiCallMetadata $callMetadata = null,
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

            $callStartedAt = hrtime(true);

            try {
                $raw = $this->provider->complete($prompt['system'], $prompt['user'], $prompt['schema'], [
                    'temperature' => $prompt['temperature'],
                    'timeout' => $remainingSeconds,
                ]);
            } catch (Throwable $e) {
                $durationMs = (int) ((hrtime(true) - $callStartedAt) / 1_000_000);
                $errorCode = hrtime(true) >= $deadline ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE';
                $this->costLogger?->record($task, null, null, null, $durationMs, 'error', $errorCode);

                throw new AiUnavailable($errorCode, 0, $e);
            }

            $providerModel = $this->provider->id();
            $modelVersion = $providerModel.'/'.$prompt['name'];
            $usage = $this->provider instanceof UsageAwareLlmProvider ? $this->provider->usage() : null;
            $durationMs = (int) ((hrtime(true) - $callStartedAt) / 1_000_000);

            if (hrtime(true) >= $deadline) {
                $this->costLogger?->record($task, $modelVersion, $providerModel, $usage, $durationMs, 'error', 'AI_TIMEOUT');

                throw new AiUnavailable('AI_TIMEOUT');
            }

            $json = preg_replace('/^\s*```(?:json)?|```\s*$/', '', $raw) ?? $raw;
            $data = json_decode(trim($json), true);
            $isValid = is_array($data)
                && ! SchemaValidator::validate($data, $prompt['schema'])
                && (! $check || $check($data));

            if (hrtime(true) >= $deadline) {
                $this->costLogger?->record($task, $modelVersion, $providerModel, $usage, $durationMs, 'error', 'AI_TIMEOUT');

                throw new AiUnavailable('AI_TIMEOUT');
            }

            $cost = $this->costLogger?->record(
                $task,
                $modelVersion,
                $providerModel,
                $usage,
                $durationMs,
                $isValid ? 'success' : 'invalid_output',
                $isValid ? null : 'AI_OUTPUT_INVALID',
            );

            if ($isValid) {
                $this->callMetadata?->set([
                    'model_version' => $modelVersion,
                    'input_tokens' => $usage?->inputTokens,
                    'output_tokens' => $usage?->outputTokens,
                    'estimated_cost_usd' => $cost,
                ]);

                return ['model_version' => $modelVersion, 'data' => $data];
            }
        }

        throw new AiOutputInvalid('AI_OUTPUT_INVALID');
    }
}
