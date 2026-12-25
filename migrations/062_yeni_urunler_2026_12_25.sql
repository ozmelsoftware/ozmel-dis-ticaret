-- 062_yeni_urunler_2026_12_25.sql — Excel'deki 8 yeni ürün (Oytun, 25 Aralık 2026)
--
-- 221132, 221133 (Terminal Lug GA VPCL1.1 (17)/(21)) · 220166 (Tap Connector GA VPATC3.1) ·
-- 221230 (Service Connector GA VPSC2.1) · 221206–221209 (Tap Connector GA VPATC3.1–3.4)
-- Alt parçalar (221169, 220198, 221231, 221213–221216) dışarıdan hazır gelir (Excel: SA) →
-- kod tanımı tip Hammadde, birim adet; ağaçta yaprak + uzunluk yok → stokta "Satınalınan
-- Malzeme", satın alma isteği açılabilir. Gres Yağı (220000) ve Plastik Kapak (CEC2) zaten var.
-- Tüketildiği operasyon: alt parça → ilk operasyon (Yağlama), gres → Yağlama, kapak → Kapak Takma.
-- Rotalar Excel'deki gibi; aynı adımdaki iki makine de aktif (221121/221123'teki gibi).
-- Kapasiteler elle girilecek. IDEMPOTENT: var olan kod / ağaç / rota tekrar eklenmez.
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
SELECT 1, kok.id, mc.id, 'Terminal Lug GA VPCL1.1', 'REV K', '2017-05-26', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221132'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221169'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Terminal Lug GA VPCL1.1', 'REV K', '2017-05-26', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221133'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221169'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Drilled Stamping VPATC3.1', 'REV G', '2007-11-14', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '220166'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220198'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Stamping VPCSC2.1', 'REV E', '2007-11-15', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221230'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221231'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.4', 'REV E', '2007-11-14', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221209'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221216'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.3', 'REV E', '2007-11-14', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221208'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221215'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.2', 'REV E', '2007-11-14', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221207'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221214'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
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
SELECT 1, kok.id, mc.id, 'Stamping VPCTC3.1', 'REV K', '2022-02-10', 1, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221206'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221213'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);
INSERT INTO product_trees (tenant_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity, consumed_operation)
SELECT 1, kok.id, mc.id, 'Gres Yağı', NULL, NULL, 0.001, 'Yağlama'
  FROM product_trees kok JOIN product_codes p ON p.id = kok.product_code_id AND p.tenant_id = 1 AND p.code = '221206'
  JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '220000'
 WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM product_trees x WHERE x.parent_id = kok.id AND x.product_code_id = mc.id);

-- Rotalar (ürün, operasyon, iş merkezi, sıra) — ürünün hiç rotası yoksa eklenir
INSERT IGNORE INTO routes (tenant_id, product_code_id, operation_id, work_center_id, sequence, is_active)
SELECT 1, p.id, o.id, w.id, v.sira, 1
  FROM (
  SELECT '221132' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221132' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221132' u, 'Kapak Takma' op, 'Kapak Takma İş Merkezi' wc, 2.0 sira
  UNION ALL
  SELECT '221132' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221132' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221132' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '221133' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221133' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221133' u, 'Kapak Takma' op, 'Kapak Takma İş Merkezi' wc, 2.0 sira
  UNION ALL
  SELECT '221133' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 3.0 sira
  UNION ALL
  SELECT '221133' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 3.0 sira
  UNION ALL
  SELECT '221133' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 4.0 sira
  UNION ALL
  SELECT '220166' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '220166' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '220166' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '220166' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '220166' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221230' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221230' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221230' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221230' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221230' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221209' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221209' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221209' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221209' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221209' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221208' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221208' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221208' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221208' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221208' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221207' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221207' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221207' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221207' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221207' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  UNION ALL
  SELECT '221206' u, 'Yağlama' op, 'Yağlama Makinesi 1' wc, 1.0 sira
  UNION ALL
  SELECT '221206' u, 'Yağlama' op, 'Yağlama Makinesi 2' wc, 1.0 sira
  UNION ALL
  SELECT '221206' u, 'Poşetleme' op, 'Poşetleme Makinesi 1' wc, 2.0 sira
  UNION ALL
  SELECT '221206' u, 'Poşetleme' op, 'Poşetleme Makinesi 2' wc, 2.0 sira
  UNION ALL
  SELECT '221206' u, 'Paketleme' op, 'Paketleme İş Merkezi' wc, 3.0 sira
  ) v
  JOIN product_codes p ON p.tenant_id = 1 AND p.code = v.u
  JOIN operations o    ON o.tenant_id = 1 AND o.name = v.op
  JOIN work_centers w  ON w.tenant_id = 1 AND w.name = v.wc
 WHERE NOT EXISTS (SELECT 1 FROM (SELECT product_code_id, sequence, operation_id, work_center_id FROM routes) x
                    WHERE x.product_code_id = p.id AND x.sequence = v.sira AND x.operation_id = o.id AND x.work_center_id = w.id);

COMMIT;

INSERT IGNORE INTO schema_migrations (version) VALUES ('062_yeni_urunler_2026_12_25');

-- Kontrol: eklenen 8 ürün, ağaç düğümü ve rota sayısı
SELECT p.code AS urun, p.name AS ad,
       (SELECT COUNT(*) FROM product_trees k JOIN product_trees c ON c.parent_id = k.id WHERE k.product_code_id = p.id AND k.parent_id IS NULL) AS alt_parca,
       (SELECT COUNT(*) FROM routes r WHERE r.product_code_id = p.id) AS rota_satiri
  FROM product_codes p WHERE p.tenant_id = 1 AND p.code IN ('221132','221133','220166','221230','221206','221207','221208','221209') ORDER BY p.code;
