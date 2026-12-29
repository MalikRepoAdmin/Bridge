<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Providers\LlmUsage;
use App\Ai\Providers\UsageAwareLlmProvider;
use Tests\TestCase;

final class AiUsageHeadersTest extends TestCase
{
    public function test_successful_ai_response_reports_usage_and_configured_cost_headers(): void
    {
        config()->set('bridge_ai.service_tokens', ['test-service-token']);
        config()->set('bridge_ai.model_pricing', [
            'gemini:gemini-4-hydrogen' => [
                'input_usd_per_million_tokens' => 2,
                'output_usd_per_million_tokens' => 4,
            ],
        ]);
        $this->app->instance(LlmProviderInterface::class, new FakeUsageProvider);

        $this->withToken('test-service-token')
            ->withHeader('X-Request-ID', 'req-ai-usage-test')
            ->postJson('/internal/v1/cv/parse', ['text' => 'CV kandidat.'])
            ->assertOk()
            ->assertHeader('X-AI-Model-Version', 'gemini:gemini-4-hydrogen/cv_parse@v1')
            ->assertHeader('X-AI-Usage-Input-Tokens', '1000')
            ->assertHeader('X-AI-Usage-Output-Tokens', '500')
            ->assertHeader('X-AI-Cost-USD', '0.004');
    }
}

final class FakeUsageProvider implements LlmProviderInterface, UsageAwareLlmProvider
{
    public function complete(string $system, string $user, array $schema, array $options): string
    {
        return '{"education":[],"experience":[],"skills":[],"certifications":[]}';
    }

    public function id(): string
    {
        return 'gemini:gemini-4-hydrogen';
    }

    public function usage(): ?LlmUsage
    {
        return new LlmUsage(1000, 500);
    }
}
