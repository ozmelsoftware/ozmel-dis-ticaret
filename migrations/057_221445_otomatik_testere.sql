-- 057 — veri: 221445 + Otomatik Alttan Çıkma Testere 1 (17 Aralık 2026, v1 v103 ile aynı)
-- 1) 221445 Pin Terminal VPCPT 1.3 (10.5): kod tanımları, ürün ağacı (221CM020 birim miktar 0,0625), rota
--    (Kesim: Upcut Saw 2 aktif, Upcut Saw 3 alternatif)
-- 2) Yeni iş merkezi "Otomatik Alttan Çıkma Testere 1"; Upcut Saw 2 / 3'te yapılan her (bakır) kesim adımına
--    ALTERNATİF (pasif) rota olarak eklenir. Alüminyum (Upcut Saw 1) adımlarına eklenmez. Kapasite girilmez.
-- Tekrar çalıştırılabilir: ikinci çalıştırmada hiçbir şey eklemez/değiştirmez.
SET NAMES utf8mb4;
START TRANSACTION;

-- İş merkezleri
INSERT IGNORE INTO work_centers (tenant_id, name, is_active) VALUES
  (1, 'Otomatik Alttan Çıkma Testere 1', 1),
  (1, 'Pin Terminal Büküm Kalıbı 221445', 1);

-- Operasyonlar
INSERT IGNORE INTO operations (tenant_id, name) VALUES
  (1, 'CNC OPERASYON 1(Boylama + 1. İşlem)'),
  (1, 'CNC OPERASYON 2(Delik Delme + Finish)'),
  (1, 'Pin Terminal Büküm');

-- Kod tanımları
INSERT IGNORE INTO product_codes (tenant_id, legacy_id, code, name, type, unit, status, drawing_no, revision, revision_date) VALUES
  (1, 'yama-pc-221445', '221445', 'Pin Terminal VPCPT 1.3 (10.5)', 'Ürün', 'adet', 'Aktif', '221445', 'B', '2024-04-12');
INSERT IGNORE INTO product_codes (tenant_id, legacy_id, code, name, type, unit, status, category, parent_product_code, outer_diameter, material_length, material_weight) VALUES
  (1, 'yama-pc-221CM020', '221CM020', '18,5*2960mm CU-ETP Bakır Çubuk', 'Hammadde', 'kg', 'Aktif', 'Bakır Çubuk', '221445', 18.5, 2960, 7.153);

-- Ürün ağacı (kök + 221CM020); kök yoksa eklenir
INSERT INTO product_trees (tenant_id, legacy_id, parent_id, product_code_id, description, revision, revision_date, unit_quantity,
                           material_length, material_weight, part_length, cut_loss)
SELECT 1, 'yama-pt-221445', NULL, pc.id, 'Pin Terminal VPCPT 1.3 (10.5)', 'REV B', '2024-04-12', 1, 180, 0.41, 180, 5
FROM product_codes pc
WHERE pc.tenant_id = 1 AND pc.code = '221445'
  AND NOT EXISTS (SELECT 1 FROM product_trees t WHERE t.tenant_id = 1 AND t.parent_id IS NULL AND t.product_code_id = pc.id);

INSERT INTO product_trees (tenant_id, legacy_id, parent_id, product_code_id, description, revision, unit_quantity,
                           outer_diameter, material_length, material_weight, part_length, cut_loss, supplier_cut_length)
SELECT 1, 'yama-pt-221CM020', kok.id, mc.id, '18,5*2960mm CU-ETP Bakır Çubuk', '', 0.0625, 18.5, 2960, 7.153, 180, 5, 2960
FROM product_trees kok
JOIN product_codes p  ON p.id = kok.product_code_id AND p.code = '221445'
JOIN product_codes mc ON mc.tenant_id = 1 AND mc.code = '221CM020'
WHERE kok.tenant_id = 1 AND kok.parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM product_trees c WHERE c.parent_id = kok.id AND c.product_code_id = mc.id);

-- Önceden 0,0304 ile girildiyse düzelt
UPDATE product_trees c
JOIN product_trees kok ON kok.id = c.parent_id
JOIN product_codes p  ON p.id = kok.product_code_id AND p.code = '221445'
JOIN product_codes mc ON mc.id = c.product_code_id AND mc.code = '221CM020'
SET c.unit_quantity = 0.0625
WHERE ABS(c.unit_quantity - 0.030405405405405407) < 0.000001;

-- Önceden Upcut Saw 1 ile girildiyse → Upcut Saw 3 (alternatif)
UPDATE routes r
JOIN product_codes p ON p.id = r.product_code_id AND p.code = '221445'
JOIN work_centers w1 ON w1.id = r.work_center_id AND w1.name = 'Upcut Saw 1'
JOIN work_centers w3 ON w3.tenant_id = 1 AND w3.name = 'Upcut Saw 3'
SET r.work_center_id = w3.id, r.is_active = 0
WHERE NOT EXISTS (SELECT 1 FROM (SELECT * FROM routes) x WHERE x.product_code_id = r.product_code_id
                  AND x.operation_id = r.operation_id AND x.sequence = r.sequence AND x.work_center_id = w3.id);

-- 221445 rotası (ürünün hiç rotası yoksa eklenir)
INSERT IGNORE INTO routes (tenant_id, product_code_id, operation_id, work_center_id, sequence, is_active)
SELECT 1, p.id, o.id, w.id, v.sira, v.aktif
FROM (
  SELECT 'Kesim' op, 'Upcut Saw 2' wc, 1.0 sira, 1 aktif UNION ALL
  SELECT 'Kesim', 'Upcut Saw 3', 1.0, 0 UNION ALL
  SELECT 'CNC OPERASYON 1(Boylama + 1. İşlem)', 'CNC Machining Workplace', 2.1, 1 UNION ALL
  SELECT 'CNC OPERASYON 2(Delik Delme + Finish)', 'CNC Machining Workplace', 2.2, 1 UNION ALL
  SELECT 'Pin Terminal Büküm', 'Pin Terminal Büküm Kalıbı 221445', 3.0, 1 UNION ALL
  SELECT 'Paketleme', 'Paketleme İş Merkezi', 4.0, 1
) v
JOIN product_codes p ON p.tenant_id = 1 AND p.code = '221445'
JOIN operations o    ON o.tenant_id = 1 AND o.name = v.op
JOIN work_centers w  ON w.tenant_id = 1 AND w.name = v.wc
WHERE NOT EXISTS (SELECT 1 FROM (SELECT product_code_id FROM routes) x WHERE x.product_code_id = p.id);

-- Otomatik Alttan Çıkma Testere 1: Upcut Saw 2 / 3 kesim adımlarına alternatif (pasif)
INSERT IGNORE INTO routes (tenant_id, product_code_id, operation_id, work_center_id, sequence, is_active)
SELECT DISTINCT r.tenant_id, r.product_code_id, r.operation_id, oto.id, r.sequence, 0
FROM routes r
JOIN work_centers w   ON w.id = r.work_center_id AND w.name IN ('Upcut Saw 2', 'Upcut Saw 3')
JOIN work_centers oto ON oto.tenant_id = r.tenant_id AND oto.name = 'Otomatik Alttan Çıkma Testere 1'
WHERE r.tenant_id = 1;

COMMIT;

INSERT IGNORE INTO schema_migrations (version) VALUES ('057_221445_otomatik_testere');
