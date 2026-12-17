<?php
declare(strict_types=1);

namespace App\Dto;

/**
 * API sozlesmesi — Yonetim Raporu alicisi (055; docs/yonetim-raporu-brief.md).
 * Hangi kanaldan (viaEmail / viaWhatsapp) ve hangi bolumleri (repProduction / repOrders /
 * repStock) alacagini tasir.
 */
final class ReportRecipient
{
    private const BOOLS = [
        'viaEmail' => 'via_email', 'viaWhatsapp' => 'via_whatsapp',
        'repProduction' => 'rep_production', 'repOrders' => 'rep_orders', 'repStock' => 'rep_stock',
        'isActive' => 'is_active',
    ];
    private const STRS = ['name' => 'name', 'email' => 'email', 'phone' => 'phone', 'note' => 'note'];

    public static function fromRow(array $row): array
    {
        $out = ['id' => (int) $row['id']];
        foreach (self::STRS as $k => $c) {
            $out[$k] = $row[$c] !== null ? (string) $row[$c] : null;
        }
        foreach (self::BOOLS as $k => $c) {
            $out[$k] = (bool) $row[$c];
        }
        $out['updatedAt'] = (string) $row['updated_at'];
        return $out;
    }

    /** @param array<array> $rows */
    public static function fromRows(array $rows): array
    {
        return array_map([self::class, 'fromRow'], $rows);
    }

    public static function toColumns(array $input): array
    {
        $out = [];
        foreach (self::STRS as $k => $c) {
            if (array_key_exists($k, $input)) {
                $v = trim((string) ($input[$k] ?? ''));
                $out[$c] = $v === '' ? null : $v;
            }
        }
        if (array_key_exists('phone', $input) && $out['phone'] !== null) {
            // Yalniz rakamlar (wa.me bicimi): +90 532 … -> 90532…
            $out['phone'] = preg_replace('/\D+/', '', $out['phone']) ?: null;
        }
        foreach (self::BOOLS as $k => $c) {
            if (array_key_exists($k, $input)) {
                $out[$c] = filter_var($input[$k], FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
            }
        }
        return $out;
    }
}
