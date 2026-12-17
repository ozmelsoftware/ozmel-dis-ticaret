<?php
declare(strict_types=1);

/**
 * Yonetim Raporu — gunluk e-posta gonderimi (docs/yonetim-raporu-brief.md).
 *
 * Sunucuda zamanlanmis gorev (Plesk → Zamanlanmis Gorevler), or. her gun 18:00:
 *   php /var/www/vhosts/…/httpdocs/test/tools/rapor_gonder.php
 * Secenekler:
 *   --date=YYYY-MM-DD   rapor gunu (varsayilan: bugun, Europe/Istanbul)
 *   --dry-run           gondermez, gunluge yazmaz; kime gidecegini listeler
 *   --tenant=N          (varsayilan 1)
 * Cikis kodu: 0 hepsi gitti · 1 en az bir hata · 2 ayar/girdi hatasi.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Yalniz komut satirindan calisir.\n");
}

spl_autoload_register(static function (string $class): void {
    if (!str_starts_with($class, 'App\\')) {
        return;
    }
    $path = dirname(__DIR__) . '/src/' . str_replace('\\', '/', substr($class, 4)) . '.php';
    if (is_file($path)) {
        require $path;
    }
});

use App\Core\Context;
use App\Service\ManagementReport;

date_default_timezone_set('Europe/Istanbul');
$opt = getopt('', ['date::', 'dry-run', 'tenant::']);
$date = (string) ($opt['date'] ?? date('Y-m-d'));
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
    fwrite(STDERR, "Gecersiz --date: $date\n");
    exit(2);
}
$dry = array_key_exists('dry-run', $opt);
$ctx = new Context(tenantId: (int) ($opt['tenant'] ?? 1), userId: 0, role: 'editor', displayName: 'Rapor (otomatik)');

try {
    $res = (new ManagementReport($ctx))->sendAll($date, 'otomatik', $dry);
} catch (RuntimeException $e) {
    if ($e->getMessage() === 'MAIL_NOT_CONFIGURED') {
        fwrite(STDERR, "E-posta ayari yok: config.php icine 'mail' bolumunu ekleyin (bkz. docs/yonetim-raporu-brief.md).\n");
        exit(2);
    }
    throw $e;
}

echo ($dry ? '[DENEME] ' : '') . "Rapor $date — gonderildi: {$res['sent']}, hata: {$res['failed']}\n";
foreach ($res['results'] as $r) {
    echo "  {$r['name']} <{$r['email']}>: {$r['status']}" . ($r['error'] ? " — {$r['error']}" : '') . "\n";
}
if ($res['results'] === []) {
    echo "  (etkin e-posta alicisi yok — Yonetim Raporu → Gonder & Alicilar)\n";
}
exit($res['failed'] > 0 ? 1 : 0);
