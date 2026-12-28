<?php

declare(strict_types=1);

namespace App\Ai\Support;

use Closure;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

final class LlmProviderRetryMiddleware
{
    /** @var list<string> */
    private array $providerHosts;

    /**
     * @param  array<string, array<string, mixed>>  $providerConfig
     */
    public function __construct(string $chain, array $providerConfig)
    {
        $defaultUrls = [
            'deepseek' => 'https://api.deepseek.com/v1',
            'gemini' => 'https://generativelanguage.googleapis.com/v1beta/',
        ];
        $hosts = [];

        foreach (explode(',', $chain) as $entry) {
            $parts = array_map('trim', explode(':', trim($entry), 2));
            $provider = $parts[0] ?? '';

            if ($provider === '') {
                continue;
            }

            $url = $providerConfig[$provider]['url'] ?? $defaultUrls[$provider] ?? null;
            $host = is_string($url) ? parse_url($url, PHP_URL_HOST) : null;

            if (is_string($host) && $host !== '') {
                $hosts[] = strtolower($host);
            }
        }

        $this->providerHosts = array_values(array_unique($hosts));
    }

    /**
     * Remove Retry-After from transient responses only for configured LLM provider hosts.
     * Laravel AI otherwise retries the same host and can consume the caller's full deadline
     * before our provider chain gets a chance to fail over.
     */
    public function __invoke(callable $handler): Closure
    {
        return function (RequestInterface $request, array $options) use ($handler) {
            $promise = $handler($request, $options);

            if (! in_array(strtolower($request->getUri()->getHost()), $this->providerHosts, true)) {
                return $promise;
            }

            return $promise->then(static function (ResponseInterface $response): ResponseInterface {
                $status = $response->getStatusCode();
                $isTransient = $status === 429 || ($status >= 500 && $status <= 599);

                return $isTransient ? $response->withoutHeader('Retry-After') : $response;
            });
        };
    }
}
