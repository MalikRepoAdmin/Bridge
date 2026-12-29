<?php

use App\Ai\Support\TaskTimeouts;

// Sengaja tidak bernama ai.php agar tidak menimpa konfigurasi laravel/ai.
return [
    'service_token' => env('SERVICE_TOKEN'),
    'service_token_previous' => env('SERVICE_TOKEN_PREVIOUS'),
    'service_tokens' => array_values(array_filter([
        env('SERVICE_TOKEN'),
        env('SERVICE_TOKEN_PREVIOUS'),
    ], static fn (mixed $token): bool => is_string($token) && $token !== '')),
    'llm_chain' => env('LLM_CHAIN', 'gemini:gemini-4-hydrogen'),
    'embedding' => [
        'provider' => env('EMBEDDING_PROVIDER', 'gemini'),
        'model' => env('EMBEDDING_MODEL', 'gemini-embedding-2'),
        'dimension' => (int) env('EMBEDDING_DIM', 1536),
    ],
    'prompt_versions' => [
        'agent_propose' => 'v1',
        'career_chat' => 'v1',
        'claim_split' => 'v1',
        'cover_letter' => 'v1',
        'cv_analysis' => 'v1',
        'cv_build' => 'v1',
        'cv_parse' => 'v1',
        'indicator_scoring' => 'v1',
        'interview_feedback' => 'v1',
        'interview_questions' => 'v1',
        'job_analysis' => 'v1',
    ],
    'task_timeouts' => TaskTimeouts::SECONDS_BY_TASK,
    'model_pricing' => [],

    'max_chars' => 20000,
    'retries' => ['cv_parse' => 1, 'indicator_scoring' => 2],
];
