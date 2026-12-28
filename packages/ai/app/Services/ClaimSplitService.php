<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Guardrails\ClaimFilter;
use App\Ai\Guardrails\SanitizeInput;

/** FR-CLM-01/02: extract verifiable claims without assigning verification status. */
final class ClaimSplitService
{
    private const MAX_PROMPT_CHARS = 20000;

    public function __construct(private readonly LlmService $llm) {}

    /**
     * @param  array<string, mixed>  $parsedData
     * @return array{model_version: string, claims: list<array{claim_type: string, claim_text: string, source_quote: string}>}
     */
    public function split(string $cvText, array $parsedData = []): array
    {
        $safeCvText = SanitizeInput::redactText($cvText);
        $promptText = $this->promptText($safeCvText, $parsedData);
        $result = $this->llm->run('claim_split', ['CV_TEXT' => $promptText]);

        return [
            'model_version' => $result['model_version'],
            'claims' => ClaimFilter::filter($result['data']['claims'], $safeCvText),
        ];
    }

    /** @param array<string, mixed> $parsedData */
    private function promptText(string $cvText, array $parsedData): string
    {
        if ($parsedData === []) {
            return $cvText;
        }

        $safeParsedData = SanitizeInput::filterArray($parsedData);
        $encodedParsedData = json_encode(
            $safeParsedData,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR,
        );
        $additionalContext = "\n\nData terstruktur tambahan (kutipan wajib ada dalam teks CV):\n".$encodedParsedData;

        return mb_strlen($cvText.$additionalContext) <= self::MAX_PROMPT_CHARS
            ? $cvText.$additionalContext
            : $cvText;
    }
}
