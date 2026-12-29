<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Ai\Providers\LlmUsage;
use App\Services\AiCallMetadata;
use App\Services\AiEvaluationRunner;
use App\Services\BiasDistributionReporter;
use App\Services\CostLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

final class AiObservabilityTest extends TestCase
{
    public function test_cost_logger_estimates_cost_only_when_provider_rates_are_configured(): void
    {
        Log::spy();
        config()->set('bridge_ai.model_pricing', [
            'gemini:gemini-4-hydrogen' => [
                'input_usd_per_million_tokens' => 2,
                'output_usd_per_million_tokens' => 4,
            ],
        ]);

        $cost = app(CostLogger::class)->record(
            'cv_parse',
            'gemini:gemini-4-hydrogen/cv_parse@v1',
            'gemini:gemini-4-hydrogen',
            new LlmUsage(1000, 500),
            125,
            'success',
        );

        $this->assertSame(0.004, $cost);
        Log::shouldHaveReceived('info')->once();

        config()->set('bridge_ai.model_pricing', []);
        $this->assertNull(app(CostLogger::class)->record(
            'cv_parse',
            'gemini:gemini-4-hydrogen/cv_parse@v1',
            'gemini:gemini-4-hydrogen',
            new LlmUsage(1000, 500),
            125,
            'success',
        ));
    }

    public function test_ai_call_metadata_attaches_only_available_headers(): void
    {
        $metadata = new AiCallMetadata;
        $metadata->set([
            'model_version' => 'gemini:gemini-4-hydrogen/cv_parse@v1',
            'input_tokens' => 120,
            'output_tokens' => 35,
            'estimated_cost_usd' => null,
        ]);

        $response = $metadata->attachTo(new JsonResponse(['ok' => true]));

        $this->assertSame('gemini:gemini-4-hydrogen/cv_parse@v1', $response->headers->get('X-AI-Model-Version'));
        $this->assertSame('120', $response->headers->get('X-AI-Usage-Input-Tokens'));
        $this->assertSame('35', $response->headers->get('X-AI-Usage-Output-Tokens'));
        $this->assertNull($response->headers->get('X-AI-Cost-USD'));
    }

    public function test_bias_distribution_report_is_descriptive_and_counts_missing_scores(): void
    {
        $report = (new BiasDistributionReporter)->summarize([
            'group-a' => [0, 50, 100, null],
            'group-b' => [],
        ]);

        $this->assertSame([
            'count' => 3,
            'missing_count' => 1,
            'mean' => 50.0,
            'minimum' => 0.0,
            'maximum' => 100.0,
        ], $report['group-a']);
        $this->assertSame(0, $report['group-b']['count']);
        $this->assertNull($report['group-b']['mean']);
    }

    public function test_evaluation_dataset_validation_excludes_tool_cases_without_calling_a_provider(): void
    {
        $report = app(AiEvaluationRunner::class)->validateDatasets();

        $this->assertSame(['llm_cases' => 3, 'excluded_tool_cases' => 0], $report['tasks']['cv_parse']);
        $this->assertSame(['llm_cases' => 2, 'excluded_tool_cases' => 3], $report['tasks']['indicator_scoring']);
    }
}
