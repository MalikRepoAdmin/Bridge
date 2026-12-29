<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Http\JsonResponse;

final class AiCallMetadata
{
    /** @var array{model_version: string, input_tokens: ?int, output_tokens: ?int, estimated_cost_usd: ?float}|null */
    private ?array $metadata = null;

    /** @param array{model_version: string, input_tokens: ?int, output_tokens: ?int, estimated_cost_usd: ?float} $metadata */
    public function set(array $metadata): void
    {
        $this->metadata = $metadata;
    }

    public function attachTo(JsonResponse $response): JsonResponse
    {
        if ($this->metadata === null) {
            return $response;
        }

        $response->headers->set('X-AI-Model-Version', $this->metadata['model_version']);

        if ($this->metadata['input_tokens'] !== null) {
            $response->headers->set('X-AI-Usage-Input-Tokens', (string) $this->metadata['input_tokens']);
        }

        if ($this->metadata['output_tokens'] !== null) {
            $response->headers->set('X-AI-Usage-Output-Tokens', (string) $this->metadata['output_tokens']);
        }

        if ($this->metadata['estimated_cost_usd'] !== null) {
            $response->headers->set('X-AI-Cost-USD', (string) $this->metadata['estimated_cost_usd']);
        }

        return $response;
    }
}
