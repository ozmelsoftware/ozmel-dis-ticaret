<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/** Yonetim Raporu alicilari (055). */
final class ReportRecipientRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'report_recipients';
    }

    protected function columns(): array
    {
        return ['name', 'email', 'phone', 'via_email', 'via_whatsapp',
            'rep_production', 'rep_orders', 'rep_stock', 'is_active', 'note'];
    }

    /** Etkin, e-posta kanali secili ve adresi olan alicilar. */
    public function activeEmailRecipients(): array
    {
        $stmt = $this->pdo()->prepare(
            "SELECT * FROM `{$this->table()}`
              WHERE tenant_id = :t AND is_active = 1 AND via_email = 1 AND email IS NOT NULL AND email <> ''
              ORDER BY name"
        );
        $stmt->execute(['t' => $this->ctx->tenantId]);
        return $stmt->fetchAll();
    }
}
