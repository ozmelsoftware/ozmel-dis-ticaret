<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/** Stok sayim duzeltmeleri (053). Malzeme silinirse kayitlar CASCADE ile gider. */
final class StockAdjustmentRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'stock_adjustments';
    }

    protected function columns(): array
    {
        return ['product_code_id', 'date', 'quantity', 'unit', 'system_net', 'counted', 'note'];
    }
}
