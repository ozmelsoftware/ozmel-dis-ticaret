-- 053_stock_adjustments.sql — stok sayimi / duzeltmesi.
--
-- 9 Aralik referansi (docs/referans-2026-12-14-brief.md; referans: stokDuzeltmeleri,
-- openStokSayimModal). Depoda fiili miktar sayilir; sistem stogu ile farki TARIHLI bir
-- duzeltme kaydi olarak saklanir. Gecmis uretim/tuketim kayitlari degismez. Kaydi silmek
-- stogu duzeltme oncesine dondurur.
--
--   quantity    : duzeltme (sayilan - sistem net), malzemenin stok biriminde (+/-)
--   unit        : 'kg' | 'adet' — kayit anindaki stok birimi (Kod Tanimlari'ndan)
--   system_net  : sayim anindaki sistem stogu (bilgi; hesapta kullanilmaz)
--   counted     : sayilan miktar (bilgi)
-- Malzeme product_codes'a FK; kod silinirse duzeltmeleri de gider (CASCADE).

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         INT UNSIGNED    NOT NULL DEFAULT 1,
  legacy_id         VARCHAR(190)    NULL,
  product_code_id   BIGINT UNSIGNED NOT NULL,
  `date`            DATE            NOT NULL,
  quantity          DOUBLE          NOT NULL,
  unit              VARCHAR(16)     NOT NULL,
  system_net        DOUBLE          NULL,
  counted           DOUBLE          NULL,
  note              VARCHAR(255)    NULL,
  created_at        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at        DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by        INT UNSIGNED    NULL,
  updated_by        INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_stkadj_tenant_legacy (tenant_id, legacy_id),
  KEY idx_stkadj_tenant_product (tenant_id, product_code_id),
  CONSTRAINT fk_stkadj_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_stkadj_product FOREIGN KEY (product_code_id) REFERENCES product_codes (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('053_stock_adjustments');
