-- 052_stock_exclusions.sql — hammadde stogundan dusulmeyecek uretim tarihleri.
--
-- 9 Aralik referansi (docs/referans-2026-12-14-brief.md; referans: stokHaricTarihler).
-- Bazi gunlerin uretim kayitlari gercek uretim degil, onceden uretilmis parcalarin toplu
-- girisidir (hammaddesi sisteme hic girilmemis). Bu tarihlerin uretimi:
--   - hammadde stogundan DUSULMEZ (yoksa stok yanlis eksiye duser),
--   - ama siparisin kalan ihtiyacindan DUSULUR (parcalar zaten uretilmis).
-- capacity_exclusions (045) ile ayni sekil ama AYRI kavram: biri kapasite analizi, biri stok.
--
-- Dogal anahtar (tenant_id, date) tekildir. Kayit/adet sayilari saklanmaz; ekranda canli.

CREATE TABLE IF NOT EXISTS stock_exclusions (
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
  UNIQUE KEY uniq_stkexc_tenant_date (tenant_id, `date`),
  UNIQUE KEY uniq_stkexc_tenant_legacy (tenant_id, legacy_id),
  KEY idx_stkexc_tenant (tenant_id),
  CONSTRAINT fk_stkexc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('052_stock_exclusions');
