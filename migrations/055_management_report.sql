-- 055_management_report.sql — Yonetim Raporu: alicilar + gonderim gunlugu.
--
-- docs/yonetim-raporu-brief.md (17 Aralik). Gun sonu raporu e-posta ile (duğme + her gun
-- otomatik) ve WhatsApp paylas dugmesiyle gonderilir; alicilar programdan yonetilir.
--
-- report_recipients:
--   via_email / via_whatsapp : hangi kanaldan alir
--   rep_production / rep_orders / rep_stock : hangi bolumleri alir
--   phone : WhatsApp icin (ulke koduyla, or. 905xxxxxxxxx; bicim FE'de)
-- report_dispatches: e-posta gonderim gunlugu (otomatik gonderim calisti mi buradan gorulur).
--   trigger_type : 'manuel' | 'otomatik'   status : 'gönderildi' | 'hata'
--   recipient_id : alici silinirse NULL (gunluk kaybolmasin; adres satirda kopyali)
--
-- IDEMPOTENT: CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS report_recipients (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id       INT UNSIGNED    NOT NULL DEFAULT 1,
  legacy_id       VARCHAR(190)    NULL,
  name            VARCHAR(120)    NOT NULL,
  email           VARCHAR(190)    NULL,
  phone           VARCHAR(32)     NULL,
  via_email       TINYINT(1)      NOT NULL DEFAULT 1,
  via_whatsapp    TINYINT(1)      NOT NULL DEFAULT 0,
  rep_production  TINYINT(1)      NOT NULL DEFAULT 1,
  rep_orders      TINYINT(1)      NOT NULL DEFAULT 1,
  rep_stock       TINYINT(1)      NOT NULL DEFAULT 1,
  is_active       TINYINT(1)      NOT NULL DEFAULT 1,
  note            VARCHAR(255)    NULL,
  created_at      DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at      DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by      INT UNSIGNED    NULL,
  updated_by      INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_rrec_tenant_legacy (tenant_id, legacy_id),
  KEY idx_rrec_tenant (tenant_id),
  CONSTRAINT fk_rrec_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS report_dispatches (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id       INT UNSIGNED    NOT NULL DEFAULT 1,
  report_date     DATE            NOT NULL,
  trigger_type    VARCHAR(16)     NOT NULL,
  channel         VARCHAR(16)     NOT NULL DEFAULT 'e-posta',
  recipient_id    BIGINT UNSIGNED NULL,
  address         VARCHAR(190)    NOT NULL,
  status          VARCHAR(16)     NOT NULL,
  error           VARCHAR(500)    NULL,
  created_at      DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at      DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by      INT UNSIGNED    NULL,
  updated_by      INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  KEY idx_rdisp_tenant_date (tenant_id, report_date),
  CONSTRAINT fk_rdisp_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_rdisp_recipient FOREIGN KEY (recipient_id) REFERENCES report_recipients (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('055_management_report');
