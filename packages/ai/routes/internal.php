<?php

declare(strict_types=1);

use App\Http\Middleware\VerifyServiceToken;
use Illuminate\Support\Facades\Route;

Route::middleware(VerifyServiceToken::class)
    ->prefix('internal/v1')
    ->group(function (): void {
        Route::get('/health', static fn () => response()->json(['status' => 'ok']))
            ->name('internal.health');
    });
