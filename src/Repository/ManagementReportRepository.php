<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/**
 * Yonetim Raporu e-posta ozetinin okuma sorgulari (docs/yonetim-raporu-brief.md).
 * Salt okuma; birden cok tabloyu birlestirir. Stok hesabi burada YOK (FE'de, core/stokModel.js).
 */
final class ManagementReportRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'machine_plans';
    }

    protected function columns(): array
    {
        return [];
    }

    /**
     * O gunun plani (is emri bagli satirlar): makine, operasyon, urun, gunluk hedef, vardiya
     * girisleri ve is emrinin o gunun sonuna kadarki toplam uretimi.
     */
    public function dayPlan(string $date): array
    {
        $cap = $this->hasPlanCapacity() ? 'COALESCE(mp.capacity_target, mp.target_quantity)' : 'mp.target_quantity';
        $sql = "SELECT mp.id AS plan_id, mp.target_quantity AS day_target, $cap AS day_cap, mp.work_center_id AS wc_id,
                       wo.id AS wo_id, wo.wo_no, wo.split_label, wo.target_quantity AS wo_target, o.order_no,
                       wc.name AS center, op.name AS operation, pc.code AS product,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift = 'Sabah') AS sabah,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift = 'Öğleden Sonra') AS ogle,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift NOT IN ('Sabah', 'Öğleden Sonra')) AS diger,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date <= mp.date) AS wo_done,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date < mp.date) AS wo_done_before
                  FROM `{$this->table()}` mp
                  JOIN work_orders wo ON wo.id = mp.work_order_id AND wo.tenant_id = mp.tenant_id
                  LEFT JOIN orders o ON o.id = wo.order_id
                  LEFT JOIN work_centers wc ON wc.id = mp.work_center_id
                  LEFT JOIN operations op ON op.id = wo.operation_id
                  LEFT JOIN product_codes pc ON pc.id = mp.product_code_id
                 WHERE mp.tenant_id = :t AND mp.date = :d
                 ORDER BY wc.name, wo.wo_no";
        $stmt = $this->pdo()->prepare($sql);
        $stmt->execute(['t' => $this->ctx->tenantId, 'd' => $date]);
        return $stmt->fetchAll();
    }

    /** machine_plans.capacity_target (060) var mi. */
    private function hasPlanCapacity(): bool
    {
        static $var = null;
        if ($var === null) {
            $st = $this->pdo()->query("SHOW COLUMNS FROM machine_plans LIKE 'capacity_target'");
            $var = $st !== false && $st->fetch() !== false;
        }
        return $var;
    }

    /**
     * O gun uretim girilen AMA o gunun planinda olmayan is emirleri (18 Aralik): dayPlan ile ayni
     * sutunlar, gunluk hedef yok. Makine = is emrinin makinesi.
     */
    public function dayUnplannedProduced(string $date): array
    {
        $sql = "SELECT wo.id AS wo_id, wo.wo_no, wo.split_label, wo.target_quantity AS wo_target, o.order_no,
                       wc.name AS center, op.name AS operation, pc.code AS product,
                       SUM(CASE WHEN p.shift = 'Sabah' THEN p.actual_quantity ELSE 0 END) AS sabah,
                       SUM(CASE WHEN p.shift = 'Öğleden Sonra' THEN p.actual_quantity ELSE 0 END) AS ogle,
                       SUM(CASE WHEN p.shift NOT IN ('Sabah', 'Öğleden Sonra') THEN p.actual_quantity ELSE 0 END) AS diger,
                       (SELECT COALESCE(SUM(q.actual_quantity), 0) FROM production q
                         WHERE q.tenant_id = wo.tenant_id AND q.work_order_id = wo.id AND q.date <= :d2) AS wo_done,
                       (SELECT COALESCE(SUM(q.actual_quantity), 0) FROM production q
                         WHERE q.tenant_id = wo.tenant_id AND q.work_order_id = wo.id AND q.date < :d3) AS wo_done_before
                  FROM production p
                  JOIN work_orders wo ON wo.id = p.work_order_id AND wo.tenant_id = p.tenant_id
                  LEFT JOIN orders o ON o.id = wo.order_id
                  LEFT JOIN work_centers wc ON wc.id = wo.work_center_id
                  LEFT JOIN operations op ON op.id = wo.operation_id
                  LEFT JOIN product_codes pc ON pc.id = COALESCE(wo.product_code_id, o.product_code_id)
                 WHERE p.tenant_id = :t AND p.date = :d
                   AND NOT EXISTS (SELECT 1 FROM machine_plans mp
                                    WHERE mp.tenant_id = p.tenant_id AND mp.work_order_id = wo.id AND mp.date = p.date)
                 GROUP BY wo.id, wo.wo_no, wo.split_label, wo.target_quantity, o.order_no, wc.name, op.name, pc.code
                 ORDER BY wc.name, wo.wo_no";
        $stmt = $this->pdo()->prepare($sql);
        $stmt->execute(['t' => $this->ctx->tenantId, 'd' => $date, 'd2' => $date, 'd3' => $date]);
        return $stmt->fetchAll();
    }

    /** O gunun uretim kayitlari: vardiya, operator, adet/fire, durus (saat + neden), not. */
    public function dayEntries(string $date): array
    {
        $stmt = $this->pdo()->prepare(
            "SELECT p.work_order_id AS wo_id, p.shift, p.actual_quantity, p.scrap_quantity,
                    op.full_name AS operator, p.downtime_start, p.downtime_end, dr.name AS reason, p.note
               FROM production p
               LEFT JOIN operators op ON op.id = p.operator_id
               LEFT JOIN downtime_reasons dr ON dr.id = p.downtime_reason_id
              WHERE p.tenant_id = :t AND p.date = :d
              ORDER BY FIELD(p.shift, 'Sabah', 'Öğleden Sonra', 'Mesai'), p.id"
        );
        $stmt->execute(['t' => $this->ctx->tenantId, 'd' => $date]);
        return $stmt->fetchAll();
    }

    /** Sevk edilmemis satis siparisleri (urun kodu ile). */
    public function openSalesOrders(): array
    {
        $stmt = $this->pdo()->prepare(
            "SELECT o.id, o.order_no, o.sales_order_no, o.customer, o.target_quantity,
                    o.requested_delivery_date, pc.code AS product
               FROM orders o LEFT JOIN product_codes pc ON pc.id = o.product_code_id
              WHERE o.tenant_id = :t AND o.source = 'satis' AND o.shipped_at IS NULL AND o.status <> 'Tamamlandı'"
        );
        $stmt->execute(['t' => $this->ctx->tenantId]);
        return $stmt->fetchAll();
    }

    /** Siparislerin is emirleri + o gunun sonuna kadarki uretimleri. */
    public function workOrdersWithProduced(array $orderIds, string $date): array
    {
        if ($orderIds === []) {
            return [];
        }
        $ph = implode(',', array_fill(0, count($orderIds), '?'));
        $stmt = $this->pdo()->prepare(
            "SELECT wo.id, wo.order_id, wo.sequence, wo.target_quantity, op.name AS operation,
                    (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                      WHERE p.tenant_id = wo.tenant_id AND p.work_order_id = wo.id AND p.date <= ?) AS done,
                    (SELECT MAX(p.date) FROM production p
                      WHERE p.tenant_id = wo.tenant_id AND p.work_order_id = wo.id AND p.date <= ?) AS last_date
               FROM work_orders wo LEFT JOIN operations op ON op.id = wo.operation_id
              WHERE wo.tenant_id = ? AND wo.order_id IN ($ph)
              ORDER BY wo.order_id, wo.sequence"
        );
        $stmt->execute([$date, $date, $this->ctx->tenantId, ...$orderIds]);
        return $stmt->fetchAll();
    }
}
