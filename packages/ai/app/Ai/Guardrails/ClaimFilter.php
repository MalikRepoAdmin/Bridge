<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

/** FR-CLM-02: hanya klaim yang kutipannya ada di CV; tidak pernah meneruskan status. */
final class ClaimFilter
{
    public static function filter(array $claims, string $cvText): array
    {
        $out = [];
        foreach ($claims as $c) {
            if (EvidenceVerifier::exists($c['source_quote'], $cvText)) {
                $out[] = [
                    'claim_type' => $c['claim_type'],
                    'claim_text' => $c['claim_text'],
                    'source_quote' => $c['source_quote'],
                ];
            }
        }

        return $out;
    }
}
