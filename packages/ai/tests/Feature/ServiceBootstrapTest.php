<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Ai\Providers\LlmAgent;
use App\Ai\Providers\LlmAgentWithGenerationControls;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Support\TaskTimeouts;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

final class ServiceBootstrapTest extends TestCase
{
    public function test_health_endpoint_returns_healthy_status_without_authentication(): void
    {
        $this->getJson('/health')
            ->assertOk()
            ->assertExactJson(['status' => 'up']);
    }

    public function test_internal_endpoint_rejects_missing_service_token(): void
    {
        config()->set('bridge_ai.service_tokens', ['current-secret']);

        $response = $this->getJson('/internal/v1/health');

        $response->assertUnauthorized()
            ->assertJsonPath('error.code', 'UNAUTHORIZED')
            ->assertHeader('X-Request-ID', $response->json('error.request_id'));
        $this->assertNotEmpty($response->json('error.request_id'));
    }

    public function test_internal_endpoint_accepts_current_and_rotation_tokens(): void
    {
        config()->set('bridge_ai.service_tokens', ['current-secret', 'previous-secret']);

        $this->withToken('current-secret')
            ->getJson('/internal/v1/health')
            ->assertOk()
            ->assertExactJson(['status' => 'ok'])
            ->assertHeader('X-Request-ID');

        $this->withToken('previous-secret')
            ->getJson('/internal/v1/health')
            ->assertOk()
            ->assertExactJson(['status' => 'ok']);
    }

    public function test_internal_endpoint_rejects_all_tokens_when_none_are_configured(): void
    {
        config()->set('bridge_ai.service_tokens', []);

        $this->withToken('arbitrary-token')
            ->getJson('/internal/v1/health')
            ->assertUnauthorized();
    }

    public function test_llm_provider_uses_the_chain_from_bridge_ai_config(): void
    {
        config()->set('bridge_ai.llm_chain', 'deepseek:deepseek-chat');
        LlmAgent::fake(['configured response']);

        $provider = $this->app->make(LlmProviderInterface::class);

        $this->assertSame('configured response', $provider->complete('system', 'user', [], ['timeout' => 10]));
        $this->assertSame('deepseek:deepseek-chat', $provider->id());
    }

    public function test_llm_generation_control_variant_can_be_selected_through_bridge_ai_config(): void
    {
        config()->set('bridge_ai.llm_chain', 'gemini:test-model');
        config()->set('bridge_ai.llm_agent_variant', 'generation_controls');
        config()->set('bridge_ai.llm_max_output_tokens', 4096);
        config()->set('bridge_ai.gemini_thinking_level', 'low');
        LlmAgentWithGenerationControls::fake(['configured response']);
        $provider = $this->app->make(LlmProviderInterface::class);

        $response = $provider->complete('system', 'user', [], ['timeout' => 10]);

        $this->assertSame('configured response', $response);
        $this->assertSame('gemini:test-model', $provider->id());
    }

    public function test_task_timeouts_can_be_overridden_through_bridge_ai_config(): void
    {
        config()->set('bridge_ai.task_timeouts', ['cv_parse' => 40]);

        $this->assertSame(40, $this->app->make(TaskTimeouts::class)->secondsFor('cv_parse'));
        $this->assertSame(TaskTimeouts::SECONDS_BY_TASK['indicator_scoring'], $this->app->make(TaskTimeouts::class)->secondsFor('indicator_scoring'));
    }

    public function test_cleanup_migration_drops_conversation_tables(): void
    {
        Schema::create('agent_conversations', static function (Blueprint $table): void {
            $table->id();
        });
        Schema::create('agent_conversation_messages', static function (Blueprint $table): void {
            $table->id();
        });
        $migration = require database_path('migrations/2026_12_28_063102_drop_agent_conversation_tables.php');

        $migration->up();

        $this->assertFalse(Schema::hasTable('agent_conversations'));
        $this->assertFalse(Schema::hasTable('agent_conversation_messages'));
    }
}
