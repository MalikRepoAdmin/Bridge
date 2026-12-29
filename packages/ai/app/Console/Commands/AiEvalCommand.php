<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\AiEvaluationRunner;
use App\Services\BiasDistributionReporter;
use Illuminate\Console\Command;
use JsonException;
use RuntimeException;
use Throwable;

final class AiEvalCommand extends Command
{
    protected $signature = 'ai:eval
        {--prompt=all : LLM task or task@version to evaluate}
        {--validate-only : Validate dataset structure without calling a provider}
        {--bias-data= : JSON file containing anonymous group keys mapped to score arrays}';

    protected $description = 'Evaluate labeled AI datasets and optionally summarize anonymous score distributions.';

    public function handle(AiEvaluationRunner $runner, BiasDistributionReporter $biasReporter): int
    {
        try {
            $report = $this->option('validate-only')
                ? ['dataset_validation' => $runner->validateDatasets()]
                : $this->evaluateSelectedTasks($runner, (string) $this->option('prompt'));

            $biasPath = $this->option('bias-data');
            if (is_string($biasPath) && $biasPath !== '') {
                $report['bias_monitoring'] = $biasReporter->summarize($this->readBiasData($biasPath));
            }

            $report['manual_review_required'] = ! (bool) $this->option('validate-only');
            $this->line(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

            foreach ($report['evaluations'] ?? [] as $evaluation) {
                if (($evaluation['failed_cases'] ?? 0) > 0) {
                    return self::FAILURE;
                }
            }

            return self::SUCCESS;
        } catch (Throwable $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }
    }

    /** @return array{evaluations: list<array<string, mixed>>} */
    private function evaluateSelectedTasks(AiEvaluationRunner $runner, string $selection): array
    {
        $tasks = ['cv_parse', 'indicator_scoring'];

        if ($selection !== 'all') {
            [$task, $version] = array_pad(explode('@', $selection, 2), 2, null);
            $configuredVersion = config("bridge_ai.prompt_versions.{$task}");

            if (! in_array($task, $tasks, true) || ($version !== null && $version !== $configuredVersion)) {
                throw new RuntimeException('Prompt yang diminta tidak tersedia dalam dataset evaluasi AI.');
            }

            $tasks = [$task];
        }

        return ['evaluations' => array_map($runner->evaluate(...), $tasks)];
    }

    /** @return array<string, list<int|float|null>> */
    private function readBiasData(string $path): array
    {
        $contents = file_get_contents($path);

        if (! is_string($contents)) {
            throw new RuntimeException('File data bias tidak dapat dibaca.');
        }

        try {
            $data = json_decode($contents, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException $exception) {
            throw new RuntimeException('File data bias bukan JSON yang valid.', previous: $exception);
        }

        if (! is_array($data)) {
            throw new RuntimeException('File data bias harus berupa objek JSON berisi kelompok anonim.');
        }

        return $data;
    }
}
