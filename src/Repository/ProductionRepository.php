<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/**
 * Uretim kayitlari. Ust kayit (is emri) silinince FK ON DELETE CASCADE ile gider;
 * bu tablo kaskad zincirinin YAPRAGIDIR (altinda cocuk yok), ozel silme yok.
 */
final class ProductionRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'production';
    }

    protected function columns(): array
    {
        $cols = [
            'work_order_id', 'date', 'shift', 'target_quantity', 'actual_quantity',
            'scrap_quantity', 'operator_id', 'downtime_start', 'downtime_end',
            'downtime_reason_id', 'note',
        ];
        if ($this->hasCapacityTarget()) $cols[] = 'capacity_target';
        return $cols;
    }

    /** Migration 058 uygulanmis mi (capacity_target sutunu) — kod migration'dan once dagitilirsa da calissin. */
    public function hasCapacityTarget(): bool
    {
        static $var = null;
        if ($var === null) {
            $st = $this->pdo()->query("SHOW COLUMNS FROM production LIKE 'capacity_target'");
            $var = $st !== false && $st->fetch() !== false;
        }
        return $var;
    }

    /**
     * Ortak vardiya hedefi bu tarihten itibaren (23 Aralik, Oytun): ayni makinede ayni gun ve
     * vardiyada birden fazla is emrine giris varsa makinenin vardiya kapasitesi paylasilir.
     * Gecmis henuz yeniden hesaplanmadi (karar: once tutarsizlik kontrolu); gecmisi acmak icin bu
     * tarih geri cekilir + gecmis kayitlar icin tek seferlik yeniden hesap calistirilir.
     */
    public const SHARED_FROM = '2026-12-24';

    /**
     * Vardiya hedefleri (18 Aralik 058 + 23 Aralik ortak hedef):
     *  - Tek basina: hedef = MIN(kapasite vardiya hedefi, is emrinde bu kayittan once kalan);
     *    kalan 0 ise MIN(kapasite hedefi, uretilen). Sira: tarih, Sabah → Ogleden Sonra → Mesai, id.
     *  - Ortak (SHARED_FROM ve sonrasi): o gun Uretim Plani'nda AYNI MAKINEYE birlikte konmus >= 2
     *    farkli is emrinin ayni vardiyadaki kayitlari (kapasite hedefi dolu). Makine = o gunun plani;
     *    plansiz giris hicbir gruba girmez (is emrinin kendi makinesi fiilen kullanilan makine
     *    olmayabilir — gecmis veride bu yuzden %300'lere cikan sahte gruplar vardi). vardiyanin kullanilan orani E = Σ uretilen_i / kapasite_i; her kayda
     *    hedef_i = uretilen_i / E (tam adete yuvarlanir) → hepsinin verimi ayni (E), hedefler toplami
     *    ≈ vardiya kapasitesi.
     *    Hic uretim yoksa (E = 0) hedef_i = kapasite_i / kayit sayisi.
     * Kapasite hedefi capacity_target'ta (yoksa — migration oncesi — target_quantity).
     * updated_at degistirilmez: baska ekranda acik kartlar 409 STALE almasin.
     */
    public function recalcTargets(int $workOrderId): void
    {
        $capCol = $this->capCol();
        $st = $this->pdo()->prepare(
            "SELECT p.id, p.date, p.shift, p.target_quantity, p.$capCol AS cap, p.actual_quantity,
                    (SELECT MIN(mp.work_center_id) FROM machine_plans mp
                      WHERE mp.tenant_id = p.tenant_id AND mp.work_order_id = p.work_order_id AND mp.date = p.date) AS wc
               FROM production p
              WHERE p.tenant_id = ? AND p.work_order_id = ?
              ORDER BY p.date, FIELD(p.shift, 'Sabah', 'Öğleden Sonra', 'Mesai'), p.id"
        );
        $st->execute([$this->ctx->tenantId, $workOrderId]);
        $rows = $st->fetchAll();
        $woTarget = $this->woTarget($workOrderId);
        $onceki = 0.0;
        $ortak = [];
        foreach ($rows as $r) {
            $actual = (float) $r['actual_quantity'];
            $g = [(int) $r['wc'], (string) $r['date'], (string) $r['shift']];
            if ($r['cap'] !== null && $r['wc'] !== null && $this->isShared(...$g)) {
                $ortak[implode('|', $g)] = $g;          // grup ayri hesaplanir (diger is emirleriyle)
            } elseif ($r['cap'] !== null) {
                $cap = (float) $r['cap'];
                $hedef = min($cap, max($woTarget - $onceki, 0.0));
                if ($hedef <= 0) $hedef = min($cap, $actual);
                $this->setTarget($r, $hedef);
            }
            $onceki += $actual;
        }
        foreach ($ortak as $g) $this->sharedPass(...$g);
    }

    /**
     * Bir vardiya grubunu (makine, gun, vardiya) yeniden hesaplar — kayit silinince / is emri
     * degisince eski grubu icin: grup hala ortaksa paylastirir; degilse kalan is emirlerinin
     * tek basina hedefleri geri gelir.
     */
    public function recalcShiftGroup(int $workCenterId, string $date, string $shift): void
    {
        if ($this->isShared($workCenterId, $date, $shift)) { $this->sharedPass($workCenterId, $date, $shift); return; }
        foreach ($this->groupRows($workCenterId, $date, $shift) as $r) $this->recalcTargets((int) $r['work_order_id']);
    }

    /** Kaydin vardiya grubu: [makine, gun, vardiya] (kayit yoksa null). */
    public function shiftGroupOf(?array $row): ?array
    {
        if ($row === null || empty($row['work_order_id'])) return null;
        $wc = $this->pdo()->prepare('SELECT MIN(work_center_id) FROM machine_plans WHERE tenant_id = ? AND work_order_id = ? AND `date` = ?');
        $wc->execute([$this->ctx->tenantId, (int) $row['work_order_id'], (string) $row['date']]);
        $id = $wc->fetchColumn();
        return $id === false || $id === null ? null : [(int) $id, (string) $row['date'], (string) $row['shift']];
    }

    private function capCol(): string { return $this->hasCapacityTarget() ? 'capacity_target' : 'target_quantity'; }

    private function woTarget(int $workOrderId): float
    {
        $wo = $this->pdo()->prepare('SELECT target_quantity FROM work_orders WHERE id = ? AND tenant_id = ?');
        $wo->execute([$workOrderId, $this->ctx->tenantId]);
        return (float) ($wo->fetchColumn() ?: 0);
    }

    private function groupRows(int $workCenterId, string $date, string $shift): array
    {
        $capCol = $this->capCol();
        $st = $this->pdo()->prepare(
            "SELECT p.id, p.work_order_id, p.target_quantity, p.$capCol AS cap, p.actual_quantity
               FROM production p
              WHERE p.tenant_id = ? AND p.date = ? AND p.shift = ?
                AND EXISTS (SELECT 1 FROM machine_plans mp WHERE mp.tenant_id = p.tenant_id
                             AND mp.work_order_id = p.work_order_id AND mp.date = p.date AND mp.work_center_id = ?)
              ORDER BY p.id"
        );
        $st->execute([$this->ctx->tenantId, $date, $shift, $workCenterId]);
        return $st->fetchAll();
    }

    /** Ortak mi: SHARED_FROM ve sonrasi, grupta kapasite hedefi dolu >= 2 farkli is emri. */
    private function isShared(int $workCenterId, string $date, string $shift): bool
    {
        if ($date < self::SHARED_FROM) return false;
        $wos = [];
        foreach ($this->groupRows($workCenterId, $date, $shift) as $r) {
            if ($r['cap'] !== null && (float) $r['cap'] > 0) $wos[(int) $r['work_order_id']] = true;
        }
        return count($wos) >= 2;
    }

    private function sharedPass(int $workCenterId, string $date, string $shift): void
    {
        $rows = array_values(array_filter($this->groupRows($workCenterId, $date, $shift),
            static fn($r) => $r['cap'] !== null && (float) $r['cap'] > 0));
        if (!$rows) return;
        $e = 0.0;
        foreach ($rows as $r) $e += (float) $r['actual_quantity'] / (float) $r['cap'];
        foreach ($rows as $r) {
            $hedef = $e > 0 ? (float) $r['actual_quantity'] / $e : (float) $r['cap'] / count($rows);
            // Tam adete yuvarlanir (ekranlarda kusurat gorunmesin); uretim varsa hedef en az 1.
            $hedef = round($hedef);
            if ($hedef < 1 && (float) $r['actual_quantity'] > 0) $hedef = 1.0;
            $this->setTarget($r, $hedef);
        }
    }

    private function setTarget(array $r, float $hedef): void
    {
        if ($r['target_quantity'] !== null && abs((float) $r['target_quantity'] - $hedef) <= 0.0005) return;
        static $upd = null;
        $upd ??= $this->pdo()->prepare('UPDATE production SET target_quantity = ?, updated_at = updated_at WHERE id = ?');
        $upd->execute([$hedef, (int) $r['id']]);
    }

    /**
     * Upsert: (work_order_id, date, shift, operator_id) TEKILDIR (migration 042). Ayni
     * besli icin ikinci create ile MUKERRER satir acilmaz — mevcut kayit guncellenir.
     * Boylece iki kisi ayni vardiyayi ayni anda kaydederse 1062 (duplicate) yerine
     * mevcut guncellenir. machine_plans ile ayni desen (migration 033).
     *
     * operator_id NULL ise UNIQUE kisiti carpismaz (MySQL); o durumda upsert YAPILMAZ,
     * her zaman yeni satir olusur — operatorsuz kayitlar serbest.
     *
     * Var olan bir kaydin bilinerek duzenlenmesi (id ile) update() uzerinden gider ve
     * eszamanlilik (409 STALE) orada korunur; bu yol yalnizca create akisindaki dogal
     * anahtar carpismasini emer.
     */
    public function create(array $data): int
    {
        $existing = $this->findByNaturalKey(
            $data['work_order_id'] ?? null,
            (string) ($data['date'] ?? ''),
            (string) ($data['shift'] ?? ''),
            $data['operator_id'] ?? null
        );
        if ($existing !== null) {
            $this->update((int) $existing['id'], $data, null); // null: eszamanlilik atlanir (upsert)
            return (int) $existing['id'];
        }
        return parent::create($data);
    }

    /** (is emri, tarih, vardiya, operator) icin mevcut kayit (tenant kapsamli), yoksa null. */
    private function findByNaturalKey(
        int|string|null $workOrderId,
        string $date,
        string $shift,
        int|string|null $operatorId
    ): ?array {
        // operator_id NULL/bos → tekil kisit disinda; upsert yok, her zaman yeni satir.
        if ($workOrderId === null || $workOrderId === '' || $date === '' || $shift === ''
            || $operatorId === null || $operatorId === '') {
            return null;
        }
        $stmt = $this->pdo()->prepare(
            'SELECT * FROM production
              WHERE tenant_id = :t AND work_order_id = :w AND `date` = :d
                AND shift = :s AND operator_id = :o
              LIMIT 1'
        );
        $stmt->execute([
            't' => $this->ctx->tenantId,
            'w' => (int) $workOrderId,
            'd' => $date,
            's' => $shift,
            'o' => (int) $operatorId,
        ]);
        return $stmt->fetch() ?: null;
    }
}
