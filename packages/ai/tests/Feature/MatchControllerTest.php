<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Ai\Providers\LlmProviderInterface;
use Tests\TestCase;

final class MatchControllerTest extends TestCase
{
    public function test_it_evaluates_indicators_and_returns_the_actual_model_version(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        $provider = new class implements LlmProviderInterface
        {
            public int $calls = 0;

            public function complete(string $system, string $user, array $schema, array $options): string
            {
                $this->calls++;

                return json_encode([
                    'indicators' => [[
                        'criterion_id' => '11111111-1111-4111-8111-111111111111',
                        'score' => 80,
                        'reason' => 'Pengalaman relevan ditemukan.',
                        'evidence' => 'Membangun REST API Laravel selama lima tahun.',
                    ]],
                ], JSON_THROW_ON_ERROR);
            }

            public function id(): string
            {
                return 'gemini:gemini-4-hydrogen';
            }
        };
        $this->app->instance(LlmProviderInterface::class, $provider);

        $this->withToken('test-service-token')
            ->withHeader('X-Request-ID', 'req-match-1')
            ->postJson('/internal/v1/match/evaluate-indicators', $this->payload())
            ->assertOk()
            ->assertHeader('X-Request-ID', 'req-match-1')
            ->assertJsonPath('model_version', 'gemini:gemini-4-hydrogen/indicator_scoring@v1')
            ->assertJsonPath('indicators.0.score', 80)
            ->assertJsonPath('indicators.0.evidence', 'Membangun REST API Laravel selama lima tahun.');

        $this->assertSame(1, $provider->calls);
    }

    public function test_it_rejects_weights_and_protected_candidate_fields_before_calling_the_model(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        $provider = new class implements LlmProviderInterface
        {
            public int $calls = 0;

            public function complete(string $system, string $user, array $schema, array $options): string
            {
                $this->calls++;

                return '{}';
            }

            public function id(): string
            {
                return 'fake:model';
            }
        };
        $this->app->instance(LlmProviderInterface::class, $provider);
        $payload = $this->payload();
        $payload['criteria'][0]['weight'] = 100;
        $payload['candidate']['gender'] = 'not allowed';

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/match/evaluate-indicators', $payload)
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_ERROR');

        $this->assertSame(0, $provider->calls);
    }

    public function test_it_removes_protected_attributes_from_nested_candidate_data(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        $provider = new class implements LlmProviderInterface
        {
            public string $userPrompt = '';

            public function complete(string $system, string $user, array $schema, array $options): string
            {
                $this->userPrompt = $user;

                return '{"indicators":[{"criterion_id":"11111111-1111-4111-8111-111111111111","score":null,"reason":"Data belum cukup.","evidence":null}]}';
            }

            public function id(): string
            {
                return 'fake:model';
            }
        };
        $this->app->instance(LlmProviderInterface::class, $provider);
        $payload = $this->payload();
        $payload['candidate']['experiences'][0]['age'] = 35;
        $payload['candidate']['experiences'][0]['religion'] = 'private';
        $payload['candidate']['cv_text'] = "Jenis Kelamin: Perempuan\nAgama: Islam\nTanggal Lahir: 1990-01-01\nSaya perempuan. Saya beragama Islam. Saya lahir pada 1 Januari 1990. Saya membangun REST API Laravel.";

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/match/evaluate-indicators', $payload)
            ->assertOk();

        $this->assertStringNotContainsString('age', $provider->userPrompt);
        $this->assertStringNotContainsString('religion', $provider->userPrompt);
        $this->assertStringNotContainsString('private', $provider->userPrompt);
        $this->assertStringNotContainsString('Perempuan', $provider->userPrompt);
        $this->assertStringNotContainsString('Islam', $provider->userPrompt);
        $this->assertStringNotContainsString('1990-01-01', $provider->userPrompt);
        $this->assertStringNotContainsString('1 Januari 1990', $provider->userPrompt);
        $this->assertStringContainsString('Saya membangun REST API Laravel.', $provider->userPrompt);
    }

    public function test_it_maps_invalid_model_output_to_ai_output_invalid(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        $provider = new class implements LlmProviderInterface
        {
            public int $calls = 0;

            public function complete(string $system, string $user, array $schema, array $options): string
            {
                $this->calls++;

                return '{"indicators":[{"criterion_id":"11111111-1111-4111-8111-111111111111","score":80,"reason":"Valid-looking output.","evidence":"Membangun REST APIs Laravel selama lima tahun.","total_score":80}]}';
            }

            public function id(): string
            {
                return 'fake:model';
            }
        };
        $this->app->instance(LlmProviderInterface::class, $provider);

        $this->withToken('test-service-token')
            ->postJson('/internal/v1/match/evaluate-indicators', $this->payload())
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'AI_OUTPUT_INVALID');

        $this->assertSame(3, $provider->calls);
    }

    /** @return array<string, mixed> */
    private function payload(): array
    {
        return [
            'job_id' => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            'criteria' => [[
                'criterion_id' => '11111111-1111-4111-8111-111111111111',
                'type' => 'experience',
                'description' => 'Pengalaman membangun REST API.',
                'is_mandatory' => true,
            ]],
            'candidate' => [
                'experiences' => [['description' => 'Membangun REST APIs Laravel selama lima tahun.']],
                'cv_text' => 'Membangun REST APIs Laravel selama lima tahun.',
            ],
        ];
    }
}
