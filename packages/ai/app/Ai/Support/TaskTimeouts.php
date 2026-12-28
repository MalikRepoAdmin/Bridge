<?php

declare(strict_types=1);

namespace App\Ai\Support;

use InvalidArgumentException;
use OutOfBoundsException;

/** Provider-call budgets, kept below the caller deadlines in TRD-00 §4.2 and TRD-16 §3. */
final class TaskTimeouts
{
    /** @var array<string, int> */
    public const SECONDS_BY_TASK = [
        'cv_parse' => 45,
        'cv_build' => 119,
        'embeddings' => 10,
        'job_analysis' => 59,
        'indicator_scoring' => 25,
        'cover_letter' => 59,
        'cv_analysis' => 59,
        'interview_questions' => 19,
        'interview_feedback' => 19,
        'career_chat' => 19,
        'claim_split' => 59,
        'agent_propose' => 19,
    ];

    public function __construct(private readonly array $overrides = []) {}

    public function secondsFor(string $task): int
    {
        $seconds = $this->overrides[$task] ?? self::SECONDS_BY_TASK[$task] ?? null;

        if (! is_int($seconds) || $seconds < 1) {
            if (! array_key_exists($task, self::SECONDS_BY_TASK) && ! array_key_exists($task, $this->overrides)) {
                throw new OutOfBoundsException("No LLM timeout is configured for task [{$task}].");
            }

            throw new InvalidArgumentException("The LLM timeout for task [{$task}] must be a positive integer.");
        }

        return $seconds;
    }
}
