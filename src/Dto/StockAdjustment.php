<?php
declare(strict_types=1);

namespace App\Dto;

/**
 * API sozlesmesi — stok sayim duzeltmesi (053; referans stokDuzeltmeleri).
 *   kod        -> productCodeId (product_codes.id)
 *   tarih      -> date
 *   miktar     -> quantity   (sayilan - sistem net; stok biriminde, +/-)
 *   birim      -> unit       ('kg' | 'adet')
 *   sistemNet  -> systemNet  (sayim anindaki sistem stogu; bilgi)
 *   sayilan    -> counted    (bilgi)
 *   not        -> note
 */
final class StockAdjustment
{
    public const UNITS = ['kg', 'adet'];

    public static function fromRow(array $row): array
    {
        return [
            'id'            => (int) $row['id'],
            'productCodeId' => (int) $row['product_code_id'],
            'date'          => (string) $row['date'],
            'quantity'      => (float) $row['quantity'],
            'unit'          => (string) $row['unit'],
            'systemNet'     => $row['system_net'] !== null ? (float) $row['system_net'] : null,
            'counted'       => $row['counted'] !== null ? (float) $row['counted'] : null,
            'note'          => $row['note'] !== null ? (string) $row['note'] : null,
            'updatedAt'     => (string) $row['updated_at'],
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
        if (array_key_exists('productCodeId', $input)) {
            $out['product_code_id'] = (int) $input['productCodeId'];
        }
        if (array_key_exists('date', $input)) {
            $out['date'] = trim((string) $input['date']);
        }
        if (array_key_exists('quantity', $input)) {
            $out['quantity'] = (float) $input['quantity'];
        }
        if (array_key_exists('unit', $input)) {
            $out['unit'] = trim((string) $input['unit']);
        }
        foreach (['systemNet' => 'system_net', 'counted' => 'counted'] as $key => $col) {
            if (array_key_exists($key, $input)) {
                $v = $input[$key];
                $out[$col] = ($v === null || (is_string($v) && trim($v) === '')) ? null : (float) $v;
            }
        }
        if (array_key_exists('note', $input)) {
            $val = trim((string) $input['note']);
            $out['note'] = $val === '' ? null : $val;
        }
        return $out;
    }
}
