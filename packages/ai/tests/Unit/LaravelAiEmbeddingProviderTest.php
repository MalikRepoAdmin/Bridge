<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Ai\Providers\LaravelAiEmbeddingProvider;
use Laravel\Ai\Embeddings;
use Laravel\Ai\Prompts\EmbeddingsPrompt;
use Tests\TestCase;

final class LaravelAiEmbeddingProviderTest extends TestCase
{
    public function test_it_uses_the_configured_laravel_ai_embedding_provider_model_dimension_and_timeout(): void
    {
        $vector = array_fill(0, 1536, 0.25);
        config()->set('ai.caching.embeddings.cache', true);
        Embeddings::fake([[$vector]]);
        $provider = new LaravelAiEmbeddingProvider('gemini', 'gemini-embedding-2', 1536, 10);

        $embedding = $provider->embed('A synthetic test sentence.');

        $this->assertSame($vector, $embedding);
        $this->assertSame('gemini:gemini-embedding-2', $provider->id());
        Embeddings::assertGenerated(fn (EmbeddingsPrompt $prompt): bool => $prompt->contains('A synthetic test sentence.')
            && $prompt->provider->name() === 'gemini'
            && $prompt->model === 'gemini-embedding-2'
            && $prompt->dimensions === 1536
            && $prompt->timeout === 10);
    }
}
