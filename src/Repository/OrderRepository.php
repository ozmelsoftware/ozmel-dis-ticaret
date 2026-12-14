<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;
use App\Core\Db;

final class OrderRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'orders';
    }

    protected function columns(): array
    {
        return [
            'order_no', 'source', 'status', 'customer', 'sales_order_no',
            'product_code_id', 'target_quantity', 'start_date', 'requested_delivery_date', 'note',
            'shipped_at', 'shipping_note',
        ];
    }

    /**
     * UNIQUE(tenant_id, order_no, product_code_id) hatasini yakalamak yerine once sorar.
     * order_no bir musteri siparis numarasidir; ayni no altinda FARKLI urunler olabilir,
     * ama ayni urun iki kez girilemez — bu yuzden kontrol no + urun bilesik.
     */
    public function orderNoExists(string $orderNo, int $productCodeId, ?int $exceptId = null): bool
    {
        $sql = "SELECT COUNT(*) FROM `{$this->table()}`
                 WHERE tenant_id = :t AND order_no = :o AND product_code_id = :p";
        $params = ['t' => $this->ctx->tenantId, 'o' => $orderNo, 'p' => $productCodeId];
        if ($exceptId !== null) {
            $sql .= ' AND id <> :id';
            $params['id'] = $exceptId;
        }
        $stmt = $this->pdo()->prepare($sql);
        $stmt->execute($params);
        return (int) $stmt->fetchColumn() > 0;
    }

    /**
     * Siparisi siler. Is emirleri (work_orders) ve onlarin uretim kayitlari
     * (production) FK ON DELETE CASCADE zinciriyle ayni islemde gider; makine
     * planlarinin work_order_id'si ise SET NULL olur (plan gecmisi korunur);
     * satinalma isteklerinin order_id'si SET NULL olur (genel stok talebi kalir);
     * projeksiyon kararlari CASCADE.
     *
     * Kalite olcumleri (quality_measurements.order_id) kaskadsiz FK ile bagli — once
     * onlar silinir, yoksa olcumu olan siparis IN_USE ile hic silinemezdi. Referans
     * (9 Aralik, deleteOrderCascade) siparisle birlikte olcumleri de siler.
     *
     * Hepsi tek transaction: yarim kalmaz.
     */
    public function delete(int $id): bool
    {
        return Db::transaction(function () use ($id): bool {
            if ($this->find($id) === null) {
                return false;
            }
            (new QualityMeasurementRepository($this->ctx))->deleteByOrder($id);
            return parent::delete($id);
        });
    }
}
