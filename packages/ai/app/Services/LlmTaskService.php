<?php

declare(strict_types=1);

namespace App\Services;

use App\Ai\Guardrails\ProposalGuard;
use App\Ai\Guardrails\SanitizeInput;

/** Stateless task adapters for the internal AI endpoints. */
final class LlmTaskService
{
    public function __construct(private readonly LlmService $llm) {}

    /** @return array{model_version: string, data: array<string, mixed>} */
    public function parseCv(string $text): array
    {
        $result = $this->llm->run('cv_parse', ['CV_TEXT' => SanitizeInput::redactText($text)]);

        return ['model_version' => $result['model_version'], 'data' => $result['data']];
    }

    /** @param array<string, mixed> $profile
     * @return array{model_version: string, cv: array<string, mixed>}
     */
    public function buildCv(array $profile): array
    {
        $result = $this->llm->run('cv_build', ['PROFILE' => $this->encode(SanitizeInput::filterArray($profile))]);

        return ['model_version' => $result['model_version'], 'cv' => $result['data']];
    }

    /** @param array<string, mixed> $job
     * @return array{model_version: string, cleaned_description: string, suggested_indicators: list<array<string, mixed>>}
     */
    public function analyzeJob(array $job): array
    {
        $result = $this->llm->run(
            'job_analysis',
            ['JOB' => $this->encode(SanitizeInput::filterArray($job))],
            static fn (array $data): bool => abs(array_sum(array_column($data['suggested_indicators'], 'weight')) - 100) < 0.00001,
        );

        return [
            'model_version' => $result['model_version'],
            'cleaned_description' => $result['data']['cleaned_description'],
            'suggested_indicators' => $result['data']['suggested_indicators'],
        ];
    }

    /** @param array<string, mixed> $job
     * @return array{model_version: string, text: string}
     */
    public function coverLetter(string $cvSummary, array $job): array
    {
        $result = $this->llm->run('cover_letter', [
            'CV_SUMMARY' => SanitizeInput::redactText($cvSummary),
            'JOB' => $this->encode(SanitizeInput::filterArray($job)),
        ]);

        return ['model_version' => $result['model_version'], 'text' => $result['data']['text']];
    }

    /** @return array{model_version: string, analysis: array<string, mixed>} */
    public function analyzeCv(string $cvText): array
    {
        $result = $this->llm->run('cv_analysis', ['CV_TEXT' => SanitizeInput::redactText($cvText)]);

        return ['model_version' => $result['model_version'], 'analysis' => $result['data']];
    }

    /** @return array{model_version: string, questions: list<string>} */
    public function interviewQuestions(string $position, string $jobDescription = '', int $count = 5): array
    {
        $result = $this->llm->run('interview_questions', [
            'POSITION' => SanitizeInput::redactText($position),
            'JOB_DESCRIPTION' => SanitizeInput::redactText($jobDescription),
            'COUNT' => (string) min(10, max(1, $count)),
        ]);

        return ['model_version' => $result['model_version'], 'questions' => $result['data']['questions']];
    }

    /** @return array{model_version: string, feedback: string, strengths: list<string>, improvements: list<string>} */
    public function interviewFeedback(string $position, string $question, string $answer): array
    {
        $result = $this->llm->run('interview_feedback', [
            'POSITION' => SanitizeInput::redactText($position),
            'QUESTION' => SanitizeInput::redactText($question),
            'ANSWER' => SanitizeInput::redactText($answer),
        ]);

        return [
            'model_version' => $result['model_version'],
            'feedback' => $result['data']['feedback'],
            'strengths' => $result['data']['strengths'],
            'improvements' => $result['data']['improvements'],
        ];
    }

    /** @param array<string, mixed> $profileContext
     * @return array{model_version: string, answer: string}
     */
    public function careerChat(string $message, array $profileContext): array
    {
        $result = $this->llm->run('career_chat', [
            'PROFILE_CONTEXT' => $this->encode(SanitizeInput::filterArray($profileContext)),
            'MESSAGE' => SanitizeInput::redactText($message),
        ]);

        return ['model_version' => $result['model_version'], 'answer' => $result['data']['answer']];
    }

    /** @param array<string, mixed> $context
     * @param  list<array{name: string, description: string, risk_class: string, arguments_schema: array<string, mixed>}>  $tools
     * @return array{model_version: string, proposals: list<array{tool_name: string, arguments: object}>}
     */
    public function proposeAgentSteps(string $message, array $context, array $tools, int $stepLimit): array
    {
        $safeTools = array_map(static function (array $tool): array {
            $tool['description'] = SanitizeInput::redactText($tool['description']);

            return $tool;
        }, $tools);
        $result = $this->llm->run('agent_propose', [
            'TOOLS' => $this->encode($safeTools),
            'MESSAGE' => SanitizeInput::redactText($message),
            'CONTEXT' => $this->encode(SanitizeInput::filterArray($context)),
        ]);

        return [
            'model_version' => $result['model_version'],
            'proposals' => ProposalGuard::filter($result['data']['proposals'], $safeTools, min(8, $stepLimit)),
        ];
    }

    /** @param array<string, mixed> $data */
    private function encode(array $data): string
    {
        return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }
}
