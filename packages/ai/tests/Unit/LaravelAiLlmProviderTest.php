<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\LaravelAiLlmProvider;
use App\Ai\Providers\LlmAgent;
use App\Ai\Providers\LlmAgentWithGenerationControls;
use App\Ai\Providers\LlmProviderInterface;
use App\Ai\Support\LlmProviderRetryMiddleware;
use App\Ai\Support\TaskTimeouts;
use App\Services\AiUnavailable;
use App\Services\LlmService;
use GuzzleHttp\Promise\FulfilledPromise;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Http\Client\RequestException as HttpRequestException;
use Illuminate\Http\Client\Response as HttpResponse;
use Illuminate\Http\Client\StrayRequestException;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Laravel\Ai\Enums\Lab;
use Laravel\Ai\Exceptions\InsufficientCreditsException;
use Laravel\Ai\Exceptions\ProviderOverloadedException;
use Laravel\Ai\Exceptions\RateLimitedException;
use Laravel\Ai\Gateway\TextGenerationOptions;
use RuntimeException;
use Tests\TestCase;

final class LaravelAiLlmProviderTest extends TestCase
{
    public function test_unfaked_http_requests_are_blocked_during_tests(): void
    {
        $this->expectException(StrayRequestException::class);

        Http::get('https://provider.example.test');
    }

    public function test_retry_after_is_removed_only_for_transient_configured_provider_responses(): void
    {
        $middleware = new LlmProviderRetryMiddleware(
            'gemini:model-a,deepseek:model-b',
            ['gemini' => ['url' => 'https://generativelanguage.googleapis.com/v1beta/']],
        );
        $handler = static fn ($request, $options) => new FulfilledPromise(
            new Response(429, ['Retry-After' => '2']),
        );
        $providerResponse = ($middleware($handler))(
            new Request('POST', 'https://generativelanguage.googleapis.com/v1beta/models/model-a'),
            [],
        )->wait();
        $unrelatedResponse = ($middleware($handler))(
            new Request('POST', 'https://example.test/endpoint'),
            [],
        )->wait();

        $this->assertFalse($providerResponse->hasHeader('Retry-After'));
        $this->assertSame('2', $unrelatedResponse->getHeaderLine('Retry-After'));
    }

    public function test_laravel_ai_does_not_repeat_a_rate_limited_chain_provider_request(): void
    {
        Http::fake([
            'generativelanguage.googleapis.com/*' => Http::response([], 429, ['Retry-After' => '1']),
        ]);

        try {
            (new LlmAgent('instructions', 0.2))->prompt(
                'user prompt',
                provider: 'gemini',
                model: 'test-model',
                timeout: 2,
            );
            $this->fail('Expected the rate-limited provider response to fail.');
        } catch (RateLimitedException) {
            Http::assertSentCount(1);
        }
    }

    public function test_llm_service_is_registered_in_the_container(): void
    {
        $this->assertInstanceOf(LlmService::class, $this->app->make(LlmService::class));
    }

    public function test_prompt_loader_uses_the_configured_version_registry_for_every_prompt(): void
    {
        $versions = (array) config('bridge_ai.prompt_versions');
        $promptFiles = File::allFiles(resource_path('prompts'));

        $this->assertNotEmpty($promptFiles);
        foreach ($promptFiles as $file) {
            $task = basename($file->getPath());
            $version = $file->getBasename('.md');
            $this->assertSame($version, $versions[$task] ?? null);
            preg_match_all('/\\{\\{([A-Z_]+)\\}\\}/', file_get_contents($file->getPathname()), $matches);

            $prompt = (new PromptLoader(resource_path(), $versions))->load(
                $task,
                array_fill_keys($matches[1], 'test value'),
            );

            $this->assertSame("$task@$version", $prompt['name']);
        }
    }

    public function test_output_retries_share_the_original_timeout_budget(): void
    {
        $provider = new class implements LlmProviderInterface
        {
            public int $calls = 0;

            public function complete(string $system, string $user, array $schema, array $options): string
            {
                $this->calls++;
                usleep(2_100_000);

                return '{}';
            }

            public function id(): string
            {
                return 'fake:model';
            }
        };
        $service = new LlmService(
            $provider,
            new PromptLoader(resource_path()),
            ['cv_parse' => 1],
            new TaskTimeouts(['cv_parse' => 2]),
        );
        preg_match_all('/\\{\\{([A-Z_]+)\\}\\}/', file_get_contents(resource_path('prompts/cv_parse/v1.md')), $matches);

        try {
            $service->run('cv_parse', array_fill_keys($matches[1], 'x'));
            $this->fail('Expected the exhausted timeout budget to stop output retries.');
        } catch (AiUnavailable $exception) {
            $this->assertSame('AI_TIMEOUT', $exception->getMessage());
            $this->assertSame(1, $provider->calls);
        }
    }

    public function test_it_returns_the_configured_gemini_response_and_actual_model_id(): void
    {
        LlmAgent::fake(['ok']);
        $provider = new LaravelAiLlmProvider('gemini:gemini-4-hydrogen');

        $response = $provider->complete('system', 'user', [], ['temperature' => 0.2, 'timeout' => 10]);

        $this->assertSame('ok', $response);
        $this->assertSame('gemini:gemini-4-hydrogen', $provider->id());
    }

    public function test_provider_timeout_ratios_allocate_the_task_budget(): void
    {
        $provider = new LaravelAiLlmProvider(
            'groq:model-a,openrouter:model-b,gemini:model-c',
            'standard',
            null,
            null,
            0,
            ['groq' => 0.4, 'openrouter' => 0.3, 'gemini' => 0.3],
        );
        $method = new \ReflectionMethod($provider, 'providerTimeoutSeconds');
        $method->setAccessible(true);

        $this->assertSame(8, $method->invoke($provider, 'groq', 20, 20, 3));
        $this->assertSame(6, $method->invoke($provider, 'openrouter', 20, 12, 3));
        $this->assertSame(6, $method->invoke($provider, 'gemini', 20, 6, 3));
    }

    public function test_generation_control_agent_exposes_output_limit_and_gemini_thinking_level(): void
    {
        $agent = new LlmAgentWithGenerationControls('instructions', 0.2, 4096, 'low');
        $options = TextGenerationOptions::forAgent($agent);

        $this->assertSame(4096, $options->maxTokens);
        $this->assertSame(0.2, $options->temperature);
        $this->assertSame(
            ['generation_config' => ['thinking_level' => 'low']],
            $options->providerOptions(Lab::Gemini),
        );
        $this->assertSame([], $options->providerOptions(Lab::DeepSeek));
    }

    public function test_provider_can_temporarily_select_the_generation_control_agent(): void
    {
        LlmAgentWithGenerationControls::fake(['controlled response']);
        $provider = new LaravelAiLlmProvider('gemini:test-model', 'generation_controls', 4096, 'low');

        $response = $provider->complete('system', 'user', [], ['temperature' => 0.2, 'timeout' => 10]);

        $this->assertSame('controlled response', $response);
        $this->assertSame('gemini:test-model', $provider->id());
    }

    public function test_it_fails_over_on_a_transient_error_and_reports_the_responder(): void
    {
        $attemptedProviders = [];
        LlmAgent::fake(function ($prompt, $attachments, $provider, $model) use (&$attemptedProviders): string {
            $attemptedProviders[] = $provider->name();

            if ($provider->name() === 'gemini') {
                throw ProviderOverloadedException::forProvider('gemini');
            }

            return 'recovered';
        });
        $provider = new LaravelAiLlmProvider('gemini:model-a,deepseek:model-b', 'standard', null, null, 0);

        $response = $provider->complete('system', 'user', [], ['timeout' => 10]);

        $this->assertSame('recovered', $response);
        $this->assertSame(['gemini', 'deepseek'], $attemptedProviders);
        $this->assertSame('deepseek:model-b', $provider->id());
    }

    public function test_it_fails_over_when_the_provider_reports_a_quota_429(): void
    {
        $attemptedProviders = [];
        LlmAgent::fake(function ($prompt, $attachments, $provider, $model) use (&$attemptedProviders): string {
            $attemptedProviders[] = $provider->name();

            if ($provider->name() === 'gemini') {
                $response = new HttpResponse(new Response(429));
                throw InsufficientCreditsException::forProvider(
                    'gemini',
                    0,
                    new HttpRequestException($response),
                );
            }

            return 'recovered';
        });
        $provider = new LaravelAiLlmProvider('gemini:model-a,deepseek:model-b', 'standard', null, null, 0);

        $response = $provider->complete('system', 'user', [], ['timeout' => 10]);

        $this->assertSame('recovered', $response);
        $this->assertSame(['gemini', 'deepseek'], $attemptedProviders);
        $this->assertSame('deepseek:model-b', $provider->id());
    }

    public function test_it_does_not_fail_over_when_the_provider_reports_insufficient_credits_with_402(): void
    {
        $attemptedProviders = [];
        LlmAgent::fake(function ($prompt, $attachments, $provider, $model) use (&$attemptedProviders): string {
            $attemptedProviders[] = $provider->name();
            $response = new HttpResponse(new Response(402));

            throw InsufficientCreditsException::forProvider(
                'gemini',
                0,
                new HttpRequestException($response),
            );
        });
        $provider = new LaravelAiLlmProvider('gemini:model-a,deepseek:model-b');

        try {
            $provider->complete('system', 'user', [], ['timeout' => 10]);
            $this->fail('Expected insufficient credits to be treated as a permanent error.');
        } catch (InsufficientCreditsException) {
            $this->assertSame(['gemini'], $attemptedProviders);
        }
    }

    public function test_it_does_not_start_the_next_provider_after_the_chain_budget_is_exhausted(): void
    {
        $attemptedProviders = [];
        LlmAgent::fake(function ($prompt, $attachments, $provider, $model) use (&$attemptedProviders): string {
            $attemptedProviders[] = $provider->name();
            usleep(1_100_000);

            throw ProviderOverloadedException::forProvider('gemini');
        });
        $provider = new LaravelAiLlmProvider('gemini:model-a,deepseek:model-b');

        try {
            $provider->complete('system', 'user', [], ['timeout' => 2]);
            $this->fail('Expected the exhausted chain to stop before trying the next provider.');
        } catch (ProviderOverloadedException) {
            $this->assertSame(['gemini'], $attemptedProviders);
        }
    }

    public function test_it_does_not_fail_over_on_a_permanent_error(): void
    {
        $attemptedProviders = [];
        LlmAgent::fake(function ($prompt, $attachments, $provider, $model) use (&$attemptedProviders): string {
            $attemptedProviders[] = $provider->name();

            throw new RuntimeException('permanent failure');
        });
        $provider = new LaravelAiLlmProvider('gemini:model-a,deepseek:model-b');

        try {
            $provider->complete('system', 'user', [], ['timeout' => 10]);
            $this->fail('Expected the permanent provider error to be rethrown.');
        } catch (RuntimeException $exception) {
            $this->assertSame('permanent failure', $exception->getMessage());
            $this->assertSame(['gemini'], $attemptedProviders);
        }
    }
}
