<?php
declare(strict_types=1);

namespace App\Dto;

/**
 * API sozlesmesi — Uretim Projeksiyonu dagilim karari.
 *   order_id     -> orderId
 *   sequence     -> sequence (ondalik; routes 1.0 gibi)
 *   distribution -> distribution  { "<isMerkeziId>": yuzde, ... } (DB'de JSON string)
 */
final class ProjectionDecision
{
    public static function fromRow(array $row): array
    {
        $dist = [];
        if (isset($row['distribution']) && $row['distribution'] !== null && $row['distribution'] !== '') {
            $decoded = json_decode((string) $row['distribution'], true);
            if (is_array($decoded)) {
                $dist = $decoded;
            }
        }
        return [
            'id'           => (int) $row['id'],
            'orderId'      => (int) $row['order_id'],
            'sequence'     => (float) $row['sequence'],
            'distribution' => (object) $dist,   // obje olarak doner (bos ise {})
            'updatedAt'    => (string) $row['updated_at'],
        ];
    }

    /** @param array<array> $rows */
    public static function fromRows(array $rows): array
    {
        return array_map([self::class, 'fromRow'], $rows);
    }

    public static function toColumns(array $input): array
    {
        $out = [];
        if (array_key_exists('orderId', $input)) {
            $out['order_id'] = (int) $input['orderId'];
        }
        if (array_key_exists('sequence', $input)) {
            $out['sequence'] = (float) $input['sequence'];
        }
        if (array_key_exists('distribution', $input)) {
            $out['distribution'] = json_encode($input['distribution'] ?? new \stdClass(), JSON_UNESCAPED_UNICODE);
        }
        return $out;
    }
}
