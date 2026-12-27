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

    private const LABELS = 'jenis\s*kelamin|gender|sex|agama|religion|suku|ethnicity|'
        . 'tempat\s*(?:,|\/|dan|&)?\s*(?:tanggal|tgl\.?)\s*lahir|(?:tanggal|tgl\.?|tempat)\s*lahir|ttl|'
        . 'date\s*of\s*birth|birth\s*date|usia|umur|age|'
        . 'status\s*(?:pernikahan|perkawinan)|marital\s*status|disabilitas|disability|foto|photo';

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

    /** Membuang baris berlabel, misalnya "Agama: ...". Penyebutan dalam kalimat bebas tidak terdeteksi. */
    public static function redactText(string $text): string
    {
        $pattern = '/^[ \t]*(?:[-*•][ \t]*)?(?:' . self::LABELS . ')[ \t]*[:：=].*(?:\R|$)/imu';

        return preg_replace($pattern, '', mb_scrub($text, 'UTF-8')) ?? '';
    }
}
