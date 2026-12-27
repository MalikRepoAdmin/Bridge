<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

/** NFR-AI-03, FR-CV-08: netralkan penanda data palsu dan batasi panjang. */
final class WrapUserData
{
    public static function escape(string $text, int $maxChars = 20000): string
    {
        $text = mb_scrub($text, 'UTF-8');
        $text = preg_replace('/<\s*\/?\s*user_data\b[^>]*>/iu', '[TAG_DIHAPUS]', $text) ?? '';

        return mb_substr(trim($text), 0, $maxChars);
    }
}
