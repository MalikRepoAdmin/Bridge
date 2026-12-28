<?php

declare(strict_types=1);

namespace App\Http\Controllers\Internal;

use App\Http\Controllers\Controller;
use App\Services\AiOutputInvalid;
use App\Services\AiUnavailable;
use App\Services\ClaimSplitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

final class ClaimSplitController extends Controller
{
    public function __invoke(Request $request, ClaimSplitService $claims): JsonResponse
    {
        $requestId = (string) $request->header('X-Request-ID');
        $validator = Validator::make(['request' => $request->json()->all()], [
            'request' => 'required|array:cv_text,parsed_data',
            'request.cv_text' => 'required|string|min:1|max:20000',
            'request.parsed_data' => 'sometimes|array',
        ]);

        if ($validator->fails()) {
            return $this->errorResponse(
                'VALIDATION_ERROR',
                'Payload tidak sesuai kontrak pemecahan klaim.',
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
            $result = $claims->split($payload['cv_text'], $payload['parsed_data'] ?? []);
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

        return response()->json($result);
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
