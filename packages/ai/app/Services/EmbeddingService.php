<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Providers\EmbeddingProviderInterface;
use App\Ai\Support\TaskTimeouts;
use InvalidArgumentException;
use Throwable;

final class EmbeddingService
{
    public function __construct(
        private readonly EmbeddingProviderInterface $provider,
        private readonly int $dimension,
        private readonly TaskTimeouts $taskTimeouts,
    ) {
        if ($dimension < 1) {
            throw new InvalidArgumentException('Embedding dimension must be a positive integer.');
        }
    }

    /**
     * @return array{model_version: string, dimension: int, embedding: float[]}
     */
    public function embed(string $text): array
    {
        $timeoutSeconds = $this->taskTimeouts->secondsFor('embeddings');
        $deadline = hrtime(true) + ($timeoutSeconds * 1_000_000_000);

        try {
            $embedding = $this->provider->embed($text);
        } catch (Throwable $exception) {
            $errorCode = hrtime(true) >= $deadline ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE';

            throw new AiUnavailable($errorCode, 0, $exception);
        }

        if (hrtime(true) >= $deadline) {
            throw new AiUnavailable('AI_TIMEOUT');
        }

        if (! array_is_list($embedding) || count($embedding) !== $this->dimension) {
            throw new AiOutputInvalid('Embedding dimension does not match configuration.');
        }

        $vector = [];

        foreach ($embedding as $value) {
            if ((! is_int($value) && ! is_float($value)) || ! is_finite((float) $value)) {
                throw new AiOutputInvalid('Embedding contains a non-finite numeric value.');
            }

            $vector[] = (float) $value;
        }

        return [
            'model_version' => $this->provider->id(),
            'dimension' => $this->dimension,
            'embedding' => $vector,
        ];
    }
}
