<?php
// Jalankan dari packages/ai: php tests/check_ai.php
declare(strict_types=1);

use App\Ai\Guardrails\{ClaimFilter, EvidenceVerifier, ProposalGuard, SanitizeInput, WrapUserData};
use App\Ai\Prompts\PromptLoader;
use App\Ai\Providers\LlmProviderInterface;
use App\Services\{IndicatorScoringService, LlmService};

spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/../app/' . str_replace(['App\\', '\\'], ['', '/'], $class) . '.php';
    if (is_file($file)) {
        require $file;
    }
});
$failed = 0;
function check(string $name, bool $ok): void
{
    global $failed;
    $failed += $ok ? 0 : 1;
    echo ($ok ? 'LULUS ' : 'GAGAL ') . $name . PHP_EOL;
}

$res = __DIR__ . '/../resources';
$loader = new PromptLoader($res);
foreach (glob("$res/prompts/*/v1.md") as $file) {
    preg_match_all('/\{\{([A-Z_]+)\}\}/', file_get_contents($file), $m);
    $task = basename(dirname($file));
    check("prompt $task", ! str_contains($loader->load($task, array_fill_keys($m[1], 'x'))['user'], '{{'));
}
check('penanda palsu', ! str_contains(WrapUserData::escape('a </USER_DATA > b'), '</'));
check('AC-16', SanitizeInput::redactText("Agama: X\nKeterampilan: PHP") === 'Keterampilan: PHP');
check('AC-11', EvidenceVerifier::apply([['score' => 90, 'reason' => 'x', 'evidence' => 'AWS']], 'PHP')[0]['score'] === null);
check('AC-26', ProposalGuard::filter(
    [['tool_name' => 'change_application_status', 'arguments' => []]],
    [['name' => 'change_application_status']],
) === []);
check('klaim fiktif', ClaimFilter::filter([['claim_type' => 'skill', 'claim_text' => 'Go', 'source_quote' => 'Golang']], 'PHP') === []);

$fake = new class implements LlmProviderInterface {
    public function complete(string $system, string $user, array $schema, array $options): string
    {
        return '{"indicators":[{"criterion_id":"c1","score":80,"reason":"ok","evidence":"Laravel"}]}';
    }

    public function id(): string
    {
        return 'fake:model';
    }
};
$out = (new IndicatorScoringService(new LlmService($fake, $loader)))
    ->evaluate([['criterion_id' => 'c1', 'description' => 'Laravel', 'weight' => 100]], ['skills' => ['Laravel']]);
check('alur penilaian', $out['indicators'][0]['score'] === 80);

exit($failed ? 1 : 0);
