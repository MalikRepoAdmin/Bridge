<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Providers\LlmUsage;
use Illuminate\Support\Facades\Log;

final class CostLogger
{
    public function record(
        string $task,
        ?string $modelVersion,
        ?string $providerModel,
        ?LlmUsage $usage,
        int $durationMs,
        string $status,
        ?string $errorCode = null,
    ): ?float {
        $inputTokens = $usage?->inputTokens;
        $outputTokens = $usage?->outputTokens;
        $cost = $this->estimateCost($providerModel, $inputTokens, $outputTokens);

        Log::info('ai.llm.request', [
            'request_id' => request()->header('X-Request-ID') ?: null,
            'task' => $task,
            'model_version' => $modelVersion,
            'input_tokens' => $inputTokens,
            'output_tokens' => $outputTokens,
            'estimated_cost_usd' => $cost,
            'duration_ms' => max(0, $durationMs),
            'status' => $status,
            'error_code' => $errorCode,
        ]);

        return $cost;
    }

    private function estimateCost(?string $providerModel, ?int $inputTokens, ?int $outputTokens): ?float
    {
        if ($providerModel === null || $inputTokens === null || $outputTokens === null) {
            return null;
        }

        $pricing = (array) config('bridge_ai.model_pricing', []);
        $rates = $pricing[$providerModel] ?? null;

        if (! is_array($rates)
            || ! is_numeric($rates['input_usd_per_million_tokens'] ?? null)
            || ! is_numeric($rates['output_usd_per_million_tokens'] ?? null)) {
            return null;
        }

        $cost = ($inputTokens * (float) $rates['input_usd_per_million_tokens']
            + $outputTokens * (float) $rates['output_usd_per_million_tokens']) / 1_000_000;

        return round($cost, 10);
    }
}
