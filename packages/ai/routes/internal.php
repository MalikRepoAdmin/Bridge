<?php

declare(strict_types=1);

use App\Http\Controllers\Internal\ClaimSplitController;
use App\Http\Controllers\Internal\MatchController;
use App\Http\Middleware\VerifyServiceToken;
use Illuminate\Support\Facades\Route;

Route::middleware(VerifyServiceToken::class)
    ->prefix('internal/v1')
    ->group(function (): void {
        Route::get('/health', static fn () => response()->json(['status' => 'ok']))
            ->name('internal.health');
        Route::post('/match/evaluate-indicators', MatchController::class)
            ->name('internal.match.evaluate-indicators');
        Route::post('/claims/split', ClaimSplitController::class)
            ->name('internal.claims.split');
    });
