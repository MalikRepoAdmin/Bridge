<?php

declare(strict_types=1);

namespace App\Ai\Providers;

interface EmbeddingProviderInterface
{
    /** @return float[] */
    public function embed(string $text): array;

    public function id(): string;
}
