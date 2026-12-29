<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Ai\Providers\EmbeddingProviderInterface;
use RuntimeException;
use Tests\TestCase;
use Throwable;

final class EmbeddingControllerTest extends TestCase
{
    public function test_it_returns_a_configured_embedding_without_persisting_it(): void
    {
        $provider = $this->bindProvider(array_fill(0, 1536, 0.125));

        $this->withToken('test-service-token')
            ->withHeader('X-Request-ID', 'req-embedding-1')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'cv',
                'text' => 'Teks CV sintetis untuk pengujian.',
            ])
            ->assertOk()
            ->assertHeader('X-Request-ID', 'req-embedding-1')
            ->assertHeader('X-AI-Model-Version', 'gemini:gemini-embedding-2')
            ->assertJsonPath('model_version', 'gemini:gemini-embedding-2')
            ->assertJsonPath('dimension', 1536)
            ->assertJsonPath('embedding.0', 0.125);

        $this->assertSame(1, $provider->calls);
        $this->assertSame(['Teks CV sintetis untuk pengujian.'], $provider->texts);
    }

    public function test_it_rejects_an_unsupported_purpose_without_calling_the_provider(): void
    {
        $provider = $this->bindProvider(array_fill(0, 1536, 0.125));

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'profile',
                'text' => 'Teks sintetis.',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->assertSame(0, $provider->calls);
    }

    public function test_it_rejects_text_over_the_contract_limit_without_calling_the_provider(): void
    {
        $provider = $this->bindProvider(array_fill(0, 1536, 0.125));

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'job',
                'text' => str_repeat('a', 20001),
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->assertSame(0, $provider->calls);
    }

    public function test_it_rejects_a_provider_vector_with_the_wrong_dimension(): void
    {
        $provider = $this->bindProvider(array_fill(0, 3, 0.125));

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'job',
                'text' => 'Deskripsi lowongan sintetis.',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'AI_OUTPUT_INVALID');
    }

    public function test_it_rejects_non_finite_values_in_a_provider_vector(): void
    {
        $embedding = array_fill(0, 1536, 0.125);
        $embedding[10] = INF;
        $this->bindProvider($embedding);

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'cv',
                'text' => 'Teks sintetis.',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'AI_OUTPUT_INVALID');
    }

    public function test_it_maps_provider_failures_to_ai_unavailable_without_leaking_details(): void
    {
        $this->bindProvider([], new RuntimeException('provider secret detail'));

        $response = $this->withToken('test-service-token')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'cv',
                'text' => 'Teks sintetis.',
            ]);

        $response->assertServiceUnavailable()
            ->assertJsonPath('error.code', 'AI_UNAVAILABLE');
        $this->assertStringNotContainsString('provider secret detail', $response->getContent());
    }

    public function test_it_requires_the_internal_service_token(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);

        $this->withHeader('X-Request-ID', 'req-embedding-auth')
            ->postJson('/internal/v1/embeddings', [
                'purpose' => 'cv',
                'text' => 'Teks sintetis.',
            ])
            ->assertUnauthorized()
            ->assertJsonPath('error.code', 'UNAUTHORIZED');
    }

    private function bindProvider(array $embedding, ?Throwable $exception = null): FakeEmbeddingProvider
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        $provider = new FakeEmbeddingProvider($embedding, $exception);
        $this->app->instance(EmbeddingProviderInterface::class, $provider);

        return $provider;
    }
}

final class FakeEmbeddingProvider implements EmbeddingProviderInterface
{
    public int $calls = 0;

    /** @var string[] */
    public array $texts = [];

    /**
     * @param  float[]  $embedding
     */
    public function __construct(
        private readonly array $embedding,
        private readonly ?Throwable $exception = null,
    ) {}

    /** @return float[] */
    public function embed(string $text): array
    {
        $this->calls++;
        $this->texts[] = $text;

        if ($this->exception !== null) {
            throw $this->exception;
        }

        return $this->embedding;
    }

    public function id(): string
    {
        return 'gemini:gemini-embedding-2';
    }
}
