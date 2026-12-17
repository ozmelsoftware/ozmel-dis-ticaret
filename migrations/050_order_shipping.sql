-- 050_order_shipping.sql — siparişe sevk tarihi ve sevk notu.
--
-- 24 Kasım referansı (docs/referans-2026-11-24-brief.md): Satış Siparişleri "Güncel" ve
-- "Sevk Edilenler" sekmelerine ayrıldı. "Sevk Et" sevk tarihini ve isteğe bağlı notu (irsaliye
-- no vb.) yazar, durumu 'Tamamlandı' yapar; "Sevki Geri Al" ikisini de temizler.
-- Kaynak alanlar: orders.sevkTarihi (YYYY-MM-DD), orders.sevkNotu (serbest metin).
--
-- IDEMPOTENT (044 deseni): her sütun ayrı kontrol edilir; varsa hiçbir şey yapmaz.

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'shipped_at'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE orders ADD COLUMN shipped_at DATE NULL AFTER requested_delivery_date',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'orders'
    AND COLUMN_NAME = 'shipping_note'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE orders ADD COLUMN shipping_note VARCHAR(255) NULL AFTER shipped_at',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT IGNORE INTO schema_migrations (version) VALUES ('050_order_shipping');
