-- 058_production_capacity_target.sql — vardiya hedefi iş emrinde kalan miktarı aşmaz (Oytun, 18 Aralık).
--
-- Sorun: üretim kaydının hedefi (target_quantity) kapasiteden gelen vardiya hedefiydi (ör. sabah 765);
-- iş emrinde yalnız 500 adet kalmışsa operatör 500'ü yapınca %65 verimli görünüyordu.
-- Kural: hedef = MIN(kapasite vardiya hedefi, iş emrinde o kayıttan önce kalan miktar).
--   "Önce" = aynı iş emrinin daha erken tarihli / aynı gün daha erken vardiyalı (Sabah → Öğleden
--   Sonra → Mesai) / aynı vardiyada daha önce girilmiş kayıtları.
--   Kalan 0 ise (iş emri zaten bitmiş, fazla üretim): hedef = MIN(kapasite hedefi, üretilen).
--
-- capacity_target: kapasiteden gelen ham vardiya hedefi saklanır; target_quantity bundan hesaplanır.
-- Önceki bir kayıt değişince sonraki kayıtların hedefi bu sütundan yeniden hesaplanır (PHP:
-- ProductionRepository::recalcTargets — aynı kural).
--
-- IDEMPOTENT: sütun yoksa eklenir; capacity_target yalnız boşsa eski hedefle doldurulur;
-- target_quantity her çalıştırmada capacity_target'tan aynı sonuca hesaplanır.

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'production' AND COLUMN_NAME = 'capacity_target'
);
SET @ddl := IF(@has_col = 0,
  'ALTER TABLE production ADD COLUMN capacity_target DECIMAL(12,3) NULL AFTER target_quantity',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

UPDATE production SET capacity_target = target_quantity, updated_at = updated_at
 WHERE capacity_target IS NULL AND target_quantity IS NOT NULL;

UPDATE production p
JOIN (
  SELECT x.id,
         CASE WHEN LEAST(x.capacity_target, GREATEST(x.wo_target - x.onceki, 0)) > 0
              THEN LEAST(x.capacity_target, GREATEST(x.wo_target - x.onceki, 0))
              ELSE LEAST(x.capacity_target, x.actual_quantity) END AS yeni
    FROM (
      SELECT q.id, q.capacity_target, q.actual_quantity, COALESCE(wo.target_quantity, 0) AS wo_target,
             COALESCE(SUM(q.actual_quantity) OVER (
               PARTITION BY q.work_order_id
               ORDER BY q.date, FIELD(q.shift, 'Sabah', 'Öğleden Sonra', 'Mesai'), q.id
               ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS onceki
        FROM production q
        JOIN work_orders wo ON wo.id = q.work_order_id
    ) x                                   -- önceki üretim: hedefsiz kayıtlar (ör. Mesai) da sayılır
   WHERE x.capacity_target IS NOT NULL
) h ON h.id = p.id
   SET p.target_quantity = h.yeni, p.updated_at = p.updated_at
 WHERE NOT (p.target_quantity <=> h.yeni);

INSERT IGNORE INTO schema_migrations (version) VALUES ('058_production_capacity_target');
