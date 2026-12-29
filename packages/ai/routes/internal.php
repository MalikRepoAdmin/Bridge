<?php

declare(strict_types=1);

use App\Http\Controllers\Internal\ClaimSplitController;
use App\Http\Controllers\Internal\EmbeddingController;
use App\Http\Controllers\Internal\LlmTaskController;
use App\Http\Controllers\Internal\MatchController;
use App\Http\Middleware\VerifyServiceToken;
use Illuminate\Support\Facades\Route;

Route::middleware(VerifyServiceToken::class)
    ->prefix('internal/v1')
    ->group(function (): void {
        Route::get('/health', static fn () => response()->json(['status' => 'ok']))
            ->name('internal.health');
        Route::post('/cv/parse', [LlmTaskController::class, 'parseCv'])
            ->name('internal.cv.parse');
        Route::post('/cv/build', [LlmTaskController::class, 'buildCv'])
            ->name('internal.cv.build');
        Route::post('/jobs/analyze', [LlmTaskController::class, 'analyzeJob'])
            ->name('internal.jobs.analyze');
        Route::post('/applications/cover-letter', [LlmTaskController::class, 'coverLetter'])
            ->name('internal.applications.cover-letter');
        Route::post('/assistant/cv-analysis', [LlmTaskController::class, 'analyzeCv'])
            ->name('internal.assistant.cv-analysis');
        Route::post('/assistant/interview/questions', [LlmTaskController::class, 'interviewQuestions'])
            ->name('internal.assistant.interview.questions');
        Route::post('/assistant/interview/feedback', [LlmTaskController::class, 'interviewFeedback'])
            ->name('internal.assistant.interview.feedback');
        Route::post('/assistant/chat', [LlmTaskController::class, 'careerChat'])
            ->name('internal.assistant.chat');
        Route::post('/agent/propose', [LlmTaskController::class, 'proposeAgentSteps'])
            ->name('internal.agent.propose');
        Route::post('/match/evaluate-indicators', MatchController::class)
            ->name('internal.match.evaluate-indicators');
        Route::post('/claims/split', ClaimSplitController::class)
            ->name('internal.claims.split');
        Route::post('/embeddings', EmbeddingController::class)
            ->name('internal.embeddings');
    });
