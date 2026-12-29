<?php

declare(strict_types=1);

namespace App\Ai\Providers;

use Laravel\Ai\Embeddings;

final class LaravelAiEmbeddingProvider implements EmbeddingProviderInterface
{
    private ?string $respondingProvider = null;

    private ?string $respondingModel = null;

    public function __construct(
        private readonly string $provider,
        private readonly string $model,
        private readonly int $dimension,
        private readonly int $timeoutSeconds,
    ) {}

    /** @return float[] */
    public function embed(string $text): array
    {
        $response = Embeddings::for([$text])
            ->dimensions($this->dimension)
            ->timeout($this->timeoutSeconds)
            ->cache(0)
            ->generate(provider: $this->provider, model: $this->model);

        $this->respondingProvider = $response->meta->provider ?: $this->provider;
        $this->respondingModel = $response->meta->model ?: $this->model;

        $embedding = $response->embeddings[0] ?? [];

        return is_array($embedding) ? $embedding : [];
    }

    public function id(): string
    {
        return ($this->respondingProvider ?? $this->provider).':'.($this->respondingModel ?? $this->model);
    }
}
