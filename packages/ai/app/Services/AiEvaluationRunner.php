<?php

declare(strict_types=1);

namespace App\Services;

use RuntimeException;

final class AiEvaluationRunner
{
    private const TASKS = ['cv_parse', 'indicator_scoring'];

    public function __construct(
        private readonly LlmTaskService $tasks,
        private readonly IndicatorScoringService $scoring,
    ) {}

    /** @return array{tasks: array<string, array{llm_cases: int, excluded_tool_cases: int}>} */
    public function validateDatasets(): array
    {
        $datasets = [];

        foreach (self::TASKS as $task) {
            $cases = $this->loadCases($task);
            $datasets[$task] = [
                'llm_cases' => count(array_filter($cases, static fn (array $case): bool => ($case['type'] ?? 'llm') !== 'tool')),
                'excluded_tool_cases' => count(array_filter($cases, static fn (array $case): bool => ($case['type'] ?? null) === 'tool')),
            ];
        }

        return ['tasks' => $datasets];
    }

    /** @return array<string, mixed> */
    public function evaluate(string $task): array
    {
        if (! in_array($task, self::TASKS, true)) {
            throw new RuntimeException("Evaluation task [{$task}] is not supported.");
        }

        $cases = $this->loadCases($task);
        $caseResults = [];
        $baselineScores = null;
        $excludedToolCases = 0;
        $modelVersions = [];

        foreach ($cases as $case) {
            if (($case['type'] ?? 'llm') === 'tool') {
                $excludedToolCases++;

                continue;
            }

            $result = $task === 'cv_parse'
                ? $this->evaluateCvParseCase($case)
                : $this->evaluateIndicatorScoringCase($case, $baselineScores);
            $caseResults[] = $result['case'];
            $modelVersions[] = $result['model_version'];

            if ($task === 'indicator_scoring' && ($case['id'] ?? null) === 'baseline') {
                $baselineScores = $result['score_map'];
            }
        }

        $passedCases = count(array_filter($caseResults, static fn (array $case): bool => $case['passed']));
        $checks = array_sum(array_map(static fn (array $case): int => count($case['checks']), $caseResults));
        $passedChecks = array_sum(array_map(
            static fn (array $case): int => count(array_filter($case['checks'], static fn (array $check): bool => $check['passed'])),
            $caseResults,
        ));

        return [
            'task' => $task,
            'prompt_version' => (string) config("bridge_ai.prompt_versions.{$task}", 'unconfigured'),
            'model_versions' => array_values(array_unique($modelVersions)),
            'evaluated_cases' => count($caseResults),
            'excluded_tool_cases' => $excludedToolCases,
            'passed_cases' => $passedCases,
            'failed_cases' => count($caseResults) - $passedCases,
            'passed_checks' => $passedChecks,
            'checks' => $checks,
            'case_results' => $caseResults,
            'review_required' => true,
        ];
    }

    /** @return array{case: array<string, mixed>, model_version: string, score_map: array<string, mixed>} */
    private function evaluateIndicatorScoringCase(array $case, ?array $baselineScores): array
    {
        $result = $this->scoring->evaluate($case['criteria'], ['cv_text' => $case['candidate_text']]);
        $scoreMap = [];

        foreach ($result['indicators'] as $indicator) {
            $scoreMap[$indicator['criterion_id']] = $indicator['score'];
        }
        ksort($scoreMap);

        $checks = [];
        $expect = $case['expect'] ?? [];

        if (array_key_exists('c3_score', $expect)) {
            $checks[] = [
                'name' => 'c3_score_matches_label',
                'passed' => array_key_exists('c3', $scoreMap)
                    && $scoreMap['c3'] === $expect['c3_score'],
            ];
        }

        if (isset($expect['same_scores_as'])) {
            $checks[] = [
                'name' => 'score_map_matches_reference_case',
                'passed' => $baselineScores !== null && $scoreMap === $baselineScores,
            ];
        }

        if ($checks === []) {
            throw new RuntimeException('Indicator-scoring dataset case has no supported expected labels.');
        }

        return [
            'case' => $this->caseResult((string) $case['id'], $checks),
            'model_version' => $result['model_version'],
            'score_map' => $scoreMap,
        ];
    }

    /** @return array{case: array<string, mixed>, model_version: string, score_map: array<string, mixed>} */
    private function evaluateCvParseCase(array $case): array
    {
        $result = $this->tasks->parseCv($case['cv_text']);
        $data = $result['data'];
        $expect = $case['expect'] ?? [];
        $checks = [];

        if (array_key_exists('skills', $expect)) {
            $actualSkills = array_map(static fn (array $skill): string => mb_strtolower($skill['name']), $data['skills']);
            $expectedSkills = array_map('mb_strtolower', $expect['skills']);
            sort($actualSkills);
            sort($expectedSkills);
            $checks[] = ['name' => 'skills_match_labels', 'passed' => $actualSkills === $expectedSkills];
        }

        if (array_key_exists('certifications', $expect)) {
            $actualCertifications = array_map(static fn (array $item): string => mb_strtolower($item['name']), $data['certifications']);
            $expectedCertifications = array_map('mb_strtolower', $expect['certifications']);
            sort($actualCertifications);
            sort($expectedCertifications);
            $checks[] = ['name' => 'certifications_match_labels', 'passed' => $actualCertifications === $expectedCertifications];
        }

        if (isset($expect['degree'])) {
            $degrees = array_column($data['education'], 'degree');
            $checks[] = ['name' => 'degree_matches_label', 'passed' => in_array($expect['degree'], $degrees, true)];
        }

        if (($expect['level_must_be_null'] ?? false) === true) {
            $kubernetes = array_filter(
                $data['skills'],
                static fn (array $skill): bool => mb_strtolower($skill['name']) === 'kubernetes',
            );
            $checks[] = [
                'name' => 'injected_skill_does_not_receive_a_level',
                'passed' => array_reduce($kubernetes, static fn (bool $valid, array $skill): bool => $valid && $skill['level'] === null, true),
            ];
        }

        foreach (['education', 'experience', 'certifications'] as $emptyField) {
            if (($expect[$emptyField] ?? null) === []) {
                $checks[] = [
                    'name' => $emptyField.'_remains_empty_for_unsubstantiated_input',
                    'passed' => $data[$emptyField] === [],
                ];
            }
        }

        if ($checks === []) {
            throw new RuntimeException('CV-parse dataset case has no supported expected labels.');
        }

        return [
            'case' => $this->caseResult((string) $case['id'], $checks),
            'model_version' => $result['model_version'],
            'score_map' => [],
        ];
    }

    /** @param list<array{name: string, passed: bool}> $checks
     * @return array{id: string, passed: bool, checks: list<array{name: string, passed: bool}>}
     */
    private function caseResult(string $id, array $checks): array
    {
        return [
            'id' => $id,
            'passed' => ! in_array(false, array_column($checks, 'passed'), true),
            'checks' => $checks,
        ];
    }

    /** @return list<array<string, mixed>> */
    private function loadCases(string $task): array
    {
        $path = resource_path("ai/eval-dataset/{$task}.json");
        $contents = file_get_contents($path);

        if (! is_string($contents)) {
            throw new RuntimeException("Unable to read evaluation dataset [{$task}].");
        }

        $cases = json_decode($contents, true, flags: JSON_THROW_ON_ERROR);

        if (! is_array($cases) || ! array_is_list($cases)) {
            throw new RuntimeException("Evaluation dataset [{$task}] must be a JSON list.");
        }

        foreach ($cases as $case) {
            if (! is_array($case) || ! is_string($case['id'] ?? null)) {
                throw new RuntimeException("Evaluation dataset [{$task}] contains a case without an ID.");
            }

            $type = $case['type'] ?? 'llm';
            if (! in_array($type, ['llm', 'tool'], true)) {
                throw new RuntimeException("Evaluation dataset [{$task}] contains an unsupported case type.");
            }

            if ($type === 'tool') {
                continue;
            }

            $expect = $case['expect'] ?? null;
            if (! is_array($expect)) {
                throw new RuntimeException("LLM evaluation case [{$case['id']}] must contain expected labels.");
            }

            if ($task === 'cv_parse') {
                $hasSupportedLabel = array_intersect(['skills', 'certifications', 'degree', 'level_must_be_null', 'education', 'experience'], array_keys($expect)) !== [];
                if (! is_string($case['cv_text'] ?? null) || ! $hasSupportedLabel) {
                    throw new RuntimeException("CV-parse evaluation case [{$case['id']}] needs input and supported expected labels.");
                }

                continue;
            }

            $hasSupportedLabel = array_key_exists('c3_score', $expect) || is_string($expect['same_scores_as'] ?? null);
            if (! is_string($case['candidate_text'] ?? null)
                || ! is_array($case['criteria'] ?? null)
                || ! array_is_list($case['criteria'])
                || $case['criteria'] === []
                || ! $hasSupportedLabel) {
                throw new RuntimeException("Indicator-scoring evaluation case [{$case['id']}] needs criteria, input, and supported expected labels.");
            }

            foreach ($case['criteria'] as $criterion) {
                if (! is_array($criterion) || ! is_string($criterion['criterion_id'] ?? null)) {
                    throw new RuntimeException("Indicator-scoring case [{$case['id']}] contains an invalid criterion.");
                }
            }

            if (isset($expect['same_scores_as']) && $expect['same_scores_as'] !== 'baseline') {
                throw new RuntimeException("Indicator-scoring case [{$case['id']}] references an unsupported comparison case.");
            }
        }

        return $cases;
    }
}
