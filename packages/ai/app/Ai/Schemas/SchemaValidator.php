<?php

declare(strict_types=1);

namespace App\Ai\Schemas;

/** NFR-AI-04: validator untuk subset JSON Schema yang dipakai di packages/ai/schemas. */
final class SchemaValidator
{
    /** @return string[] daftar galat, kosong berarti valid. Dekode JSON dengan associative = true. */
    public static function validate(mixed $data, array $schema, string $path = '$'): array
    {
        $types = (array) ($schema['type'] ?? []);
        if ($types && ! array_filter($types, fn (string $t): bool => self::is($data, $t))) {
            return ["$path: tipe harus " . implode('|', $types)];
        }
        $errors = [];
        if (isset($schema['enum']) && ! in_array($data, $schema['enum'], true)) {
            $errors[] = "$path: nilai di luar enum";
        }
        if (is_string($data)) {
            if (isset($schema['minLength']) && mb_strlen($data) < $schema['minLength']) {
                $errors[] = "$path: terlalu pendek";
            }
            if (isset($schema['pattern']) && ! preg_match('~' . $schema['pattern'] . '~u', $data)) {
                $errors[] = "$path: format salah";
            }
        }
        if (is_int($data) || is_float($data)) {
            if (isset($schema['minimum']) && $data < $schema['minimum']) {
                $errors[] = "$path: di bawah minimum";
            }
            if (isset($schema['maximum']) && $data > $schema['maximum']) {
                $errors[] = "$path: di atas maksimum";
            }
        }
        if (is_array($data) && in_array('array', $types, true)) {
            if (count($data) < ($schema['minItems'] ?? 0) || count($data) > ($schema['maxItems'] ?? PHP_INT_MAX)) {
                $errors[] = "$path: jumlah item salah";
            }
            foreach ($data as $i => $item) {
                array_push($errors, ...self::validate($item, $schema['items'] ?? [], "{$path}[$i]"));
            }
        }
        if (is_array($data) && in_array('object', $types, true)) {
            foreach ($schema['required'] ?? [] as $key) {
                if (! array_key_exists($key, $data)) {
                    $errors[] = "$path.$key: wajib ada";
                }
            }
            foreach ($data as $key => $value) {
                if (isset($schema['properties'][$key])) {
                    array_push($errors, ...self::validate($value, $schema['properties'][$key], "$path.$key"));
                } elseif (($schema['additionalProperties'] ?? true) === false) {
                    $errors[] = "$path.$key: tidak diizinkan";
                }
            }
        }

        return $errors;
    }

    /** Setiap indikator harus dinilai tepat satu kali. */
    public static function sameCriteria(array $indicators, array $criteria): bool
    {
        $got = array_column($indicators, 'criterion_id');
        $want = array_column($criteria, 'criterion_id');
        sort($got);
        sort($want);

        return $got === $want;
    }

    private static function is(mixed $v, string $type): bool
    {
        return match ($type) {
            'null' => $v === null,
            'string' => is_string($v),
            'boolean' => is_bool($v),
            'integer' => is_int($v),
            'number' => is_int($v) || is_float($v),
            'array' => is_array($v) && array_is_list($v),
            'object' => is_array($v) && ($v === [] || ! array_is_list($v)),
            default => false,
        };
    }
}
