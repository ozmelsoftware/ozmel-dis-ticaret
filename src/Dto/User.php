<?php
declare(strict_types=1);

namespace App\Dto;

/**
 * API sozlesmesi. password_hash BILEREK hicbir yanitta donmez.
 *
 * Kimlik kaynagi v1 ile paylasilan `users` tablosudur (cutover'a kadar).
 * role: 'editor' (yazma) | 'viewer' (salt okuma) — v1 semasiyla ayni ENUM (17 Aralik).
 * Yetki kullanici basinadir; modul bazli matris yok. Tum yazma uclari Context::isEditor()
 * ile korunur, FE duzenleme dugmelerini SESSION_ROLE'e gore gizler.
 *
 *   username     -> username
 *   display_name -> displayName
 *   is_active    -> isActive (0/1)
 */
final class User
{
    public const ROLES = ['editor', 'viewer'];
    /** Arayuzden atanabilen yonetim seviyeleri; 2 (sistem admini) yalniz veritabanindan. */
    public const ASSIGNABLE_ADMIN = [0, 1];

    public static function fromRow(array $row): array
    {
        return [
            'id'          => (int) $row['id'],
            'username'    => (string) $row['username'],
            'displayName' => (string) $row['display_name'],
            'role'        => (string) $row['role'],
            'adminLevel'  => (int) ($row['admin_level'] ?? 0),   // 0 yok · 1 yonetici · 2 sistem admini (056)
            'isActive'    => (int) $row['is_active'],
            'createdAt'   => isset($row['created_at']) ? (string) $row['created_at'] : null,
            'updatedAt'   => isset($row['updated_at']) && $row['updated_at'] !== null ? (string) $row['updated_at'] : null,
        ];
    }

    /** @param array<array> $rows */
    public static function fromRows(array $rows): array
    {
        return array_map([self::class, 'fromRow'], $rows);
    }

    /**
     * Profil guncelleme sutunlari. username 17 Aralik'tan beri degistirilebilir (benzersizlik
     * controller'da); parola BURADA YOK — ayrica hash'lenir, sutun degil.
     */
    public static function toColumns(array $input): array
    {
        $out = [];
        if (array_key_exists('displayName', $input)) {
            $out['display_name'] = trim((string) $input['displayName']);
        }
        if (array_key_exists('username', $input)) {
            $out['username'] = trim((string) $input['username']);   // 17 Aralik: guncellenebilir
        }
        if (array_key_exists('isActive', $input)) {
            $out['is_active'] = (int) (bool) $input['isActive'];
        }
        if (array_key_exists('role', $input)) {
            $out['role'] = (string) $input['role'];
        }
        if (array_key_exists('adminLevel', $input)) {
            $out['admin_level'] = (int) $input['adminLevel'];
        }
        return $out;
    }
}
