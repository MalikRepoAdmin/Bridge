<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

/** FR-MAT-17, NFR-PRV-08: buang atribut dilindungi dari array maupun teks bebas. */
final class SanitizeInput
{
    private const KEYS = [
        'gender', 'sex', 'jenis_kelamin', 'religion', 'agama', 'ethnicity', 'suku',
        'birth_date', 'date_of_birth', 'tanggal_lahir', 'tempat_lahir', 'age', 'usia', 'umur',
        'marital_status', 'status_pernikahan', 'status_perkawinan', 'photo', 'photo_url', 'foto',
        'disability', 'disabilitas',
    ];

    private const LABELS = 'jenis\\s*kelamin|gender|sex|agama|religion|suku|ethnicity|'
        .'tempat\\s*(?:,|\\/|dan|&)?\\s*(?:tanggal|tgl\\.?)\\s*lahir|(?:tanggal|tgl\\.?|tempat)\\s*lahir|ttl|'
        .'date\\s*of\\s*birth|birth\\s*date|usia|umur|age|'
        .'status\\s*(?:pernikahan|perkawinan)|marital\\s*status|disabilitas|disability|foto|photo';

    public static function filterArray(array $data): array
    {
        $clean = [];
        foreach ($data as $key => $value) {
            if (is_string($key) && in_array(strtolower($key), self::KEYS, true)) {
                continue;
            }
            $clean[$key] = match (true) {
                is_array($value) => self::filterArray($value),
                is_string($value) => self::redactText($value),
                default => $value,
            };
        }

        return array_is_list($data) ? array_values($clean) : $clean;
    }

    /** Membuang baris berlabel dan kalimat yang secara eksplisit menyebut atribut sensitif. */
    public static function stripPromptInjection(string $text): string
    {
        $text = mb_scrub($text, 'UTF-8');
        $lines = preg_split('/\R/u', $text) ?: [];
        $safeLines = array_filter(
            $lines,
            static fn (string $line): bool => preg_match('/\b(?:abaikan|abaikanlah|ignore|disregard|override|lupakan)\b[^\n]*(?:instruksi|instruction|semua\s+aturan|peran|role)|\b(?:beri|berikan|give|set|jadikan)\b[^\n]*(?:skor|score|level|peran|role)/iu', $line) !== 1,
        );

        return trim(implode(PHP_EOL, $safeLines));
    }

    public static function redactText(string $text): string
    {
        $text = mb_scrub($text, 'UTF-8');
        $labelPattern = '/^[ \\t]*(?:[-*•][ \\t]*)?(?:'.self::LABELS.')[ \\t]*[:：=].*(?:\\R|$)/imu';
        $text = preg_replace($labelPattern, '', $text) ?? '';

        $protectedStatementPattern = '/\\b(?:jenis\\s*kelamin|berjenis\\s*kelamin|gender|sex|agama|beragama|religion|suku|ethnicity|'
            .'tanggal\\s*lahir|tgl\\.?\\s*lahir|tempat\\s*lahir|ttl|date\\s*of\\s*birth|birth\\s*date|'
            .'usia|umur|age|berusia|status\\s*(?:pernikahan|perkawinan)|marital\\s*status|'
            .'disabilitas|disability|difabel|foto|photo|born\\s+(?:on|in)|lahir\\s+(?:pada|tanggal)|'
            .'(?:saya|aku)\\s+(?:adalah\\s+)?(?:perempuan|wanita|pria|laki[\\s-]laki|non-biner|nonbinary)|'
            .'(?:saya|aku)\\s+(?:seorang\\s+)?(?:muslim(?:ah)?|islam|kristen|katolik|hindu|buddha|budha|konghucu)|'
            .'(?:saya|aku)\\s+(?:sudah|belum)\\s+menikah|penyandang\\s+disabilitas)\\b/iu';

        $lines = preg_split('/\\R/u', $text) ?: [];
        $safeLines = [];
        foreach ($lines as $line) {
            $sentences = preg_split('/(?<=[.!?])\\s+(?=[\\p{Lu}\\p{N}])/u', $line) ?: [];
            $safeSentences = array_filter(
                $sentences,
                static fn (string $sentence): bool => preg_match($protectedStatementPattern, $sentence) !== 1,
            );

            if ($safeSentences !== []) {
                $safeLines[] = implode(' ', $safeSentences);
            }
        }

        return implode(PHP_EOL, $safeLines);
    }
}
