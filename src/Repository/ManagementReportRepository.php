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
        $sql = "SELECT mp.id AS plan_id, mp.target_quantity AS day_target,
                       wo.id AS wo_id, wo.wo_no, wo.split_label, wo.target_quantity AS wo_target, o.order_no,
                       wc.name AS center, op.name AS operation, pc.code AS product,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift = 'Sabah') AS sabah,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift = 'Öğleden Sonra') AS ogle,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date = mp.date AND p.shift NOT IN ('Sabah', 'Öğleden Sonra')) AS diger,
                       (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
                         WHERE p.tenant_id = mp.tenant_id AND p.work_order_id = wo.id AND p.date <= mp.date) AS wo_done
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
                      WHERE p.tenant_id = wo.tenant_id AND p.work_order_id = wo.id AND p.date <= ?) AS done
               FROM work_orders wo LEFT JOIN operations op ON op.id = wo.operation_id
              WHERE wo.tenant_id = ? AND wo.order_id IN ($ph)
              ORDER BY wo.order_id, wo.sequence"
        );
        $stmt->execute([$date, $this->ctx->tenantId, ...$orderIds]);
        return $stmt->fetchAll();
    }
}
