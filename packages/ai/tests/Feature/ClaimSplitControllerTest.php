<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Ai\Providers\LlmProviderInterface;
use RuntimeException;
use Tests\TestCase;
use Throwable;

final class ClaimSplitControllerTest extends TestCase
{
    public function test_it_splits_claims_filters_unverifiable_quotes_and_returns_model_version(): void
    {
        $this->authorizeService();
        $provider = $this->bindProvider(json_encode([
            'claims' => [
                [
                    'claim_type' => 'skill',
                    'claim_text' => 'Mengembangkan API REST dengan Laravel.',
                    'source_quote' => 'Mengembangkan API REST dengan Laravel.',
                ],
                [
                    'claim_type' => 'experience',
                    'claim_text' => 'Memimpin tim global.',
                    'source_quote' => 'Memimpin tim global.',
                ],
            ],
        ], JSON_THROW_ON_ERROR));

        $response = $this->withToken('test-service-token')
            ->withHeader('X-Request-ID', 'req-claims-1')
            ->postJson('/internal/v1/claims/split', $this->payload());

        $response->assertOk()
            ->assertHeader('X-Request-ID', 'req-claims-1')
            ->assertJsonPath('model_version', 'gemini:gemini-4-hydrogen/claim_split@v1')
            ->assertJsonCount(1, 'claims')
            ->assertJsonPath('claims.0.claim_type', 'skill')
            ->assertJsonPath('claims.0.source_quote', 'Mengembangkan API REST dengan Laravel.');

        $this->assertArrayNotHasKey('status', $response->json('claims.0'));
        $this->assertSame(1, $provider->calls);
    }

    public function test_it_sanitizes_cv_text_and_parsed_data_before_calling_the_model(): void
    {
        $this->authorizeService();
        $provider = $this->bindProvider(json_encode([
            'claims' => [[
                'claim_type' => 'experience',
                'claim_text' => 'Membangun REST API.',
                'source_quote' => 'Saya membangun REST API Laravel.',
            ]],
        ], JSON_THROW_ON_ERROR));
        $payload = $this->payload([
            'cv_text' => "Jenis Kelamin: Perempuan\nSaya beragama Islam. Saya lahir pada 1 Januari 1990. Saya membangun REST API Laravel.",
            'parsed_data' => [
                'age' => 35,
                'religion' => 'Islam',
                'skills' => ['Laravel'],
            ],
        ]);

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/claims/split', $payload)
            ->assertOk()
            ->assertJsonPath('claims.0.source_quote', 'Saya membangun REST API Laravel.');

        $this->assertStringNotContainsString('Perempuan', $provider->userPrompt);
        $this->assertStringNotContainsString('Islam', $provider->userPrompt);
        $this->assertStringNotContainsString('1 Januari 1990', $provider->userPrompt);
        $this->assertStringNotContainsString('35', $provider->userPrompt);
        $this->assertStringContainsString('Saya membangun REST API Laravel.', $provider->userPrompt);
    }

    public function test_it_rejects_unexpected_request_fields_before_calling_the_model(): void
    {
        $this->authorizeService();
        $provider = $this->bindProvider('{"claims":[]}');
        $payload = $this->payload(['status' => 'VERIFIED_CREDENTIAL']);

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/claims/split', $payload)
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->assertSame(0, $provider->calls);
    }

    public function test_it_rejects_model_output_containing_a_claim_status(): void
    {
        $this->authorizeService();
        $provider = $this->bindProvider(json_encode([
            'claims' => [[
                'claim_type' => 'skill',
                'claim_text' => 'Mengembangkan API REST.',
                'source_quote' => 'Mengembangkan API REST dengan Laravel.',
                'status' => 'VERIFIED_CREDENTIAL',
            ]],
        ], JSON_THROW_ON_ERROR));

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/claims/split', $this->payload())
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'AI_OUTPUT_INVALID');

        $this->assertSame(2, $provider->calls);
    }

    public function test_it_maps_provider_failure_to_ai_unavailable(): void
    {
        $this->authorizeService();
        $provider = $this->bindProvider('', new RuntimeException('provider unavailable'));

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/claims/split', $this->payload())
            ->assertStatus(503)
            ->assertJsonPath('error.code', 'AI_UNAVAILABLE');

        $this->assertSame(1, $provider->calls);
    }

    public function test_it_requires_the_internal_service_token(): void
    {
        $this->authorizeService();

        $this->withHeader('X-Request-ID', 'req-claims-auth')
            ->postJson('/internal/v1/claims/split', $this->payload())
            ->assertUnauthorized()
            ->assertHeader('X-Request-ID', 'req-claims-auth')
            ->assertJsonPath('error.code', 'UNAUTHORIZED');
    }

    private function authorizeService(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
    }

    private function bindProvider(string $response, ?Throwable $failure = null): FakeClaimSplitLlmProvider
    {
        $provider = new FakeClaimSplitLlmProvider($response, $failure);
        $this->app->instance(LlmProviderInterface::class, $provider);

        return $provider;
    }

    /** @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_replace([
            'cv_text' => 'Mengembangkan API REST dengan Laravel.',
        ], $overrides);
    }
}

final class FakeClaimSplitLlmProvider implements LlmProviderInterface
{
    public int $calls = 0;

    public string $userPrompt = '';

    public function __construct(
        private readonly string $response,
        private readonly ?Throwable $failure = null,
    ) {}

    public function complete(string $system, string $user, array $schema, array $options): string
    {
        $this->calls++;
        $this->userPrompt = $user;

        if ($this->failure !== null) {
            throw $this->failure;
        }

        return $this->response;
    }

    public function id(): string
    {
        return 'gemini:gemini-4-hydrogen';
    }
}
