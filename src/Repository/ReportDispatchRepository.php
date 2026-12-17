<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/** Yonetim Raporu e-posta gonderim gunlugu (055). Yalniz ekleme + listeleme. */
final class ReportDispatchRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'report_dispatches';
    }

    protected function columns(): array
    {
        return ['report_date', 'trigger_type', 'channel', 'recipient_id', 'address', 'status', 'error'];
    }

    /** Son gonderimler (yeniden eskiye). */
    public function latest(int $limit = 50): array
    {
        $limit = max(1, min(500, $limit));
        $stmt = $this->pdo()->prepare(
            "SELECT * FROM `{$this->table()}` WHERE tenant_id = :t ORDER BY id DESC LIMIT $limit"
        );
        $stmt->execute(['t' => $this->ctx->tenantId]);
        return $stmt->fetchAll();
    }
}
