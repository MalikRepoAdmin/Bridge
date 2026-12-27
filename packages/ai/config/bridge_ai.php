<?php

// Sengaja tidak bernama ai.php agar tidak menimpa konfigurasi laravel/ai.
return [
    'service_token' => env('SERVICE_TOKEN'),
    'timeout' => (int) (env('LLM_TIMEOUT_MS', 25000) / 1000),
    'max_chars' => 20000,
    'retries' => ['cv_parse' => 1, 'indicator_scoring' => 2],
];
