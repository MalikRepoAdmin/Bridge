<?php

declare(strict_types=1);

namespace App\Ai\Prompts;

use App\Ai\Guardrails\WrapUserData;
use RuntimeException;

/** NFR-PEM-05: prompt dan skema berversi dari resources/. */
final class PromptLoader
{
    public function __construct(private readonly string $resourcePath) {}

    public function load(string $task, array $vars, string $version = 'v1', int $maxChars = 20000): array
    {
        $raw = @file_get_contents("{$this->resourcePath}/prompts/$task/$version.md");
        $schema = @file_get_contents("{$this->resourcePath}/schemas/$task/$version.json");
        if ($raw === false || $schema === false) {
            throw new RuntimeException("Prompt atau skema $task/$version tidak ditemukan");
        }
        $raw = str_replace("\r\n", "\n", $raw);
        if (! preg_match('/^---\n(.*?)\n---\n# System Instruction\n(.*?)\n# User Prompt Template\n(.*)$/s', $raw, $m)) {
            throw new RuntimeException("Format prompt $task/$version salah");
        }
        preg_match('/^temperature:\s*([\d.]+)/m', $m[1], $temp);

        $map = [];
        foreach ($vars as $name => $value) {
            $map['{{' . $name . '}}'] = WrapUserData::escape((string) $value, $maxChars);
        }
        preg_match_all('/\{\{[A-Z_]+\}\}/', $m[3], $needed);
        if (array_diff($needed[0], array_keys($map))) {
            throw new RuntimeException("Variabel prompt $task belum lengkap");
        }
        $schema = json_decode($schema, true, 512, JSON_THROW_ON_ERROR);

        return [
            'system' => trim($m[2]) . "\n\nSkema JSON keluaran:\n" . json_encode($schema, JSON_UNESCAPED_SLASHES),
            'user' => trim(strtr($m[3], $map)),
            'temperature' => (float) ($temp[1] ?? 0.2),
            'schema' => $schema,
            'name' => "$task@$version",
        ];
    }
}
