<?php

declare(strict_types=1);

namespace App\Ai\Providers;

interface LlmProviderInterface
{
    /** Kembalikan teks mentah dari model. Lempar exception bila provider gagal. */
    public function complete(string $system, string $user, array $schema, array $options): string;

    /** Format "provider:model". */
    public function id(): string;
}
