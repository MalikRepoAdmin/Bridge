<?php

// Sengaja tidak bernama ai.php agar tidak menimpa konfigurasi laravel/ai.
return [
    'service_token' => env('SERVICE_TOKEN'),
    'service_token_previous' => env('SERVICE_TOKEN_PREVIOUS'),
    'service_tokens' => array_values(array_filter([
        env('SERVICE_TOKEN'),
        env('SERVICE_TOKEN_PREVIOUS'),
    ], static fn (mixed $token): bool => is_string($token) && $token !== '')),
    'llm_chain' => env('LLM_CHAIN', 'gemini:gemini-4-hydrogen'),

    'max_chars' => 20000,
    'retries' => ['cv_parse' => 1, 'indicator_scoring' => 2],
];
