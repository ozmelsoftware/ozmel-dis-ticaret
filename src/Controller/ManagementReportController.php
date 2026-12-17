<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Mailer;
use App\Core\Response;
use App\Service\ManagementReport;
use RuntimeException;

/**
 * Yonetim Raporu (docs/yonetim-raporu-brief.md).
 *   GET  management-report?date=YYYY-MM-DD  → e-posta ozetinin verisi + ayar durumu
 *   POST management-report {date}           → etkin e-posta alicilarina gonder (dugme)
 * Her gun otomatik gonderim: tools/rapor_gonder.php (ayni servis).
 */
final class ManagementReportController
{
    public function __construct(private Context $ctx) {}

    public function index(array $query): never
    {
        $date = $this->date($query['date'] ?? null);
        $svc = new ManagementReport($this->ctx);
        Response::ok($svc->summary($date), [
            'mailConfigured' => Mailer::fromConfig() !== null,
            'appUrl' => ManagementReport::appUrl(),
        ]);
    }

    public function show(int $id): never
    {
        Response::fail(404, 'Bulunamadi');
    }

    public function store(array $input): never
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin duzenleme yetkisi gerekiyor', 'READ_ONLY');
        }
        $date = $this->date($input['date'] ?? null);
        try {
            $res = (new ManagementReport($this->ctx))->sendAll($date, 'manuel');
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'MAIL_NOT_CONFIGURED') {
                Response::fail(503, 'E-posta ayari yapilmamis (sunucuda config.php icinde mail bolumu).', 'MAIL_NOT_CONFIGURED');
            }
            throw $e;
        }
        Response::ok($res);
    }

    private function date(mixed $v): string
    {
        $v = is_string($v) ? trim($v) : '';
        if ($v === '') {
            return (new \DateTimeImmutable('now', new \DateTimeZone('Europe/Istanbul')))->format('Y-m-d');
        }
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);
        if ($d === false || $d->format('Y-m-d') !== $v) {
            Response::invalid(['date' => 'Tarih YYYY-AA-GG olmali']);
        }
        return $v;
    }
}
