<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

final class MachinePlanRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'machine_plans';
    }

    protected function columns(): array
    {
        $cols = ['date', 'work_center_id', 'product_code_id', 'work_order_id', 'target_quantity', 'note'];
        if ($this->hasCapacityTarget()) $cols[] = 'capacity_target';
        return $cols;
    }

    /** Migration 060 uygulanmis mi — kod migration'dan once dagitilirsa da calissin. */
    public function hasCapacityTarget(): bool
    {
        static $var = null;
        if ($var === null) {
            $st = $this->pdo()->query("SHOW COLUMNS FROM machine_plans LIKE 'capacity_target'");
            $var = $st !== false && $st->fetch() !== false;
        }
        return $var;
    }

    /**
     * Plan gunluk hedefi tavani (21 Aralik, migration 060 ile ayni kural): is emrine bagli her plan
     * satiri icin hedef = MIN(ham hedef, is emrinde plan gununun BASINDA kalan); kalan 0 ise
     * MIN(ham hedef, o gun uretilen). Ham hedef capacity_target'ta (migration oncesi: target_quantity).
     * Plan kaydedilince ve o is emrine uretim girilince/duzenlenince/silinince cagrilir.
     * updated_at degismez (acik plan hucreleri 409 STALE almasin).
     */
    public function recalcTargets(int $workOrderId): void
    {
        $capCol = $this->hasCapacityTarget() ? 'capacity_target' : 'target_quantity';
        $pdo = $this->pdo();
        $wo = $pdo->prepare('SELECT target_quantity FROM work_orders WHERE id = ? AND tenant_id = ?');
        $wo->execute([$workOrderId, $this->ctx->tenantId]);
        $woTarget = (float) ($wo->fetchColumn() ?: 0);
        $plans = $pdo->prepare("SELECT id, `date`, target_quantity, $capCol AS cap FROM machine_plans
                                 WHERE tenant_id = ? AND work_order_id = ? AND $capCol IS NOT NULL");
        $plans->execute([$this->ctx->tenantId, $workOrderId]);
        $rows = $plans->fetchAll();
        if (!$rows) return;
        $gunluk = $pdo->prepare('SELECT `date`, SUM(actual_quantity) AS q FROM production
                                  WHERE tenant_id = ? AND work_order_id = ? GROUP BY `date`');
        $gunluk->execute([$this->ctx->tenantId, $workOrderId]);
        $uretim = [];
        foreach ($gunluk->fetchAll() as $g) $uretim[(string) $g['date']] = (float) $g['q'];
        $upd = $pdo->prepare('UPDATE machine_plans SET target_quantity = ?, updated_at = updated_at WHERE id = ?');
        foreach ($rows as $r) {
            $gun = (string) $r['date'];
            $onceki = 0.0;
            foreach ($uretim as $d => $q) if ($d < $gun) $onceki += $q;
            $cap = (float) $r['cap'];
            $hedef = min($cap, max($woTarget - $onceki, 0.0));
            if ($hedef <= 0) $hedef = min($cap, $uretim[$gun] ?? 0.0);
            if ($r['target_quantity'] === null || abs((float) $r['target_quantity'] - $hedef) > 0.0005) {
                $upd->execute([$hedef, (int) $r['id']]);
            }
        }
    }

    /**
     * Upsert: ayni hucrede (tarih, is merkezi) AYNI IS EMRI tekildir (migration 061; 033'teki
     * hucre basina tek plan kaldirildi — bir makineye ayni gun birden fazla is emri planlanabilir).
     * Ayni is emri ayni hucreye ikinci kez eklenirse mevcut kayit guncellenir. Is emri bagsiz (yalniz
     * urun) planlarda anahtar (tarih, is merkezi, urun).
     *
     * Var olan bir kaydin bilinerek duzenlenmesi (id ile) update() uzerinden gider ve
     * eszamanlilik (409 STALE) orada korunur; bu yol yalnizca create akisindaki dogal
     * anahtar carpismasini emer.
     */
    public function create(array $data): int
    {
        $existing = $this->findSameJob(
            (string) ($data['date'] ?? ''),
            $data['work_center_id'] ?? null,
            $data['work_order_id'] ?? null,
            $data['product_code_id'] ?? null
        );
        if ($existing !== null) {
            $this->update((int) $existing['id'], $data, null); // null: eszamanlilik atlanir (upsert)
            return (int) $existing['id'];
        }
        return parent::create($data);
    }

    /** Ayni hucrede ayni is (is emri; is emri yoksa urun) icin mevcut plan satiri, yoksa null. */
    private function findSameJob(string $date, int|string|null $workCenterId, int|string|null $workOrderId, int|string|null $productCodeId): ?array
    {
        if ($date === '' || $workCenterId === null || $workCenterId === '') {
            return null;
        }
        $woBos = $workOrderId === null || $workOrderId === '';
        $sql = 'SELECT * FROM machine_plans WHERE tenant_id = :t AND `date` = :d AND work_center_id = :w AND '
             . ($woBos ? 'work_order_id IS NULL AND product_code_id <=> :p' : 'work_order_id = :o') . ' LIMIT 1';
        $par = ['t' => $this->ctx->tenantId, 'd' => $date, 'w' => (int) $workCenterId];
        if ($woBos) $par['p'] = $productCodeId === null || $productCodeId === '' ? null : (int) $productCodeId;
        else $par['o'] = (int) $workOrderId;
        $stmt = $this->pdo()->prepare($sql);
        $stmt->execute($par);
        return $stmt->fetch() ?: null;
    }
}
