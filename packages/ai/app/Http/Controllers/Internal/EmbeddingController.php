<?php

declare(strict_types=1);

namespace App\Http\Controllers\Internal;

use App\Http\Controllers\Controller;
use App\Services\AiOutputInvalid;
use App\Services\AiUnavailable;
use App\Services\EmbeddingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

final class EmbeddingController extends Controller
{
    public function __invoke(Request $request, EmbeddingService $embeddings): JsonResponse
    {
        $requestId = (string) $request->header('X-Request-ID');
        $validator = Validator::make(['request' => $request->json()->all()], [
            'request' => 'required|array:purpose,text',
            'request.purpose' => 'required|string|in:cv,job',
            'request.text' => 'required|string|min:1|max:20000',
        ]);

        if ($validator->fails()) {
            return $this->errorResponse(
                'VALIDATION_ERROR',
                'Payload tidak sesuai kontrak embedding.',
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

        try {
            $result = $embeddings->embed($validator->validated()['request']['text']);
        } catch (AiOutputInvalid) {
            return $this->errorResponse(
                'AI_OUTPUT_INVALID',
                'Model menghasilkan embedding yang tidak sesuai konfigurasi.',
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

        return response()->json($result)
            ->header('X-AI-Model-Version', $result['model_version']);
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
