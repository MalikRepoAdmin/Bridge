<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

/** FR-MAT-08: skor tanpa bukti yang benar-benar ada di data kandidat dikosongkan. */
final class EvidenceVerifier
{
    public static function exists(?string $evidence, string $source, int $minChars = 3): bool
    {
        $needle = self::normalize($evidence ?? '');

        return mb_strlen($needle) >= $minChars && str_contains(self::normalize($source), $needle);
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

    private static function normalize(string $text): string
    {
        return trim(preg_replace('/\s+/u', ' ', mb_strtolower($text)) ?? '');
    }
}
