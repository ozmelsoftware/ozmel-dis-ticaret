-- 056_user_admin_level.sql — kullanici yonetimi yetkisi (docs/kullanici-yetki-brief.md, 17 Aralik).
--
-- users.role (editor | viewer) v1 ile ortak ENUM; ona yeni deger EKLENMEZ (v1 'editor'
-- disindakileri salt okuma sayar). Kullanici yonetimi ayri sutunda:
--   admin_level 0 = yok, 1 = yonetici (kullanici acar, yazma / salt okuma verir),
--               2 = sistem admini (ayrica yonetici atar/kaldirir; ona yalniz kendisi dokunur).
-- v1 bu sutunu bilmez, etkilenmez.
--
-- Baslangic atamasi (Oytun, 17 Aralik): sistem admini emreozmel; yoneticiler meliherten,
-- oytunozmel. Kullanici adi yoksa hicbir satir degismez. Yonetici en az 'editor' olmalidir.
--
-- IDEMPOTENT: sutun varsa eklenmez; atama yalniz admin_level hic set edilmemisse (hepsi 0) yapilir.

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'admin_level'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE users ADD COLUMN admin_level TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER role',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @atandi := (SELECT COUNT(*) FROM users WHERE admin_level > 0);
UPDATE users SET admin_level = 2, role = 'editor'
 WHERE @atandi = 0 AND username = 'emreozmel';
UPDATE users SET admin_level = 1, role = 'editor'
 WHERE @atandi = 0 AND username IN ('meliherten', 'oytunozmel');

INSERT IGNORE INTO schema_migrations (version) VALUES ('056_user_admin_level');
