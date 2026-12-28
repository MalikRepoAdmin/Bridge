<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

final class VerifyServiceToken
{
    /**
     * @param  Closure(Request): Response  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $requestId = $request->header('X-Request-ID') ?: (string) Str::uuid();
        $request->headers->set('X-Request-ID', $requestId);
        $providedToken = $request->bearerToken();
        $isAuthorized = false;

        if (is_string($providedToken)) {
            foreach ((array) config('bridge_ai.service_tokens', []) as $configuredToken) {
                if (is_string($configuredToken) && $configuredToken !== '') {
                    $isAuthorized = hash_equals($configuredToken, $providedToken) || $isAuthorized;
                }
            }
        }

        if (! $isAuthorized) {
            return new JsonResponse([
                'error' => [
                    'code' => 'UNAUTHORIZED',
                    'message' => 'Token layanan tidak valid.',
                    'details' => [],
                    'request_id' => $requestId,
                ],
            ], Response::HTTP_UNAUTHORIZED, ['X-Request-ID' => $requestId]);
        }

        $response = $next($request);
        $response->headers->set('X-Request-ID', $requestId);

        return $response;
    }
}
