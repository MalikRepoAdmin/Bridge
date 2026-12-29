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

    public function __construct(private readonly string $chain) {}

    public function complete(string $system, string $user, array $schema, array $options): string
    {
        $this->responderId = null;
        $this->lastUsage = null;
        $chain = $this->parseChain();
        $budgetSeconds = max(1, (int) ($options['timeout'] ?? 15));
        $deadline = hrtime(true) + ($budgetSeconds * 1_000_000_000);
        $lastTransientError = null;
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

            try {
                $agent = new LlmAgent($instructions, (float) ($options['temperature'] ?? 0.2));
                $response = $agent->prompt(
                    $user,
                    provider: $target['provider'],
                    model: $target['model'],
                    timeout: $remainingSeconds,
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
