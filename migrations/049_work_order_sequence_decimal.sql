-- 049_work_order_sequence_decimal.sql — is emri sirasi ondalikli
--
-- 013'te work_orders.sequence INT NULL idi. Referans veride 19 is emrinin sirasi alt
-- operasyon olarak 1.1 / 1.2 geliyor (rotadaki alt operasyonla ayni: bkz 031). INT'te
-- 1.1 -> 1'e kirpiliyor, ayni sira birden cok adima cakisiyor ve projeksiyon asamalari
-- yanlis birlesiyordu. routes.sequence ile ayni tip: DECIMAL(5,1).
--
-- Mevcut tam sayi degerler (1, 2, ...) 1.0, 2.0 olur; API float dondugu icin ekranda
-- "1", "2" gorunur. NULL'luk 013 ile ayni kalir (sirasiz is emri olabilir).

ALTER TABLE work_orders
  MODIFY sequence DECIMAL(5,1) NULL;

INSERT IGNORE INTO schema_migrations (version) VALUES ('049_work_order_sequence_decimal');
