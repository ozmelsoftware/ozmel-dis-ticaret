-- 054_incoming_inspection_receipts.sql — bir giris kalite raporu birden cok satinalma girisi.
--
-- 9 Aralik referansi (docs/referans-2026-12-14-brief.md; referans: satinalmaGirisIdleri,
-- girisKaliteKapsananGirisIdleri). v1'de bir kalite raporu ayni malzemenin birkac girisini
-- kapsar; 025 yalnizca TEK giris bagladi (purchase_receipt_id). Kapsanmayan girisler stokta
-- "kalite bekliyor" kaliyor, Acik Satinalma'yi sisiriyordu (11-02 yedeginde 8 rapor, 2-4 giris).
--
-- incoming_inspections.purchase_receipt_id KALIR (ilk/birincil giris; mevcut ekranlar onu
-- okur). Tam liste bu tabloda. Mevcut tekil baglar buraya kopyalanir (backfill).
-- Kalite kaydi ya da giris silinirse bag satiri da gider (CASCADE).

CREATE TABLE IF NOT EXISTS incoming_inspection_receipts (
  tenant_id              INT UNSIGNED    NOT NULL DEFAULT 1,
  incoming_inspection_id BIGINT UNSIGNED NOT NULL,
  purchase_receipt_id    BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (incoming_inspection_id, purchase_receipt_id),
  KEY idx_iir_receipt (tenant_id, purchase_receipt_id),
  CONSTRAINT fk_iir_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_iir_inspection FOREIGN KEY (incoming_inspection_id) REFERENCES incoming_inspections (id) ON DELETE CASCADE,
  CONSTRAINT fk_iir_receipt FOREIGN KEY (purchase_receipt_id) REFERENCES purchase_receipts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Backfill: mevcut tekil bag (tekrar calisirsa INSERT IGNORE ayni satiri atlar).
INSERT IGNORE INTO incoming_inspection_receipts (tenant_id, incoming_inspection_id, purchase_receipt_id)
SELECT tenant_id, id, purchase_receipt_id FROM incoming_inspections WHERE purchase_receipt_id IS NOT NULL;

INSERT IGNORE INTO schema_migrations (version) VALUES ('054_incoming_inspection_receipts');
