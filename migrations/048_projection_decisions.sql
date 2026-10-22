-- 048_projection_decisions.sql — Uretim Projeksiyonu'nda kullanicinin kaydettigi
-- dagilim kararlari (referans: projeksiyonKararlari).
--
-- Bir siparisin bir rota adimi (sequence) icin isin is merkezlerine nasil dagitilacagi.
-- distribution: JSON — { "<is_merkezi_id>": <yuzde>, ... }. Varsayilan dagilim koddan
-- uretilir; bu tablo yalnizca kullanicinin DEGISTIRDIGI kararlari tutar.
--
-- order_id -> orders (ON DELETE CASCADE: siparis silinince kararlari da gider).
-- sequence DECIMAL(5,1): routes.sequence (031 ile ondalik, or. 1.0) ve work_orders.sequence
-- (INT) ile uyumlu. Dogal anahtar (tenant_id, order_id, sequence) tekildir.
-- Ortak sutun deseni + legacy_id (ETL icin).

CREATE TABLE IF NOT EXISTS projection_decisions (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id    INT UNSIGNED    NOT NULL DEFAULT 1,
  legacy_id    VARCHAR(190)    NULL,
  order_id     BIGINT UNSIGNED NOT NULL,
  sequence     DECIMAL(5,1)    NOT NULL,
  distribution JSON            NULL,
  created_at   DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at   DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by   INT UNSIGNED    NULL,
  updated_by   INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_projdec_tenant_order_seq (tenant_id, order_id, sequence),
  UNIQUE KEY uniq_projdec_tenant_legacy (tenant_id, legacy_id),
  KEY idx_projdec_tenant (tenant_id),
  KEY idx_projdec_order (order_id),
  CONSTRAINT fk_projdec_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_projdec_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('048_projection_decisions');
