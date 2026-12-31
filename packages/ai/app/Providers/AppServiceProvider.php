<?php

namespace App\Providers;

use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\EmbeddingProviderInterface;
use App\Ai\Providers\LaravelAiEmbeddingProvider;
use App\Ai\Providers\LaravelAiLlmProvider;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Support\LlmProviderRetryMiddleware;
use App\Ai\Support\TaskTimeouts;
use App\Services\AiCallMetadata;
use App\Services\CostLogger;
use App\Services\EmbeddingService;
use App\Services\LlmService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->scoped(AiCallMetadata::class);

        $this->app->bind(LlmProviderInterface::class, fn (): LaravelAiLlmProvider => new LaravelAiLlmProvider(
            (string) config('bridge_ai.llm_chain'),
            (string) config('bridge_ai.llm_agent_variant', 'standard'),
            config('bridge_ai.llm_max_output_tokens') !== null
                ? (int) config('bridge_ai.llm_max_output_tokens')
                : null,
            config('bridge_ai.gemini_thinking_level') !== null
                ? (string) config('bridge_ai.gemini_thinking_level')
                : null,
            (int) config('bridge_ai.llm_transient_backoff_ms', 1000),
            (array) config('bridge_ai.llm_provider_timeout_ratios', []),
        ));

        $this->app->bind(EmbeddingProviderInterface::class, fn ($app): LaravelAiEmbeddingProvider => new LaravelAiEmbeddingProvider(
            (string) config('bridge_ai.embedding.provider'),
            (string) config('bridge_ai.embedding.model'),
            (int) config('bridge_ai.embedding.dimension'),
            $app->make(TaskTimeouts::class)->secondsFor('embeddings'),
        ));

        $this->app->bind(EmbeddingService::class, fn ($app): EmbeddingService => new EmbeddingService(
            $app->make(EmbeddingProviderInterface::class),
            (int) config('bridge_ai.embedding.dimension'),
            $app->make(TaskTimeouts::class),
        ));

        $this->app->bind(PromptLoader::class, fn (): PromptLoader => new PromptLoader(
            resource_path(),
            (array) config('bridge_ai.prompt_versions', []),
        ));

        $this->app->bind(TaskTimeouts::class, fn (): TaskTimeouts => new TaskTimeouts(
            (array) config('bridge_ai.task_timeouts', []),
        ));

        $this->app->bind(LlmService::class, fn ($app): LlmService => new LlmService(
            $app->make(LlmProviderInterface::class),
            $app->make(PromptLoader::class),
            (array) config('bridge_ai.retries', []),
            $app->make(TaskTimeouts::class),
            $app->make(CostLogger::class),
            $app->make(AiCallMetadata::class),
        ));
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Http::globalMiddleware(new LlmProviderRetryMiddleware(
            (string) config('bridge_ai.llm_chain'),
            (array) config('ai.providers', []),
        ));
    }
}
