<?php

declare(strict_types=1);

namespace App\Ai\Providers;

use Laravel\Ai\AnonymousAgent;

final class LlmAgent extends AnonymousAgent
{
    public function __construct(string $instructions, private readonly float $responseTemperature)
    {
        parent::__construct($instructions, [], []);
    }

    public function temperature(): float
    {
        return $this->responseTemperature;
    }
}
