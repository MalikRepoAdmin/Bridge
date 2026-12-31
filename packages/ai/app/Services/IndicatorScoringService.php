<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Guardrails\EvidenceVerifier;
use App\Ai\Guardrails\SanitizeInput;
use App\Ai\Schemas\SchemaValidator;

/** FR-MAT-06/07/08/17. Contoh pemakaian LlmService; tugas lain mengikuti pola ini. */
final class IndicatorScoringService
{
    public function __construct(private readonly LlmService $llm) {}

    public function evaluate(array $criteria, array $candidate): array
    {
        // Bobot tidak boleh sampai ke LLM.
        $criteria = array_map(fn (array $c): array => array_diff_key($c, ['weight' => true]), $criteria);
        $text = SanitizeInput::stripPromptInjection(
            $this->flatten(SanitizeInput::filterArray($candidate)),
        );

        $result = $this->llm->run(
            'indicator_scoring',
            ['CRITERIA' => json_encode($criteria, JSON_UNESCAPED_UNICODE), 'CANDIDATE' => $text],
            fn (array $d): bool => SchemaValidator::sameCriteria($d['indicators'], $criteria),
        );

        return [
            'model_version' => $result['model_version'],
            'indicators' => EvidenceVerifier::apply($result['data']['indicators'], mb_substr($text, 0, 20000)),
        ];
    }

    /** Teks polos agar kutipan bukti bisa dicocokkan apa adanya. */
    private function flatten(array $data): string
    {
        $lines = [];
        array_walk_recursive($data, function ($value, $key) use (&$lines): void {
            if ($value !== null && $value !== '') {
                $lines[] = is_int($key) ? (string) $value : "$key: $value";
            }
        });

        return implode("\n", $lines);
    }
}
