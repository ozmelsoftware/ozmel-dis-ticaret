-- 059_work_order_no_fill.sql — boş iş emri numaralarını doldurur (Oytun, 20 Aralık).
--
-- Sorun: v1 iş emri numarasını kayıtta tutmaz, ekranda her zaman "<sipariş no>-<sıra>" olarak
-- üretir (woNoGoster). Son sürümlerde oluşturulan iş emirlerinde woNo alanı hiç yazılmamış;
-- ETL bunları wo_no = '' olarak taşıdı → planlama ve raporlarda "İE-" boş görünüyordu
-- (16 Aralık verisi: 121 iş emri, siparişler 50816–50822).
-- Kural (v1 ile aynı): wo_no = sipariş no + '-' + sıra (2.0 → 2, 2.1 → 2.1). Bölünmüş adımlar
-- (A/B) aynı numarayı paylaşır; ayrımı split_label yapar (ekranda /A, /B).
--
-- IDEMPOTENT: yalnız boş wo_no doldurulur; dolu numaralara dokunulmaz.

UPDATE work_orders wo
JOIN orders o ON o.id = wo.order_id
   SET wo.wo_no = CONCAT(o.order_no, '-',
                         TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(wo.sequence AS CHAR)))),
       wo.updated_at = wo.updated_at
 WHERE COALESCE(wo.wo_no, '') = ''
   AND COALESCE(o.order_no, '') <> ''
   AND wo.sequence IS NOT NULL;

INSERT IGNORE INTO schema_migrations (version) VALUES ('059_work_order_no_fill');
