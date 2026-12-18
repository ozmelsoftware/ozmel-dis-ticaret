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
     * Vardiya hedefi tavani (18 Aralik, migration 058 ile ayni kural): bir is emrinin kayitlari
     * kronolojik sirayla (tarih, Sabah → Ogleden Sonra → Mesai, id) gezilir;
     *   hedef = MIN(kapasite vardiya hedefi, is emrinde bu kayittan once kalan miktar),
     *   kalan 0 ise MIN(kapasite hedefi, uretilen).
     * Kapasite hedefi capacity_target'ta durur (yoksa — migration oncesi — target_quantity).
     * updated_at degistirilmez: baska ekranda acik kartlar 409 STALE almasin.
     */
    public function recalcTargets(int $workOrderId): void
    {
        $capCol = $this->hasCapacityTarget() ? 'capacity_target' : 'target_quantity';
        $wo = $this->pdo()->prepare('SELECT target_quantity FROM work_orders WHERE id = ? AND tenant_id = ?');
        $wo->execute([$workOrderId, $this->ctx->tenantId]);
        $woTarget = (float) ($wo->fetchColumn() ?: 0);
        $st = $this->pdo()->prepare(
            "SELECT id, target_quantity, $capCol AS cap, actual_quantity FROM production
              WHERE tenant_id = ? AND work_order_id = ?
              ORDER BY date, FIELD(shift, 'Sabah', 'Öğleden Sonra', 'Mesai'), id"
        );
        $st->execute([$this->ctx->tenantId, $workOrderId]);
        $upd = $this->pdo()->prepare('UPDATE production SET target_quantity = ?, updated_at = updated_at WHERE id = ?');
        $onceki = 0.0;
        foreach ($st->fetchAll() as $r) {
            $actual = (float) $r['actual_quantity'];
            if ($r['cap'] !== null) {
                $cap = (float) $r['cap'];
                $hedef = min($cap, max($woTarget - $onceki, 0.0));
                if ($hedef <= 0) $hedef = min($cap, $actual);
                if ($r['target_quantity'] === null || abs((float) $r['target_quantity'] - $hedef) > 0.0005) {
                    $upd->execute([$hedef, (int) $r['id']]);
                }
            }
            $onceki += $actual;
        }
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
