<?php

declare(strict_types=1);

namespace App\Ai\Providers;

interface UsageAwareLlmProvider
{
    public function usage(): ?LlmUsage;
}
