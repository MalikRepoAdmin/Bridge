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
    'llm_agent_variant' => env('LLM_AGENT_VARIANT', 'standard'),
    'llm_max_output_tokens' => env('LLM_MAX_OUTPUT_TOKENS') !== null && env('LLM_MAX_OUTPUT_TOKENS') !== ''
        ? (int) env('LLM_MAX_OUTPUT_TOKENS')
        : null,
    'gemini_thinking_level' => env('GEMINI_THINKING_LEVEL') ?: null,
    'llm_transient_backoff_ms' => (int) env('LLM_TRANSIENT_BACKOFF_MS', 1000),
    'llm_provider_timeout_ratios' => (static function (): array {
        $configured = env('LLM_PROVIDER_TIMEOUT_RATIOS');
        $ratios = is_string($configured) ? json_decode($configured, true) : null;

        return is_array($ratios) ? $ratios : [
            'groq' => 0.4,
            'openrouter' => 0.3,
            'gemini' => 0.3,
        ];
    })(),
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
