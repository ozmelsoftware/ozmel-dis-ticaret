-- 046_incoming_inspection_receipts.sql — bir giris kalite kaydinin KAPSADIGI girisler.
--
-- Referans (v81): bir kalite kaydi birden cok satinalma girisini (purchase_receipts)
-- kapsayabilir (satinalmaGirisIdleri dizisi). v2'de inspection tek purchase_receipt_id'ye
-- bagliydi; bu join tablosu coklu kapsamayi tutar.
--
-- purchase_receipt_id (incoming_inspections'ta) GERIYE-UYUM icin kalir (ilk kapsanan giris).
-- Bu tablo kapsama icin TEK DOGRULUK KAYNAGI. Ana kayit silinince cascade ile silinir.
-- Ortak sutun deseni; legacy_id YOK (v2-yerli iliski, ETL'de bu bicimde yok).

CREATE TABLE IF NOT EXISTS incoming_inspection_receipts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id           INT UNSIGNED    NOT NULL DEFAULT 1,
  inspection_id       BIGINT UNSIGNED NOT NULL,
  purchase_receipt_id BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  created_by  INT UNSIGNED NULL,
  updated_by  INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_iir (tenant_id, inspection_id, purchase_receipt_id),
  KEY idx_iir_inspection (tenant_id, inspection_id),
  KEY idx_iir_receipt (tenant_id, purchase_receipt_id),
  CONSTRAINT fk_iir_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_iir_inspection FOREIGN KEY (inspection_id) REFERENCES incoming_inspections (id) ON DELETE CASCADE,
  CONSTRAINT fk_iir_receipt FOREIGN KEY (purchase_receipt_id) REFERENCES purchase_receipts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Mevcut tek-baglantili kayitlari join'e tohumla (idempotent: UNIQUE + INSERT IGNORE).
INSERT IGNORE INTO incoming_inspection_receipts (tenant_id, inspection_id, purchase_receipt_id)
SELECT tenant_id, id, purchase_receipt_id
FROM incoming_inspections
WHERE purchase_receipt_id IS NOT NULL;

INSERT IGNORE INTO schema_migrations (version) VALUES ('046_incoming_inspection_receipts');
