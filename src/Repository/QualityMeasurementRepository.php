<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/**
 * Kalite olcumleri — APPEND-ONLY (create + read). Guncelleme/silme yok; her giris
 * yeni satir. columns() hem API create'i hem ETL upsert'i icin whitelist.
 */
final class QualityMeasurementRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'quality_measurements';
    }

    protected function columns(): array
    {
        return ['order_id', 'control_plan_id', 'measured_at', 'shift', 'value', 'result', 'operator', 'note'];
    }

    /**
     * Bir siparisin tum olcumlerini siler. Yalnizca siparis silinirken (OrderRepository::delete,
     * ayni transaction icinde) cagrilir: fk_qm_order kaskadsiz oldugundan olcumu olan siparis
     * aksi halde hic silinemez (IN_USE). Ekranda tek tek olcum silme yine yok (append-only).
     */
    public function deleteByOrder(int $orderId): int
    {
        $stmt = $this->pdo()->prepare(
            "DELETE FROM `{$this->table()}` WHERE order_id = :o AND tenant_id = :t"
        );
        $stmt->execute(['o' => $orderId, 't' => $this->ctx->tenantId]);
        return $stmt->rowCount();
    }
}
