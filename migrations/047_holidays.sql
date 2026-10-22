-- 047_holidays.sql — Resmi/fabrika tatil gunleri (Uretim Projeksiyonu is gunu takvimi).
--
-- Projeksiyon, bir siparisin bitis tarihini is gunlerini sayarak hesaplar. Tatil gunleri
-- is gunu degildir — bu tabloda tutulur (referans: tatilGunleri). Hafta sonu zaten kod
-- tarafinda haric; burada yalniz ek tatiller.
--
-- Dogal anahtar (tenant_id, date) tekildir — ayni tarih iki kez eklenmez.
-- Ortak sutun deseni (id, tenant_id, legacy_id, created_at, updated_at, created_by, updated_by).
-- legacy_id: prototipteki tatilGunleri kayitlari ETL ile aktarilabilsin diye.

CREATE TABLE IF NOT EXISTS holidays (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id   INT UNSIGNED    NOT NULL DEFAULT 1,
  legacy_id   VARCHAR(190)    NULL,
  `date`      DATE            NOT NULL,
  note        VARCHAR(255)    NULL,
  created_at  DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at  DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by  INT UNSIGNED    NULL,
  updated_by  INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_holiday_tenant_date (tenant_id, `date`),
  UNIQUE KEY uniq_holiday_tenant_legacy (tenant_id, legacy_id),
  KEY idx_holiday_tenant (tenant_id),
  CONSTRAINT fk_holiday_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('047_holidays');
