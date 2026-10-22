<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

final class ProjectionDecisionRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'projection_decisions';
    }

    protected function columns(): array
    {
        return ['order_id', 'sequence', 'distribution'];
    }

    /** Dogal anahtar (tenant_id, order_id, sequence) ile satir — ekle-ya-da-guncelle icin. */
    public function findByOrderSeq(int $orderId, float $sequence): ?array
    {
        $stmt = $this->pdo()->prepare(
            "SELECT * FROM `{$this->table()}`
              WHERE tenant_id = :t AND order_id = :o AND sequence = :s"
        );
        $stmt->execute(['t' => $this->ctx->tenantId, 'o' => $orderId, 's' => $sequence]);
        return $stmt->fetch() ?: null;
    }
}
