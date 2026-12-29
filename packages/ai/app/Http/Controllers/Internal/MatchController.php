<?php

declare(strict_types=1);

namespace App\Http\Controllers\Internal;

use App\Http\Controllers\Controller;
use App\Services\AiCallMetadata;
use App\Services\AiOutputInvalid;
use App\Services\AiUnavailable;
use App\Services\IndicatorScoringService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

final class MatchController extends Controller
{
    public function __construct(private readonly AiCallMetadata $callMetadata) {}

    public function __invoke(Request $request, IndicatorScoringService $scoring): JsonResponse
    {
        $requestId = (string) $request->header('X-Request-ID');
        $validator = Validator::make(['request' => $request->json()->all()], [
            'request' => 'required|array:job_id,criteria,candidate',
            'request.job_id' => 'required|uuid',
            'request.criteria' => 'required|array|min:1',
            'request.criteria.*' => 'required|array:criterion_id,type,description,is_mandatory',
            'request.criteria.*.criterion_id' => 'required|uuid|distinct',
            'request.criteria.*.type' => 'required|string|in:skill,experience,technical,education,certification,special',
            'request.criteria.*.description' => 'required|string|min:1|max:20000',
            'request.criteria.*.is_mandatory' => 'required|boolean',
            'request.candidate' => 'required|array:education,experiences,skills,certifications,cv_text',
            'request.candidate.education' => 'sometimes|array',
            'request.candidate.education.*' => 'array',
            'request.candidate.experiences' => 'sometimes|array',
            'request.candidate.experiences.*' => 'array',
            'request.candidate.skills' => 'sometimes|array',
            'request.candidate.skills.*' => 'array',
            'request.candidate.certifications' => 'sometimes|array',
            'request.candidate.certifications.*' => 'array',
            'request.candidate.cv_text' => 'required|string|min:1|max:20000',
        ]);

        if ($validator->fails()) {
            return $this->errorResponse(
                'VALIDATION_ERROR',
                'Payload tidak sesuai kontrak penilaian indikator.',
                collect($validator->errors()->messages())
                    ->map(fn (array $messages, string $field): array => [
                        'field' => str_replace('request.', '', $field),
                        'code' => 'INVALID_FIELD',
                        'message' => 'Nilai field tidak sesuai kontrak permintaan.',
                    ])
                    ->values()
                    ->all(),
                $requestId,
                422,
            );
        }

        $payload = $validator->validated()['request'];

        try {
            $result = $scoring->evaluate($payload['criteria'], $payload['candidate']);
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

        return $this->callMetadata->attachTo(response()->json($result));
    }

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
