<?php

declare(strict_types=1);

namespace App\Ai\Guardrails;

use App\Ai\Schemas\SchemaValidator;

/** FR-AGT-01/03/07, AC-26: buang usulan di luar allowlist. Otorisasi tetap di backend-api. */
final class ProposalGuard
{
    private const FORBIDDEN = ['change_application_status', 'decide_application', 'update_match_score'];

    /** @param array $tools daftar ['name' => ..., 'arguments_schema' => [...]] dari request */
    public static function filter(array $proposals, array $tools, int $limit = 8): array
    {
        $allowed = array_column($tools, null, 'name');
        $clean = [];
        foreach ($proposals as $p) {
            $name = $p['tool_name'];
            if (in_array($name, self::FORBIDDEN, true) || ! isset($allowed[$name])) {
                continue;
            }
            if (SchemaValidator::validate($p['arguments'], $allowed[$name]['arguments_schema'] ?? ['type' => 'object'])) {
                continue;
            }
            $clean[] = ['tool_name' => $name, 'arguments' => (object) $p['arguments']];
        }

        return array_slice($clean, 0, max(0, min($limit, 8)));
    }
}
