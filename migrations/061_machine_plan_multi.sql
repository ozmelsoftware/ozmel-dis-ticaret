-- 061_machine_plan_multi.sql — aynı gün aynı makineye birden fazla iş emri planlanabilir (Oytun, 23 Aralık).
--
-- İhtiyaç: 50818'de 221139 / 221157 / 221163 (500'er) kesimden paketlemeye aynı makinelerde
-- birlikte işleniyor. 033'teki (tarih, iş merkezi) tekilliği her hücreye tek iş emri
-- koyduruyordu → her adımda plan → giriş → plan değiştir → giriş; önce kapatılanlar
-- "plan dışı" görünüyordu.
-- Yeni kural: bir hücrede birden fazla plan satırı olabilir; aynı iş emri aynı hücrede iki kez
-- olamaz (tenant, tarih, iş merkezi, iş emri). Üretim Girişi her plan için ayrı kart gösterir.
-- İş emri bağsız (yalnız ürün) planlar için ayrı kısıt yok (work_order_id NULL).
--
-- IDEMPOTENT: eski kısıt varsa kaldırılır, yeni kısıt yoksa eklenir.

SET @has_old := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'machine_plans' AND INDEX_NAME = 'uniq_mplan_tenant_date_wc'
);
SET @ddl := IF(@has_old > 0, 'ALTER TABLE machine_plans DROP INDEX uniq_mplan_tenant_date_wc', 'DO 0');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_new := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'machine_plans' AND INDEX_NAME = 'uniq_mplan_tenant_date_wc_wo'
);
SET @ddl := IF(@has_new = 0,
  'ALTER TABLE machine_plans ADD UNIQUE KEY uniq_mplan_tenant_date_wc_wo (tenant_id, `date`, work_center_id, work_order_id)',
  'DO 0');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

INSERT IGNORE INTO schema_migrations (version) VALUES ('061_machine_plan_multi');
