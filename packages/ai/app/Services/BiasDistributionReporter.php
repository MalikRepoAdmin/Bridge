<?php

declare(strict_types=1);

namespace App\Services;

use InvalidArgumentException;

final class BiasDistributionReporter
{
    /**
     * @param  array<string, list<int|float|null>>  $scoresByAnonymousGroup
     * @return array<string, array{count: int, missing_count: int, mean: ?float, minimum: ?float, maximum: ?float}>
     */
    public function summarize(array $scoresByAnonymousGroup): array
    {
        $report = [];

        foreach ($scoresByAnonymousGroup as $group => $scores) {
            if (! is_string($group) || trim($group) === '' || ! array_is_list($scores)) {
                throw new InvalidArgumentException('Bias data must map anonymous group labels to score lists.');
            }

            $validScores = [];
            $missingCount = 0;

            foreach ($scores as $score) {
                if ($score === null) {
                    $missingCount++;

                    continue;
                }

                if ((! is_int($score) && ! is_float($score)) || $score < 0 || $score > 100) {
                    throw new InvalidArgumentException('Bias scores must be null or numeric values from 0 to 100.');
                }

                $validScores[] = (float) $score;
            }

            $report[$group] = [
                'count' => count($validScores),
                'missing_count' => $missingCount,
                'mean' => $validScores === [] ? null : round(array_sum($validScores) / count($validScores), 2),
                'minimum' => $validScores === [] ? null : min($validScores),
                'maximum' => $validScores === [] ? null : max($validScores),
            ];
        }

        return $report;
    }
}
