<?php

declare(strict_types=1);

namespace App\Ai\Prompts;

use App\Ai\Guardrails\WrapUserData;
use RuntimeException;

/** NFR-PEM-05: prompt dan skema berversi dari resources/. */
final class PromptLoader
{
    public function __construct(
        private readonly string $resourcePath,
        private readonly array $versions = [],
    ) {}

    public function load(string $task, array $vars, ?string $version = null, int $maxChars = 20000): array
    {
        $version ??= $this->versions[$task] ?? 'v1';
        if (! preg_match('/^[a-z0-9_]+$/', $task) || ! is_string($version) || ! preg_match('/^v[1-9][0-9]*$/', $version)) {
            throw new RuntimeException('Nama tugas atau versi prompt tidak valid.');
        }

        $raw = @file_get_contents("{$this->resourcePath}/prompts/$task/$version.md");
        $schema = @file_get_contents("{$this->resourcePath}/schemas/$task/$version.json");
        if ($raw === false || $schema === false) {
            throw new RuntimeException("Prompt atau skema $task/$version tidak ditemukan");
        }
        $raw = str_replace("\r\n", "\n", $raw);
        if (! preg_match('/^---\n(.*?)\n---\n# System Instruction\n(.*?)\n# User Prompt Template\n(.*)$/s', $raw, $m)) {
            throw new RuntimeException("Format prompt $task/$version salah");
        }
        preg_match('/^task:\s*([a-z0-9_]+)\s*$/m', $m[1], $taskMetadata);
        preg_match('/^version:\s*(v[1-9][0-9]*)\s*$/m', $m[1], $versionMetadata);
        if (($taskMetadata[1] ?? null) !== $task || ($versionMetadata[1] ?? null) !== $version) {
            throw new RuntimeException("Metadata prompt tidak cocok dengan registry $task/$version");
        }
        preg_match('/^temperature:\s*([\d.]+)/m', $m[1], $temp);

        $map = [];
        foreach ($vars as $name => $value) {
            $map['{{'.$name.'}}'] = WrapUserData::escape((string) $value, $maxChars);
        }
        preg_match_all('/\{\{[A-Z_]+\}\}/', $m[3], $needed);
        if (array_diff($needed[0], array_keys($map))) {
            throw new RuntimeException("Variabel prompt $task belum lengkap");
        }
        $schema = json_decode($schema, true, 512, JSON_THROW_ON_ERROR);
        if (! is_array($schema) || (isset($schema['title']) && $schema['title'] !== "$task.$version")) {
            throw new RuntimeException("Metadata skema tidak cocok dengan registry $task/$version");
        }

        return [
            'system' => trim($m[2])."\n\nSkema JSON keluaran:\n".json_encode($schema, JSON_UNESCAPED_SLASHES),
            'user' => trim(strtr($m[3], $map)),
            'temperature' => (float) ($temp[1] ?? 0.2),
            'schema' => $schema,
            'name' => "$task@$version",
        ];
    }
}
