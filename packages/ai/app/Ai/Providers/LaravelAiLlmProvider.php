<?php

declare(strict_types=1);

namespace App\Ai\Providers;

use GuzzleHttp\Exception\ConnectException as GuzzleConnectException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Laravel\Ai\Exceptions\InsufficientCreditsException;
use Laravel\Ai\Exceptions\ProviderConnectionException;
use Laravel\Ai\Exceptions\ProviderOverloadedException;
use Laravel\Ai\Exceptions\RateLimitedException;
use RuntimeException;
use Throwable;

final class LaravelAiLlmProvider implements LlmProviderInterface, UsageAwareLlmProvider
{
    private ?string $responderId = null;

    private ?LlmUsage $lastUsage = null;

    public function __construct(
        private readonly string $chain,
        private readonly string $agentVariant = 'standard',
        private readonly ?int $maxOutputTokens = null,
        private readonly ?string $geminiThinkingLevel = null,
        private readonly int $transientBackoffMilliseconds = 1000,
        private readonly array $providerTimeoutRatios = [],
    ) {
        if ($this->transientBackoffMilliseconds < 0) {
            throw new \InvalidArgumentException('The transient backoff must be zero or greater.');
        }

        foreach ($this->providerTimeoutRatios as $provider => $ratio) {
            if (! is_string($provider) || ! is_numeric($ratio) || (float) $ratio < 0) {
                throw new \InvalidArgumentException('LLM provider timeout ratios must be provider names mapped to positive numbers.');
            }
        }
    }

    public function complete(string $system, string $user, array $schema, array $options): string
    {
        $this->responderId = null;
        $this->lastUsage = null;
        $chain = $this->parseChain();
        $budgetSeconds = max(1, (int) ($options['timeout'] ?? 15));
        $deadline = hrtime(true) + ($budgetSeconds * 1_000_000_000);
        $lastTransientError = null;
        $transientIndex = 0;
        $schemaJson = json_encode($schema, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $instructions = $schema !== [] && ! str_contains($system, $schemaJson)
            ? $system."\n\nJSON Schema keluaran:\n".$schemaJson
            : $system;

        foreach ($chain as $target) {
            $remainingNanoseconds = $deadline - hrtime(true);
            $remainingSeconds = $remainingNanoseconds > 0
                ? intdiv($remainingNanoseconds, 1_000_000_000)
                : 0;

            if ($remainingSeconds < 1) {
                break;
            }

            $providerSeconds = $this->providerTimeoutSeconds(
                $target['provider'],
                $budgetSeconds,
                $remainingSeconds,
                count($chain),
            );

            if ($providerSeconds < 1) {
                break;
            }

            try {
                $agent = $this->makeAgent($instructions, (float) ($options['temperature'] ?? 0.2));
                $response = $agent->prompt(
                    $user,
                    provider: $target['provider'],
                    model: $target['model'],
                    timeout: $providerSeconds,
                );

                if (hrtime(true) >= $deadline) {
                    throw new RuntimeException('LLM provider chain exhausted its timeout budget.');
                }

                $responderProvider = $response->meta->provider ?: $target['provider'];
                $responderModel = $response->meta->model ?: $target['model'];
                $this->responderId = $responderProvider.':'.$responderModel;
                $this->lastUsage = new LlmUsage(
                    $response->usage->inputTokens,
                    $response->usage->outputTokens,
                );

                return $response->text;
            } catch (Throwable $exception) {
                if (! $this->isTransient($exception)) {
                    throw $exception;
                }

                $lastTransientError = $exception;
                $transientIndex++;

                $remainingBeforeBackoff = $deadline - hrtime(true);
                if ($remainingBeforeBackoff > 0) {
                    $backoffMilliseconds = min(
                        $this->transientBackoffMilliseconds * (2 ** min($transientIndex - 1, 4)),
                        10_000,
                    );
                    $backoffNanoseconds = $backoffMilliseconds * 1_000_000;
                    if ($backoffNanoseconds < $remainingBeforeBackoff) {
                        usleep((int) ($backoffMilliseconds * 1000));
                    }
                }
            }
        }

        if ($lastTransientError instanceof Throwable) {
            throw $lastTransientError;
        }

        throw new RuntimeException('LLM provider chain exhausted its timeout budget.');
    }

    public function id(): string
    {
        $firstTarget = $this->parseChain()[0];

        return $this->responderId ?? $firstTarget['provider'].':'.$firstTarget['model'];
    }

    public function usage(): ?LlmUsage
    {
        return $this->lastUsage;
    }

    /** @return list<array{provider: string, model: string}> */
    private function parseChain(): array
    {
        $targets = [];

        foreach (explode(',', $this->chain) as $entry) {
            $parts = array_map('trim', explode(':', trim($entry), 2));
            if (count($parts) !== 2 || $parts[0] === '' || $parts[1] === '') {
                throw new RuntimeException('LLM_CHAIN entries must use the provider:model format.');
            }

            $targets[] = ['provider' => $parts[0], 'model' => $parts[1]];
        }

        if ($targets === []) {
            throw new RuntimeException('LLM_CHAIN must contain at least one provider:model entry.');
        }

        return $targets;
    }

    private function providerTimeoutSeconds(
        string $provider,
        int $budgetSeconds,
        int $remainingSeconds,
        int $chainLength,
    ): int {
        $ratio = (float) ($this->providerTimeoutRatios[$provider] ?? 1 / max(1, $chainLength));
        $allocated = (int) ceil($budgetSeconds * $ratio);

        return max(1, min($allocated, $remainingSeconds));
    }

    private function makeAgent(string $instructions, float $temperature): LlmAgent|LlmAgentWithGenerationControls
    {
        return match ($this->agentVariant) {
            'standard' => new LlmAgent($instructions, $temperature),
            'generation_controls' => new LlmAgentWithGenerationControls(
                $instructions,
                $temperature,
                $this->maxOutputTokens,
                $this->geminiThinkingLevel,
            ),
            default => throw new RuntimeException('LLM_AGENT_VARIANT must be standard or generation_controls.'),
        };
    }

    private function isTransient(Throwable $exception): bool
    {
        if ($exception instanceof InsufficientCreditsException) {
            $previous = $exception->getPrevious();

            return $previous instanceof RequestException && $previous->response?->status() === 429;
        }

        if ($exception instanceof RateLimitedException
            || $exception instanceof ProviderOverloadedException
            || $exception instanceof ProviderConnectionException
            || $exception instanceof ConnectionException
            || $exception instanceof GuzzleConnectException) {
            return true;
        }

        if (! $exception instanceof RequestException || $exception->response === null) {
            return false;
        }

        $status = $exception->response->status();

        return $status === 429 || ($status >= 500 && $status <= 599);
    }
}
