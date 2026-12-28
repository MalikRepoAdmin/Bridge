<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

/** FR-MAT-08: skor tanpa bukti yang benar-benar ada di data kandidat dikosongkan. */
final class EvidenceVerifier
{
    private const SIMILARITY_THRESHOLD = 0.9;

    private const MIN_SIMILARITY_TOKENS = 5;

    private const MAX_SIMILARITY_TOKENS = 64;

    private const MAX_SIMILARITY_CHARS = 512;

    public static function exists(?string $evidence, string $source, int $minChars = 3): bool
    {
        $needle = self::normalize($evidence ?? '');
        $normalizedSource = self::normalize($source);

        if (mb_strlen($needle) < $minChars) {
            return false;
        }

        if (str_contains($normalizedSource, $needle)) {
            return true;
        }

        return self::hasSimilarExcerpt($needle, $normalizedSource);
    }

    /** $source harus teks yang sama dengan yang dikirim ke LLM. */
    public static function apply(array $indicators, string $source): array
    {
        return array_map(static function (array $item) use ($source): array {
            if ($item['score'] !== null && ! self::exists($item['evidence'], $source)) {
                $item['score'] = null;
                $item['evidence'] = null;
                $item['reason'] = 'bukti tidak ditemukan';
            }

            return $item;
        }, $indicators);
    }

    private static function hasSimilarExcerpt(string $evidence, string $source): bool
    {
        $evidenceTokens = self::tokens($evidence);
        $sourceTokens = self::tokens($source);
        $tokenCount = count($evidenceTokens);

        if ($tokenCount < self::MIN_SIMILARITY_TOKENS
            || $tokenCount > self::MAX_SIMILARITY_TOKENS
            || mb_strlen($evidence) < 24
            || mb_strlen($evidence) > self::MAX_SIMILARITY_CHARS) {
            return false;
        }

        $anchorIndex = null;
        $anchorPositions = [];
        foreach ($evidenceTokens as $index => $token) {
            $positions = array_keys($sourceTokens, $token, true);
            if ($positions !== [] && ($anchorPositions === [] || count($positions) < count($anchorPositions))) {
                $anchorIndex = $index;
                $anchorPositions = $positions;
            }
        }

        if ($anchorIndex === null) {
            return false;
        }

        $lengthTolerance = max(1, (int) ceil($tokenCount * (1 - self::SIMILARITY_THRESHOLD)));
        $minimumWindow = max(1, $tokenCount - $lengthTolerance);
        $maximumWindow = $tokenCount + $lengthTolerance;

        foreach ($anchorPositions as $anchorPosition) {
            foreach (range($minimumWindow, $maximumWindow) as $windowLength) {
                $minimumAnchorOffset = max(0, $anchorIndex - $lengthTolerance);
                $maximumAnchorOffset = min($windowLength - 1, $anchorIndex + $lengthTolerance);

                foreach (range($minimumAnchorOffset, $maximumAnchorOffset) as $anchorOffset) {
                    $start = $anchorPosition - $anchorOffset;
                    if ($start < 0 || $start + $windowLength > count($sourceTokens)) {
                        continue;
                    }

                    $excerpt = implode(' ', array_slice($sourceTokens, $start, $windowLength));
                    similar_text($evidence, $excerpt, $similarity);

                    if ($similarity >= self::SIMILARITY_THRESHOLD * 100) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /** @return list<string> */
    private static function tokens(string $text): array
    {
        $tokens = preg_split('/[^\p{L}\p{N}]+/u', $text, -1, PREG_SPLIT_NO_EMPTY);

        return $tokens === false ? [] : $tokens;
    }

    private static function normalize(string $text): string
    {
        $text = mb_strtolower(mb_scrub($text, 'UTF-8'));
        $text = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $text) ?? '';

        return trim(preg_replace('/\s+/u', ' ', $text) ?? '');
    }
}
