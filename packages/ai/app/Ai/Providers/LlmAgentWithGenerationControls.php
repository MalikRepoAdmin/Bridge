<?php

declare(strict_types=1);

namespace App\Ai\Providers;

use Laravel\Ai\AnonymousAgent;
use Laravel\Ai\Contracts\HasProviderOptions;
use Laravel\Ai\Enums\Lab;

final class LlmAgentWithGenerationControls extends AnonymousAgent implements HasProviderOptions
{
    public function __construct(
        string $instructions,
        private readonly float $responseTemperature,
        private readonly ?int $responseMaxTokens,
        private readonly ?string $geminiThinkingLevel,
    ) {
        parent::__construct($instructions, [], []);

        if ($responseMaxTokens !== null && $responseMaxTokens < 1) {
            throw new \InvalidArgumentException('The LLM max output token count must be a positive integer.');
        }

        if ($geminiThinkingLevel !== null
            && ! in_array($geminiThinkingLevel, ['low', 'medium', 'high', 'xhigh'], true)) {
            throw new \InvalidArgumentException('The Gemini thinking level must be low, medium, high, or xhigh.');
        }
    }

    public function temperature(): float
    {
        return $this->responseTemperature;
    }

    public function maxTokens(): ?int
    {
        return $this->responseMaxTokens;
    }

    /**
     * @return array<string, mixed>
     */
    public function providerOptions(Lab|string $provider): array
    {
        $providerName = $provider instanceof Lab ? $provider->value : $provider;

        if ($providerName !== 'gemini' || $this->geminiThinkingLevel === null) {
            return [];
        }

        return [
            'generation_config' => [
                'thinking_level' => $this->geminiThinkingLevel,
            ],
        ];
    }
}
