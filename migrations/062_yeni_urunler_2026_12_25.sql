-- 062_yeni_urunler_2026_12_25.sql — Excel'deki 8 yeni ürün (Oytun, 25 Aralık 2026; 2. sürüm: delik delme)
--
-- 221132, 221133 (Terminal Lug GA VPCL1.1 (17)/(21)) · 220166 (Tap Connector GA VPATC3.1) ·
-- 221230 (Service Connector GA VPSC2.1) · 221206–221209 (Tap Connector GA VPATC3.1–3.4)
-- Rota: Presle Delik Delme (40 T Eksantrik Pres -5 / -6) → Yağlama → (Kapak Takma: 221132,
-- 221133) → Poşetleme → Paketleme; aynı adımdaki iki makine de aktif.
-- Alt parçalar (221169, 220198, 221231, 221213–221216) dışarıdan hazır gelir (Excel: SA) →
-- kod tanımı tip Hammadde, birim adet; ağaçta yaprak + uzunluk yok → stokta "Satınalınan
-- Malzeme", satın alma isteği açılabilir. Gres Yağı (220000) ve Plastik Kapak (CEC2) zaten var.
-- Tüketildiği operasyon: alt parça → Presle Delik Delme, gres → Yağlama, kapak → Kapak Takma.
-- Kapasiteler elle girilecek.
-- IDEMPOTENT ve 1. sürümün üzerine de çalışır: 1. sürüm (delik delmesiz) yüklendiyse bu 8 ürünün
-- rotası Excel'deki yeni hâliyle değiştirilir, alt parçanın tüketildiği operasyonu güncellenir.
SET NAMES utf8mb4;
START TRANSACTION;

INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221132', 'Terminal Lug GA VPCL1.1(17)', 'Ürün', 'pcs', 'Aktif', '221132', 'REV E', '2007-11-16');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221133', 'Terminal Lug GA VPCL1.1(21)', 'Ürün', 'pcs', 'Aktif', '221133', 'REV F', '2007-11-19');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '220166', 'Tap Connector GA VPATC3.1', 'Ürün', 'pcs', 'Aktif', '220166', 'REV E', '2007-11-22');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221230', 'Service Connector GA VPSC2.1', 'Ürün', 'pcs', 'Aktif', '221230', 'REV E', '2007-11-16');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221209', 'Tap Connector GA VPATC3.4', 'Ürün', 'pcs', 'Aktif', '221209', 'REV C', '2007-11-15');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221208', 'Tap Connector GA VPATC3.3', 'Ürün', 'pcs', 'Aktif', '221208', 'REV C', '2007-11-15');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221207', 'Tap Connector GA VPATC3.2', 'Ürün', 'pcs', 'Aktif', '221207', 'REV C', '2007-11-15');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221206', 'Tap Connector GA VPATC3.1', 'Ürün', 'pcs', 'Aktif', '221206', 'REV C', '2007-11-15');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221169', 'Terminal Lug GA VPCL1.1', 'Hammadde', 'adet', 'Aktif', '221169', 'REV K', '2017-05-26');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '220198', 'Drilled Stamping VPATC3.1', 'Hammadde', 'adet', 'Aktif', '220198', 'REV G', '2007-11-14');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221231', 'Stamping VPCSC2.1', 'Hammadde', 'adet', 'Aktif', '221231', 'REV E', '2007-11-15');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221216', 'Stamping VPCTC3.4', 'Hammadde', 'adet', 'Aktif', '221216', 'REV E', '2007-11-14');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221215', 'Stamping VPCTC3.3', 'Hammadde', 'adet', 'Aktif', '221215', 'REV E', '2007-11-14');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221214', 'Stamping VPCTC3.2', 'Hammadde', 'adet', 'Aktif', '221214', 'REV E', '2007-11-14');
INSERT IGNORE INTO product_codes (tenant_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES (1, '221213', 'Stamping VPCTC3.1', 'Hammadde', 'adet', 'Aktif', '221213', 'REV K', '2022-02-10');

-- 221132 Terminal Lug GA VPCL1.1(17)
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Terminal Lug GA VPCL1.1(17)', 'REV E', '2007-11-16', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221132'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Terminal Lug GA VPCL1.1', 'REV K', '2017-05-26', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221132'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221169'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221132'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221169'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Plastik Kapak 8,81 mm', NULL, NULL, 1, 'Kapak Takma'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221132'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = 'CEC2'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221132'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221133 Terminal Lug GA VPCL1.1(21)
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Terminal Lug GA VPCL1.1(21)', 'REV F', '2007-11-19', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221133'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Terminal Lug GA VPCL1.1', 'REV K', '2017-05-26', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221133'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221169'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221133'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221169'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Plastik Kapak 8,81 mm', NULL, NULL, 1, 'Kapak Takma'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221133'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = 'CEC2'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221133'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 220166 Tap Connector GA VPATC3.1
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Tap Connector GA VPATC3.1', 'REV E', '2007-11-22', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '220166'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Drilled Stamping VPATC3.1', 'REV G', '2007-11-14', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '220166'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220198'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '220166'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '220198'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '220166'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221230 Service Connector GA VPSC2.1
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Service Connector GA VPSC2.1', 'REV E', '2007-11-16', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221230'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Stamping VPCSC2.1', 'REV E', '2007-11-15', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221230'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221231'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221230'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221231'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221230'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221209 Tap Connector GA VPATC3.4
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Tap Connector GA VPATC3.4', 'REV C', '2007-11-15', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221209'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.4', 'REV E', '2007-11-14', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221209'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221216'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221209'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221216'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221209'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221208 Tap Connector GA VPATC3.3
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Tap Connector GA VPATC3.3', 'REV C', '2007-11-15', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221208'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.3', 'REV E', '2007-11-14', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221208'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221215'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221208'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221215'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221208'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221207 Tap Connector GA VPATC3.2
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Tap Connector GA VPATC3.2', 'REV C', '2007-11-15', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221207'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.2', 'REV E', '2007-11-14', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221207'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221214'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221207'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221214'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221207'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- 221206 Tap Connector GA VPATC3.1
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity)
SELECT 1, NULL, pc.id, 'Tap Connector GA VPATC3.1', 'REV C', '2007-11-15', 1 FROM product_codes pc
 WHERE pc.tenant_id = 1 AND pc.code = '221206'
   AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.1', 'REV K', '2022-02-10', 1, 'Presle Delik Delme'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221206'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221213'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
UPDATE product_trees t JOIN product_trees kok ON kok.id = t.parent_id
  JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221206'
  JOIN product_codes mc ON mc.id = t.product_code_id AND mc.code = '221213'
   SET t.consumed_operation = 'Presle Delik Delme'
 WHERE NOT (t.consumed_operation <=> 'Presle Delik Delme');   -- 1. sürümde Yağlama idi
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221206'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- Rotalar: Excel'deki satırlar (ürün, operasyon, iş merkezi, sıra)
CREATE TEMPORARY TABLE tmp_062_rota AS
SELECT p.id AS product_code_id, o.id AS operation_id, w.id AS work_center_id, v.sira
  FROM (
  SELECT '221132' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221132' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221132' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221132' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221132' u, 'Kapak Takma' op, 'Kapak Takma İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221132' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 4.0 sira
  UNION ALL
  SELECT '221132' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 4.0 sira
  UNION ALL
  SELECT '221132' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 5.0 sira
  UNION ALL
  SELECT '221133' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221133' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221133' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221133' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221133' u, 'Kapak Takma' op, 'Kapak Takma İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221133' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 4.0 sira
  UNION ALL
  SELECT '221133' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 4.0 sira
  UNION ALL
  SELECT '221133' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 5.0 sira
  UNION ALL
  SELECT '220166' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '220166' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '220166' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '220166' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '220166' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '220166' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '220166' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221230' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221230' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221230' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221230' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221230' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221230' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221230' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221209' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221209' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221209' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221209' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221209' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221209' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221209' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221208' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221208' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221208' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221208' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221208' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221208' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221208' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221207' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221207' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221207' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221207' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221207' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221207' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221207' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221206' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -5' wc, 1.0 sira
  UNION ALL
  SELECT '221206' u, 'Presle Delik Delme' op, '40 T Eksantrik Pres Makinesi -6' wc, 1.0 sira
  UNION ALL
  SELECT '221206' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221206' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221206' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221206' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221206' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  ) v
  JOIN product_codes p ON p.tenant_id = 1 AND p.code = v.u
  JOIN operations o    ON o.tenant_id = 1 AND o.name = v.op
  JOIN work_centers w  ON w.tenant_id = 1 AND w.name = v.wc;

-- 1. sürümden kalan, Excel'de artık olmayan satırlar (eski sıra numaraları) silinir — yalnız bu 8 ürün
DELETE r FROM routes r
  JOIN product_codes p ON p.id = r.product_code_id AND p.tenant_id = 1 AND p.code IN ('221132', '221133', '220166', '221230', '221209', '221208', '221207', '221206')
 WHERE NOT EXISTS (SELECT 1 FROM tmp_062_rota x WHERE x.product_code_id = r.product_code_id AND x.operation_id = r.operation_id
                    AND x.work_center_id = r.work_center_id AND x.sira = r.sequence);

INSERT INTO routes (tenant_id, product_code_id, operation_id, work_center_id, sequence, is_active)
SELECT 1, x.product_code_id, x.operation_id, x.work_center_id, x.sira, 1 FROM tmp_062_rota x
 WHERE NOT EXISTS (SELECT 1 FROM routes r WHERE r.product_code_id = x.product_code_id AND r.operation_id = x.operation_id
                    AND r.work_center_id = x.work_center_id AND r.sequence = x.sira);

DROP TEMPORARY TABLE tmp_062_rota;

COMMIT;

INSERT IGNORE INTO schema_migrations (version) VALUES ('062_yeni_urunler_2026_12_25');

-- Kontrol: 8 ürün, alt parça ve rota satırı sayısı (beklenen rota: 221132 / 221133 → 8, diğerleri → 7)
SELECT p.code AS urun, p.name AS ad,
       (SELECT COUNT(*) FROM product_trees k JOIN product_trees c ON c.parent_id = k.id WHERE k.product_code_id = p.id AND k.parent_id IS NULL) AS alt_parca,
       (SELECT COUNT(*) FROM routes r WHERE r.product_code_id = p.id) AS rota_satiri,
       (SELECT GROUP_CONCAT(DISTINCT o.name ORDER BY r.sequence SEPARATOR ' → ') FROM routes r JOIN operations o ON o.id = r.operation_id WHERE r.product_code_id = p.id) AS rota
  FROM product_codes p WHERE p.tenant_id = 1 AND p.code IN ('221132', '221133', '220166', '221230', '221209', '221208', '221207', '221206') ORDER BY p.code;
