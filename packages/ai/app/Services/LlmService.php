<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Schemas\SchemaValidator;
use Closure;
use Throwable;

/** NFR-AI-01/02/04: panggil LLM, validasi skema, ulang sesuai jatah. */
final class LlmService
{
    public function __construct(
        private readonly LlmProviderInterface $provider,
        private readonly PromptLoader $prompts,
        private readonly array $retries = ['indicator_scoring' => 2],
        private readonly int $timeoutSeconds = 25,
    ) {}

    /** @param Closure(array):bool|null $check aturan tambahan di luar skema */
    public function run(string $task, array $vars, ?Closure $check = null): array
    {
        $prompt = $this->prompts->load($task, $vars);
        $attempts = 1 + ($this->retries[$task] ?? 1);

        for ($i = 0; $i < $attempts; $i++) {
            try {
                $raw = $this->provider->complete($prompt['system'], $prompt['user'], $prompt['schema'], [
                    'temperature' => $prompt['temperature'],
                    'timeout' => $this->timeoutSeconds,
                ]);
            } catch (Throwable $e) {
                throw new AiUnavailable('AI_UNAVAILABLE', 0, $e);
            }
            $json = preg_replace('/^\s*```(?:json)?|```\s*$/', '', $raw) ?? $raw;
            $data = json_decode(trim($json), true);
            if (is_array($data) && ! SchemaValidator::validate($data, $prompt['schema']) && (! $check || $check($data))) {
                return ['model_version' => $this->provider->id() . '/' . $prompt['name'], 'data' => $data];
            }
        }
        throw new AiOutputInvalid('AI_OUTPUT_INVALID');
    }
}
