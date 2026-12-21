<?php
declare(strict_types=1);

namespace App\Repository;

use App\Core\BaseRepository;

/**
 * Gorev gecmisi (task_events, migration 061). Yalniz ekleme ve okuma; kayitlar degismez.
 *
 *   kind 'olusturdu' : gorev acildi (new_value = termin, varsa)
 *   kind 'degisti'   : bir alan degisti (field = API alan adi, old_value -> new_value)
 *   kind 'not'       : not eklendi (body)
 *
 * Kayitlari TaskController yazar (gorev olusturma / guncelleme / not). ETL (etlUpsert)
 * yazmaz — tasima kullanici degisikligi degildir.
 */
final class TaskEventRepository extends BaseRepository
{
    protected function table(): string
    {
        return 'task_events';
    }

    protected function columns(): array
    {
        return ['task_id', 'kind', 'field', 'old_value', 'new_value', 'body'];
    }

    public function add(int $taskId, string $kind, ?string $field = null, ?string $old = null,
                        ?string $new = null, ?string $body = null): void
    {
        $this->pdo()->prepare(
            'INSERT INTO task_events (tenant_id, task_id, kind, field, old_value, new_value, body, user_id)
             VALUES (:t, :task, :kind, :field, :old, :new, :body, :u)'
        )->execute([
            't' => $this->ctx->tenantId, 'task' => $taskId, 'kind' => $kind, 'field' => $field,
            'old' => self::kirp($old), 'new' => self::kirp($new), 'body' => $body,
            'u' => $this->ctx->userId ?: null,
        ]);
    }

    /** En yenisi ustte; yazanin gorunen adiyla (users paylasimli v1 tablosu). */
    public function forTask(int $taskId): array
    {
        $stmt = $this->pdo()->prepare(
            'SELECT e.*, u.display_name AS user_name
               FROM task_events e
               LEFT JOIN users u ON u.id = e.user_id
              WHERE e.task_id = :task AND e.tenant_id = :t
              ORDER BY e.created_at DESC, e.id DESC'
        );
        $stmt->execute(['task' => $taskId, 't' => $this->ctx->tenantId]);
        return $stmt->fetchAll();
    }

    /** Gorevi olusturan / son guncelleyen kisinin adi (tasks.created_by / updated_by). */
    public function taskPeople(int $taskId): array
    {
        $stmt = $this->pdo()->prepare(
            'SELECT t.created_at, t.updated_at, c.display_name AS created_name, m.display_name AS updated_name
               FROM tasks t
               LEFT JOIN users c ON c.id = t.created_by
               LEFT JOIN users m ON m.id = t.updated_by
              WHERE t.id = :task AND t.tenant_id = :t'
        );
        $stmt->execute(['task' => $taskId, 't' => $this->ctx->tenantId]);
        return $stmt->fetch() ?: [];
    }

    /** Gorev basina not sayisi (liste icin "n not"). */
    public function noteCounts(): array
    {
        $stmt = $this->pdo()->prepare(
            "SELECT task_id, COUNT(*) AS n FROM task_events WHERE tenant_id = :t AND kind = 'not' GROUP BY task_id"
        );
        $stmt->execute(['t' => $this->ctx->tenantId]);
        $out = [];
        foreach ($stmt->fetchAll() as $r) {
            $out[(int) $r['task_id']] = (int) $r['n'];
        }
        return $out;
    }

    private static function kirp(?string $v): ?string
    {
        return $v === null ? null : mb_substr($v, 0, 500);
    }
}
