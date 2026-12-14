-- 051_product_tree_precision.sql — urun agaci: hassasiyet + tuketildigi operasyon.
--
-- 9 Aralik referansi (docs/referans-2026-12-14-brief.md).
--
-- 1) unit_quantity ve material_weight DECIMAL(12,3) -> DOUBLE.
--    Referansta birim miktar = ham parca adedi; 1 boydan birden cok urun cikinca kesirli olur
--    (or. 0.03465909… = 1/28.85). 3 hane kirpinca (0.035) 20.000 adetlik sipariste kg'larca
--    sapma olur. 11-02 yedeginde 16 birim miktar, 7 hammadde agirligi kirpiliyordu.
--    DOUBLE = JS sayisiyla birebir (referans ayni degeri ayni sekilde hesaplar).
--    Genisletme kayipsizdir: mevcut DECIMAL(12,3) degerleri DOUBLE'a aynen sigar.
-- 2) consumed_operation VARCHAR(120) NULL — referans urunAgaclari.tuketildigiOperasyon.
--    Bu dugumun malzemesi hangi operasyonda tuketiliyor (bos = rotanin ilk adimi).
--    Serbest metin (FK degil): eslesme ceviri-duyarli ad karsilastirmasiyla yapilir
--    ("Kaynak" <-> "Welding"); "Kaynak" bir operasyon kaydi degil.
--
-- IDEMPOTENT: tip DOUBLE ise / sutun varsa hicbir sey yapmaz.

SET @t := (
  SELECT DATA_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_trees' AND COLUMN_NAME = 'unit_quantity'
);
SET @ddl := IF(@t <> 'double',
  'ALTER TABLE product_trees MODIFY COLUMN unit_quantity DOUBLE NULL',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @t := (
  SELECT DATA_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_trees' AND COLUMN_NAME = 'material_weight'
);
SET @ddl := IF(@t <> 'double',
  'ALTER TABLE product_trees MODIFY COLUMN material_weight DOUBLE NULL',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_trees' AND COLUMN_NAME = 'consumed_operation'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE product_trees ADD COLUMN consumed_operation VARCHAR(120) NULL AFTER supplier_cut_length',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

INSERT IGNORE INTO schema_migrations (version) VALUES ('051_product_tree_precision');
