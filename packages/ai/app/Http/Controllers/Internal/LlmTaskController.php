<?php

declare(strict_types=1);

namespace App\Http\Controllers\Internal;

use App\Http\Controllers\Controller;
use App\Services\AiCallMetadata;
use App\Services\AiOutputInvalid;
use App\Services\AiUnavailable;
use App\Services\LlmTaskService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

final class LlmTaskController extends Controller
{
    public function __construct(private readonly AiCallMetadata $callMetadata) {}

    public function parseCv(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:text',
            'request.text' => 'required|string|min:1',
        ], fn (array $payload): array => $tasks->parseCv($payload['text']));
    }

    public function buildCv(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:profile',
            'request.profile' => 'present|array',
        ], fn (array $payload): array => $tasks->buildCv($payload['profile']));
    }

    public function analyzeJob(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:title,responsibilities,qualifications',
            'request.title' => 'sometimes|string',
            'request.responsibilities' => 'sometimes|string',
            'request.qualifications' => 'sometimes|string',
        ], fn (array $payload): array => $tasks->analyzeJob($payload));
    }

    public function coverLetter(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:cv_summary,job',
            'request.cv_summary' => 'required|string|min:1',
            'request.job' => 'present|array',
        ], fn (array $payload): array => $tasks->coverLetter($payload['cv_summary'], $payload['job']));
    }

    public function analyzeCv(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:cv_text',
            'request.cv_text' => 'required|string|min:1',
        ], fn (array $payload): array => $tasks->analyzeCv($payload['cv_text']));
    }

    public function interviewQuestions(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:position,job_description,count',
            'request.position' => 'required|string|min:1',
            'request.job_description' => 'sometimes|string',
            'request.count' => 'sometimes|integer|min:1|max:10',
        ], fn (array $payload): array => $tasks->interviewQuestions(
            $payload['position'],
            $payload['job_description'] ?? '',
            $payload['count'] ?? 5,
        ));
    }

    public function interviewFeedback(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:position,question,answer',
            'request.position' => 'required|string|min:1',
            'request.question' => 'required|string|min:1',
            'request.answer' => 'required|string|min:1',
        ], fn (array $payload): array => $tasks->interviewFeedback(
            $payload['position'],
            $payload['question'],
            $payload['answer'],
        ));
    }

    public function careerChat(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:message,profile_context',
            'request.message' => 'required|string|min:1',
            'request.profile_context' => 'present|array',
        ], fn (array $payload): array => $tasks->careerChat($payload['message'], $payload['profile_context']));
    }

    public function proposeAgentSteps(Request $request, LlmTaskService $tasks): JsonResponse
    {
        return $this->run($request, [
            'request' => 'required|array:message,context,tools,step_limit',
            'request.message' => 'required|string|min:1',
            'request.context' => 'sometimes|array',
            'request.tools' => 'present|array',
            'request.tools.*' => 'required|array:name,description,risk_class,arguments_schema',
            'request.tools.*.name' => 'required|string|min:1|distinct',
            'request.tools.*.description' => 'required|string|min:1',
            'request.tools.*.risk_class' => 'required|string|in:read,draft,sensitive',
            'request.tools.*.arguments_schema' => 'present|array',
            'request.step_limit' => 'required|integer|min:1|max:8',
        ], fn (array $payload): array => $tasks->proposeAgentSteps(
            $payload['message'],
            $payload['context'] ?? [],
            $payload['tools'],
            $payload['step_limit'],
        ));
    }

    /** @param array<string, string> $rules
     * @param  callable(array<string, mixed>): array<string, mixed>  $action
     */
    private function run(Request $request, array $rules, callable $action): JsonResponse
    {
        $requestId = (string) $request->header('X-Request-ID');
        $validator = Validator::make(['request' => $request->json()->all()], $rules);

        if ($validator->fails()) {
            $details = collect($validator->errors()->messages())
                ->map(fn (array $messages, string $field): array => [
                    'field' => str_replace('request.', '', $field),
                    'code' => 'INVALID_FIELD',
                    'message' => 'Nilai field tidak sesuai kontrak permintaan.',
                ])
                ->values()
                ->all();

            return $this->errorResponse(
                'VALIDATION_ERROR',
                'Payload tidak sesuai kontrak endpoint AI.',
                $details,
                $requestId,
                422,
            );
        }

        try {
            return $this->callMetadata->attachTo(response()->json($action($validator->validated()['request'])));
        } catch (AiOutputInvalid) {
            return $this->errorResponse(
                'AI_OUTPUT_INVALID',
                'Model menghasilkan keluaran yang tidak sesuai skema.',
                [],
                $requestId,
                422,
            );
        } catch (AiUnavailable) {
            return $this->errorResponse(
                'AI_UNAVAILABLE',
                'Layanan AI sedang tidak tersedia.',
                [],
                $requestId,
                503,
            );
        }
    }

    /** @param array<int, array{field: string, code: string, message: string}> $details */
    private function errorResponse(
        string $code,
        string $message,
        array $details,
        string $requestId,
        int $status,
    ): JsonResponse {
        return response()->json([
            'error' => [
                'code' => $code,
                'message' => $message,
                'details' => $details,
                'request_id' => $requestId,
            ],
        ], $status);
    }
}
