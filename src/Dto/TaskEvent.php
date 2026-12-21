<?php
declare(strict_types=1);

namespace App\Dto;

/** Gorev gecmisi kaydi (task_events) — API sekli. */
final class TaskEvent
{
    public static function fromRow(array $row): array
    {
        return [
            'id'        => (int) $row['id'],
            'kind'      => (string) $row['kind'],
            'field'     => $row['field'] !== null ? (string) $row['field'] : null,
            'oldValue'  => $row['old_value'] !== null ? (string) $row['old_value'] : null,
            'newValue'  => $row['new_value'] !== null ? (string) $row['new_value'] : null,
            'body'      => $row['body'] !== null ? (string) $row['body'] : null,
            'userName'  => isset($row['user_name']) && $row['user_name'] !== null ? (string) $row['user_name'] : null,
            'createdAt' => (string) $row['created_at'],
        ];
    }

    /** @param array<array> $rows */
    public static function fromRows(array $rows): array
    {
        return array_map([self::class, 'fromRow'], $rows);
    }
}
