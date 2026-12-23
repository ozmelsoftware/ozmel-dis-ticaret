<?php
declare(strict_types=1);

namespace App\Service;

use App\Core\Context;
use App\Core\Mailer;
use App\Repository\ManagementReportRepository;
use App\Repository\ReportDispatchRepository;
use App\Repository\ReportRecipientRepository;
use RuntimeException;
use Throwable;

/**
 * Yonetim Raporu — e-posta ozeti ve gonderimi (docs/yonetim-raporu-brief.md).
 * Hem API ucu (dugme) hem tools/rapor_gonder.php (her gun otomatik) bunu kullanir.
 *
 * Ozet: gunluk uretim (plan + vardiya girisleri + is emri %/kalan) ve siparis ilerlemesi
 * (Satis Raporlari panosuyla ayni %: tamamlanan adim / adim). Stok rakami YOK (hesap FE'de);
 * e-postada stok bolumu yalniz link.
 */
final class ManagementReport
{
    public function __construct(private Context $ctx) {}

    public function summary(string $date): array
    {
        $repo = new ManagementReportRepository($this->ctx);

        // --- Uretim --- (18 Aralik: planli is emirleri + o gun giris yapilan plansiz is emirleri;
        // her satirda o gunun kayitlari (vardiya, operator, durus, not) ve "bugun kapandi" isareti)
        $entries = [];
        foreach ($repo->dayEntries($date) as $e) {
            $entries[(int) $e['wo_id']][] = [
                'shift' => (string) $e['shift'], 'qty' => (float) $e['actual_quantity'], 'scrap' => (float) $e['scrap_quantity'],
                'operator' => $e['operator'] !== null ? (string) $e['operator'] : null,
                'dtStart' => $e['downtime_start'] !== null ? substr((string) $e['downtime_start'], 0, 5) : null,
                'dtEnd' => $e['downtime_end'] !== null ? substr((string) $e['downtime_end'], 0, 5) : null,
                'reason' => $e['reason'] !== null ? (string) $e['reason'] : null,
                'note' => trim((string) ($e['note'] ?? '')),
            ];
        }
        $rows = [];
        $tot = ['planned' => 0, 'dayTarget' => 0.0, 'sabah' => 0.0, 'ogle' => 0.0, 'diger' => 0.0,
                'plannedEntered' => 0.0, 'unplanned' => 0, 'closed' => 0, 'downtimes' => 0];
        $satir = function (array $r, bool $planli) use (&$tot, $entries): array {
            $woTarget = (float) $r['wo_target'];
            $done = (float) $r['wo_done'];
            $before = (float) $r['wo_done_before'];
            $gun = (float) $r['sabah'] + (float) $r['ogle'] + (float) $r['diger'];
            $dayTarget = $planli ? (float) $r['day_target'] : null;
            $kapandi = $woTarget > 0 && $done >= $woTarget && $before < $woTarget;
            $kay = $entries[(int) $r['wo_id']] ?? [];
            $tot['sabah'] += (float) $r['sabah'];
            $tot['ogle'] += (float) $r['ogle'];
            $tot['diger'] += (float) $r['diger'];
            if ($planli) { $tot['planned']++; $tot['dayTarget'] += $dayTarget; $tot['plannedEntered'] += $gun; } else { $tot['unplanned']++; }
            if ($kapandi) $tot['closed']++;
            $tot['downtimes'] += count(array_filter($kay, static fn($k) => $k['dtStart'] !== null));
            return [
                // Is emri no bos olabiliyor (eski kayitlar) → siparis no ile goster.
                'woNo' => ((string) $r['wo_no'] !== '' ? $r['wo_no'] : (string) $r['order_no']) . ($r['split_label'] ? '/' . $r['split_label'] : ''),
                'center' => (string) $r['center'], 'operation' => (string) $r['operation'], 'product' => (string) $r['product'],
                'planned' => $planli, 'closedToday' => $kapandi, 'sharedWith' => (int) ($r['shared_n'] ?? 0),
                'dayTarget' => $dayTarget, 'sabah' => (float) $r['sabah'], 'ogle' => (float) $r['ogle'],
                'diger' => (float) $r['diger'], 'gun' => $gun,
                'woTarget' => $woTarget, 'woDone' => $done,
                'pct' => $woTarget > 0 ? (int) min(100, round($done / $woTarget * 100)) : 0,   // hesapKatalog: woProgressDay
                'left' => max(0.0, $woTarget - $done),
                'dayPct' => $dayTarget > 0 ? (int) round($gun / $dayTarget * 100) : null,   // hesapKatalog: dayPct
                'entries' => $kay,
            ];
        };
        foreach ($this->sharedDayTargets($repo->dayPlan($date), $date) as $r) $rows[] = $satir($r, true);
        foreach ($repo->dayUnplannedProduced($date) as $r) $rows[] = $satir($r, false);
        usort($rows, static fn($a, $b) => [$a['center'], $a['woNo']] <=> [$b['center'], $b['woNo']]);
        $tot['entered'] = $tot['sabah'] + $tot['ogle'] + $tot['diger'];
        // % = planli is emirlerinin girisleri / gunluk hedef (plansiz girisler hedefe eklenmez)
        $tot['pct'] = $tot['dayTarget'] > 0 ? (int) round($tot['plannedEntered'] / $tot['dayTarget'] * 100) : 0;   // hesapKatalog: dayTotalPct

        // --- Siparisler (pano: uretimi bitmemis + sevk edilmemis) ---
        $orders = $repo->openSalesOrders();
        $wos = $repo->workOrdersWithProduced(array_map(static fn($o) => (int) $o['id'], $orders), $date);
        $byOrder = [];
        foreach ($wos as $w) {
            $byOrder[(int) $w['order_id']][] = $w;
        }
        $list = [];
        $hazir = [];   // uretimi bitmis, sevk edilmemis → "Sevke Hazir" sekmesi (18 Aralik)
        foreach ($orders as $o) {
            $steps = $byOrder[(int) $o['id']] ?? [];
            $doneSteps = 0;
            $stepOut = [];
            foreach ($steps as $s) {
                $tgt = (float) $s['target_quantity'];
                $d = (float) $s['done'];
                if ($tgt > 0 && $d >= $tgt) $doneSteps++;
                // done/target: "nasil hesaplandi" kutusu icin (21 Aralik; hesapKatalog: woProgressDay)
                $stepOut[] = ['operation' => (string) $s['operation'], 'pct' => $tgt > 0 ? (int) min(100, round($d / $tgt * 100)) : 0,
                              'done' => $d, 'target' => $tgt];
            }
            if ($steps !== [] && $doneSteps === count($steps)) {   // uretimi bitti → panoda yok, Sevke Hazir'da
                $son = array_filter(array_map(static fn($s) => $s['last_date'], $steps));
                $hazir[] = [
                    'orderNo' => (string) ($o['order_no'] ?: $o['sales_order_no']), 'salesOrderNo' => (string) $o['sales_order_no'],
                    'customer' => (string) $o['customer'], 'product' => (string) $o['product'],
                    'qty' => (float) $o['target_quantity'], 'due' => $o['requested_delivery_date'],
                    'finishedDate' => $son ? max($son) : null,
                    'late' => $o['requested_delivery_date'] !== null && $o['requested_delivery_date'] < $date,
                ];
                continue;
            }
            $list[] = [
                'orderNo' => (string) ($o['order_no'] ?: $o['sales_order_no']),
                'customer' => (string) $o['customer'], 'product' => (string) $o['product'],
                'qty' => (float) $o['target_quantity'], 'due' => $o['requested_delivery_date'],
                'pct' => $steps ? (int) round($doneSteps / count($steps) * 100) : 0,   // hesapKatalog: orderStepsPct
                'late' => $o['requested_delivery_date'] !== null && $o['requested_delivery_date'] < $date,
                'noWorkOrders' => $steps === [],
                'steps' => $stepOut,
            ];
        }
        usort($list, static fn($a, $b) => strcmp($a['due'] ?? '9999-99-99', $b['due'] ?? '9999-99-99'));
        $ord = [
            'count' => count($list),
            'avgPct' => $list ? (int) round(array_sum(array_column($list, 'pct')) / count($list)) : 0,   // hesapKatalog: orderAvgPct
            'late' => count(array_filter($list, static fn($x) => $x['late'])),
            'list' => $list,
        ];

        usort($hazir, static fn($a, $b) => strcmp($a['due'] ?? '9999-99-99', $b['due'] ?? '9999-99-99'));
        $ready = ['count' => count($hazir), 'qty' => array_sum(array_column($hazir, 'qty')), 'list' => $hazir];

        return ['date' => $date, 'production' => ['totals' => $tot, 'rows' => $rows], 'orders' => $ord, 'ready' => $ready];
    }

    public static function appUrl(): string
    {
        $config = require dirname(__DIR__, 2) . '/config.php';
        $u = (string) ($config['app_url'] ?? '');
        return $u === '' ? '' : rtrim($u, '/') . '/';
    }

    public static function link(string $date, string $bolum): string
    {
        return self::appUrl() . 'index.html#yonetim-raporu?gun=' . $date . '&bolum=' . $bolum;
    }

    /** Alicinin sectigi bolumlerle HTML e-posta. */
    public function emailHtml(array $sum, array $recipient): string
    {
        $e = static fn($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
        $n = static fn($v) => number_format((float) $v, 0, ',', '.');
        $d = $sum['date'];
        $tarih = date('d.m.Y', strtotime($d));
        $btn = static fn(string $href, string $txt) => $href === '' ? '' :
            '<p style="margin:10px 0 0;"><a href="' . htmlspecialchars($href, ENT_QUOTES, 'UTF-8') . '" style="display:inline-block;background:#1f6feb;color:#fff;text-decoration:none;padding:8px 14px;border-radius:4px;font-size:14px;">' . htmlspecialchars($txt, ENT_QUOTES, 'UTF-8') . ' →</a></p>';
        $box = static fn(string $title, string $inner) =>
            '<div style="border:1px solid #d0d7de;border-radius:6px;padding:14px 16px;margin:0 0 14px;"><div style="font-size:16px;font-weight:600;margin-bottom:8px;">' . $title . '</div>' . $inner . '</div>';
        $th = 'style="text-align:left;padding:4px 6px;border-bottom:1px solid #d0d7de;font-size:12px;color:#57606a;"';
        $td = 'style="padding:4px 6px;border-bottom:1px solid #eaeef2;font-size:13px;"';
        $tdr = 'style="padding:4px 6px;border-bottom:1px solid #eaeef2;font-size:13px;text-align:right;"';

        $html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#24292f;max-width:640px;">'
            . '<h2 style="margin:0 0 4px;font-size:20px;">Özmel — Günlük Yönetim Raporu</h2>'
            . '<div style="color:#57606a;font-size:13px;margin-bottom:14px;">' . $e($tarih) . '</div>';

        if (!empty($recipient['rep_production'])) {
            $p = $sum['production'];
            $t = $p['totals'];
            $inner = '<div style="font-size:14px;line-height:1.6;">'
                . '<b>' . $n($t['planned']) . '</b> iş emri planlandı · günlük hedef <b>' . $n($t['dayTarget']) . '</b> adet<br>'
                . 'Sabah <b>' . $n($t['sabah']) . '</b> · Öğleden sonra <b>' . $n($t['ogle']) . '</b>'
                . ($t['diger'] > 0 ? ' · Diğer <b>' . $n($t['diger']) . '</b>' : '')
                . ' · Toplam <b>' . $n($t['entered']) . '</b> adet (plana göre <b>%' . $e($t['pct']) . '</b>)'
                . ($t['unplanned'] ? '<br>Plan dışı <b>' . $n($t['unplanned']) . '</b> iş emrine giriş yapıldı' : '')
                . ($t['closed'] ? '<br><b>' . $n($t['closed']) . '</b> iş emri bugün kapandı' : '') . '</div>';
            $geride = array_filter($p['rows'], static fn($r) => $r['left'] > 0);
            usort($geride, static fn($a, $b) => $a['pct'] <=> $b['pct']);
            $geride = array_slice($geride, 0, 5);
            if ($geride) {
                $inner .= '<div style="font-size:12px;color:#57606a;margin:10px 0 4px;">En geride kalan iş emirleri</div><table style="border-collapse:collapse;width:100%;">'
                    . "<tr><th $th>İş emri</th><th $th>Makine</th><th $th>Bugün</th><th $th>İlerleme</th><th $th>Kalan</th></tr>";
                foreach ($geride as $r) {
                    $inner .= "<tr><td $td>İE-" . $e($r['woNo']) . "<br><span style=\"color:#57606a;font-size:12px;\">" . $e($r['product'] . ' · ' . $r['operation']) . "</span></td><td $td>" . $e($r['center'])
                        . "</td><td $tdr>" . $n($r['gun']) . "</td><td $tdr>%" . $e($r['pct']) . "</td><td $tdr>" . $n($r['left']) . '</td></tr>';
                }
                $inner .= '</table>';
            }
            $html .= $box('Günlük Üretim', $inner . $btn(self::link($d, 'uretim'), 'Üretim detayı'));
        }

        if (!empty($recipient['rep_orders'])) {
            $o = $sum['orders'];
            $inner = '<div style="font-size:14px;line-height:1.6;"><b>' . $n($o['count']) . '</b> açık sipariş · ortalama ilerleme <b>%' . $e($o['avgPct']) . '</b>'
                . ($o['late'] ? ' · <span style="color:#cf222e;"><b>' . $n($o['late']) . '</b> sipariş gecikmede</span>' : '')
                . (!empty($sum['ready']['count']) ? '<br><b>' . $n($sum['ready']['count']) . '</b> sipariş sevke hazır (' . $n($sum['ready']['qty']) . ' adet)' : '') . '</div>';
            if ($o['list']) {
                $inner .= '<table style="border-collapse:collapse;width:100%;margin-top:8px;">'
                    . "<tr><th $th>Sipariş</th><th $th>Ürün</th><th $th>Teslim</th><th $th>İlerleme</th></tr>";
                foreach (array_slice($o['list'], 0, 8) as $x) {
                    $renk = $x['pct'] >= 100 ? '#1a7f37' : ($x['pct'] > 0 ? '#1f6feb' : '#8c959f');
                    $bar = '<span style="display:inline-block;width:70px;height:8px;background:#eaeef2;vertical-align:middle;"><span style="display:block;height:8px;width:' . (int) $x['pct'] . '%;background:' . $renk . ';"></span></span>';
                    $inner .= "<tr><td $td>" . $e($x['orderNo']) . ($x['late'] ? ' <span style="color:#cf222e;font-size:11px;">GECİKME</span>' : '')
                        . "</td><td $td>" . $e($x['product']) . "</td><td $td>" . ($x['due'] ? $e(date('d.m.Y', strtotime($x['due']))) : '—')
                        . "</td><td $tdr>$bar %" . $e($x['pct']) . '</td></tr>';
                }
                $inner .= '</table>';
                if (count($o['list']) > 8) $inner .= '<div style="font-size:12px;color:#57606a;margin-top:6px;">+' . (count($o['list']) - 8) . ' sipariş daha</div>';
            }
            $html .= $box('Sipariş İlerleme', $inner . $btn(self::link($d, 'siparis'), 'Tüm siparişler'));
        }

        if (!empty($recipient['rep_stock'])) {
            $html .= $box('Stok Durumu', '<div style="font-size:14px;">Hammadde, satınalınan malzeme ve yarı mamül stokları gün sonu itibarıyla programda.</div>'
                . $btn(self::link($d, 'stok'), 'Stok durumu'));
        }

        $gs = implode(',', array_filter([
            !empty($recipient['rep_production']) ? 'u' : null, !empty($recipient['rep_orders']) ? 's' : null, !empty($recipient['rep_stock']) ? 'k' : null,
        ]));
        $html .= $btn(self::link($d, 'tum') . ($gs !== '' && $gs !== 'u,s,k' ? '&goster=' . $gs : ''), 'Günün raporunun tamamı');
        return $html . '<div style="font-size:11px;color:#8c959f;margin-top:8px;">Bu e-posta Özmel programından otomatik gönderildi. Linkler giriş ister.</div></div>';
    }

    /**
     * Etkin e-posta alicilarina gonderir; her alici icin gunluge yazar.
     * @return array{sent:int, failed:int, results:list<array>}
     */
    public function sendAll(string $date, string $trigger, bool $dryRun = false): array
    {
        $mailer = Mailer::fromConfig();
        if ($mailer === null && !$dryRun) {
            throw new RuntimeException('MAIL_NOT_CONFIGURED');
        }
        $sum = $this->summary($date);
        $recipients = (new ReportRecipientRepository($this->ctx))->activeEmailRecipients();
        $log = new ReportDispatchRepository($this->ctx);
        $subject = 'Özmel Günlük Rapor — ' . date('d.m.Y', strtotime($date));
        $out = ['sent' => 0, 'failed' => 0, 'results' => []];
        foreach ($recipients as $r) {
            $status = 'gönderildi';
            $error = null;
            try {
                if (!$dryRun) $mailer->send((string) $r['email'], $subject, $this->emailHtml($sum, $r));
            } catch (Throwable $ex) {
                $status = 'hata';
                $error = mb_substr($ex->getMessage(), 0, 500);
            }
            if (!$dryRun) {
                $log->create([
                    'report_date' => $date, 'trigger_type' => $trigger, 'channel' => 'e-posta',
                    'recipient_id' => (int) $r['id'], 'address' => (string) $r['email'], 'status' => $status, 'error' => $error,
                ]);
            }
            $status === 'gönderildi' ? $out['sent']++ : $out['failed']++;
            $out['results'][] = ['name' => $r['name'], 'email' => $r['email'], 'status' => $status, 'error' => $error];
        }
        return $out;
    }

    /**
     * Ortak gunluk hedef (23 Aralik; vardiya kaydindaki ProductionRepository kuraliyla ayni):
     * SHARED_FROM ve sonrasi, ayni gun ayni makineye planlanmis >= 2 farkli is emri makinenin gunluk
     * kapasitesini paylasir. E = Σ gun uretimi_i ÷ ham plan hedefi_i; gunluk hedef_i = uretim_i ÷ E
     * (tam adet) → hepsinin gunluk % si ayni. Hic uretim yoksa ham hedef esit bolunur.
     */
    private function sharedDayTargets(array $plans, string $date): array
    {
        if ($date < \App\Repository\ProductionRepository::SHARED_FROM) return $plans;
        $gruplar = [];
        foreach ($plans as $i => $r) {
            if ((float) ($r['day_cap'] ?? 0) > 0) $gruplar[(int) $r['wc_id']][] = $i;
        }
        foreach ($gruplar as $idx) {
            $wos = array_unique(array_map(static fn($i) => (int) $plans[$i]['wo_id'], $idx));
            if (count($wos) < 2) continue;
            $gun = static fn($r) => (float) $r['sabah'] + (float) $r['ogle'] + (float) $r['diger'];
            $e = 0.0;
            foreach ($idx as $i) $e += $gun($plans[$i]) / (float) $plans[$i]['day_cap'];
            foreach ($idx as $i) {
                $h = $e > 0 ? $gun($plans[$i]) / $e : (float) $plans[$i]['day_cap'] / count($idx);
                $h = round($h);
                if ($h < 1 && $gun($plans[$i]) > 0) $h = 1.0;
                $plans[$i]['day_target'] = $h;
                $plans[$i]['shared_n'] = count($wos);
            }
        }
        return $plans;
    }
}
