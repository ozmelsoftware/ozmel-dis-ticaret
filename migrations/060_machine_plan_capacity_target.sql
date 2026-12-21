-- 060_machine_plan_capacity_target.sql — plan günlük hedefi iş emrinde kalan miktarı aşmaz (Oytun, 21 Aralık).
--
-- Sorun (docs/hesap-denetimi.md "Kök neden"): Yönetim Raporu 18.12 İE-SP-2026-50818-3 — gün
-- toplamı 500, iş emrinde kalan 500, ama yüzde = 500 ÷ plan hedefi (kapasiteden 2.950+) → %11–17.
-- machine_plans.target_quantity kapasiteden gelen ham değerdi; bu hedefi bölen olarak kullanan
-- Yönetim Raporu, Verimlilik, Üretim Raporu, Üretim Panosu ve Üretim Girişi başlığı düşük gösteriyordu.
--
-- Kural (058'deki vardiya hedefiyle aynı, gün düzeyinde):
--   hedef = MIN(ham plan hedefi, iş emrinde plan gününün BAŞINDA kalan)
--   kalan 0 ise (iş emri önceki günlerde bitmiş) hedef = MIN(ham plan hedefi, o gün üretilen).
--   Yalnız iş emrine bağlı planlar; plansız ürün satırları (work_order_id NULL) değişmez.
-- capacity_target: ham hedef saklanır; plan veya üretim değişince target_quantity bundan yeniden
-- hesaplanır (PHP: MachinePlanRepository::recalcTargets — aynı kural).
--
-- IDEMPOTENT: sütun yoksa eklenir; capacity_target yalnız boşsa doldurulur; target_quantity her
-- çalıştırmada aynı sonuca hesaplanır. updated_at değişmez.

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'machine_plans' AND COLUMN_NAME = 'capacity_target'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE machine_plans ADD COLUMN capacity_target DECIMAL(12,3) NULL AFTER target_quantity',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE machine_plans SET capacity_target = target_quantity, updated_at = updated_at
 WHERE capacity_target IS NULL AND target_quantity IS NOT NULL;

UPDATE machine_plans mp
JOIN (
  SELECT x.id,
         CASE WHEN LEAST(x.capacity_target, GREATEST(x.wo_target - x.onceki, 0)) > 0
              THEN LEAST(x.capacity_target, GREATEST(x.wo_target - x.onceki, 0))
              ELSE LEAST(x.capacity_target, x.gunun) END AS yeni
    FROM (
      SELECT m.id, m.capacity_target, COALESCE(wo.target_quantity, 0) AS wo_target,
             (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
               WHERE p.work_order_id = m.work_order_id AND p.date < m.date) AS onceki,
             (SELECT COALESCE(SUM(p.actual_quantity), 0) FROM production p
               WHERE p.work_order_id = m.work_order_id AND p.date = m.date) AS gunun
        FROM machine_plans m
        JOIN work_orders wo ON wo.id = m.work_order_id
       WHERE m.capacity_target IS NOT NULL
    ) x
) h ON h.id = mp.id
   SET mp.target_quantity = h.yeni, mp.updated_at = mp.updated_at
 WHERE NOT (mp.target_quantity <=> h.yeni);

INSERT IGNORE INTO schema_migrations (version) VALUES ('060_machine_plan_capacity_target');
