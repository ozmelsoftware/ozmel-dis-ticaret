<?php
declare(strict_types=1);

/**
 * Bekleyen migration'ları uygular — staging'de Plesk "Ek dağıtım eylemleri"nden çağrılır:
 *
 *     php tools/migrate.php
 *
 * Kurallar:
 *  - Yalnız komut satırından çalışır (web'den erişilemez).
 *  - Yalnız schema_migrations'taki EN SON kayıtlı sürümden SONRAKİ dosyaları çalıştırır.
 *    Eski numaralı ama kaydı olmayan dosyalar (elle uygulanmış, kaydı düşmemiş olabilir)
 *    çalıştırılmaz, yalnız uyarı verilir.
 *  - Her migration kendi sonunda `INSERT IGNORE INTO schema_migrations` yazar (repo kuralı);
 *    yazmasa da başarılı bitince araç kaydı kendisi ekler.
 *  - Bir migration hata verirse durur, sonrakileri çalıştırmaz, çıkış kodu 1 olur.
 *  - Üretim veritabanında (config 'auto_migrate' => false ya da db_name = ozmel_db) çalışmaz;
 *    --uretim ile bilinçli olarak zorlanabilir.
 *
 * Seçenekler: --kuru (yalnız listeler, çalıştırmaz), --uretim
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$kok = dirname(__DIR__);
$args = array_slice($argv, 1);
$kuru = in_array('--kuru', $args, true);
$uretimZorla = in_array('--uretim', $args, true);

$config = require $kok . '/config.php';
$dbName = (string) ($config['db_name'] ?? '');

$uretimMi = ($config['auto_migrate'] ?? null) === false || $dbName === 'ozmel_db';
if ($uretimMi && !$uretimZorla) {
    fwrite(STDOUT, "[migrate] '$dbName' üretim olarak işaretli — otomatik migration atlandı (zorlamak için --uretim).\n");
    exit(0);
}

mysqli_report(MYSQLI_REPORT_OFF);
$db = @new mysqli((string) $config['db_host'], (string) $config['db_user'], (string) $config['db_pass'], $dbName);
if ($db->connect_errno) {
    fwrite(STDERR, "[migrate] Veritabanına bağlanılamadı: {$db->connect_error}\n");
    exit(1);
}
$db->set_charset('utf8mb4');

// Aynı anda iki dağıtım çalışırsa ikincisi beklesin / çıksın
$kilit = $db->query("SELECT GET_LOCK('ozmel_migrate', 30) AS k")->fetch_assoc();
if ((int) ($kilit['k'] ?? 0) !== 1) {
    fwrite(STDERR, "[migrate] Başka bir migration çalışıyor — çıkıldı.\n");
    exit(1);
}

$db->query("CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
)");

$kayitli = [];
$res = $db->query('SELECT version FROM schema_migrations');
while ($row = $res->fetch_assoc()) {
    $kayitli[$row['version']] = true;
}

$dosyalar = glob($kok . '/migrations/*.sql') ?: [];
sort($dosyalar, SORT_STRING);
$surumler = array_map(fn($f) => basename($f, '.sql'), $dosyalar);

$sonKayitli = '';
foreach ($surumler as $s) {
    if (isset($kayitli[$s]) && strcmp($s, $sonKayitli) > 0) $sonKayitli = $s;
}

$bekleyen = [];
$atlanan = [];
foreach ($dosyalar as $i => $f) {
    $s = $surumler[$i];
    if (isset($kayitli[$s])) continue;
    if (strcmp($s, $sonKayitli) > 0) $bekleyen[] = $f;
    else $atlanan[] = $s;
}

if ($atlanan) {
    fwrite(STDOUT, "[migrate] UYARI — kaydı olmayan eski migration'lar çalıştırılmadı: " . implode(', ', $atlanan) . "\n");
}
if (!$bekleyen) {
    fwrite(STDOUT, "[migrate] $dbName güncel (son: " . ($sonKayitli ?: '-') . ").\n");
    exit(0);
}

foreach ($bekleyen as $f) {
    $s = basename($f, '.sql');
    if ($kuru) {
        fwrite(STDOUT, "[migrate] (kuru) çalıştırılacak: $s\n");
        continue;
    }
    $sql = file_get_contents($f);
    $t0 = microtime(true);
    $hata = null;
    if (!$db->multi_query($sql)) {
        $hata = $db->error;
    } else {
        do {
            if ($r = $db->store_result()) $r->free();
            if ($db->errno) { $hata = $db->error; break; }
        } while ($db->more_results() && $db->next_result());
        if ($hata === null && $db->errno) $hata = $db->error;
    }
    if ($hata !== null) {
        @$db->query('ROLLBACK');
        fwrite(STDERR, "[migrate] HATA $s: $hata\n[migrate] Durduruldu — sonraki migration'lar çalıştırılmadı.\n");
        exit(1);
    }
    $st = $db->prepare('INSERT IGNORE INTO schema_migrations (version) VALUES (?)');
    $st->bind_param('s', $s);
    $st->execute();
    fwrite(STDOUT, sprintf("[migrate] uygulandı: %s (%.1f sn)\n", $s, microtime(true) - $t0));
}

$db->query("SELECT RELEASE_LOCK('ozmel_migrate')");
exit(0);
