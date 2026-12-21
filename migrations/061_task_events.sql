-- 061_task_events.sql — Gorev Takibi: gorev gecmisi (notlar + degisiklik kaydi).
--
-- docs/yeni-tasarim-brief.md ekran 23 (Karar, Oytun 21.12.2026): gorev ayrinti sayfasindaki
-- "Notlar ve gecmis" akisi. Sunucu, gorev olusturulunca bir 'olusturdu', guncellenince
-- degisen HER alan icin bir 'degisti' satiri yazar; not eklemek ayri uctan 'not' satiri.
-- Gecmis yalniz bu migration'dan sonra dolar (eski degisiklikler bilinmiyor).
-- Bugunku tasks.notes alani SILINMEZ, tasinmaz: ayrinti sayfasinda "Onceki notlar" olarak gorunur.
--
--   kind      : 'olusturdu' | 'degisti' | 'not'
--   field     : 'degisti' icin API alan adi (status, completionRatio, dueDate, priority,
--               primaryAssigneeId, secondaryAssigneeId, description, department, sequence, notes);
--               digerlerinde NULL
--   old_value / new_value : alan degerinin metin hali (kisiler id olarak; ekran adini cozer)
--   body      : 'not' metni
--   user_id   : yazan kullanici (users.id; created_by ile ayni kural, FK yok — users v1 ile paylasimli)
--
-- Gorev silinirse gecmisi de silinir (ON DELETE CASCADE).
-- IDEMPOTENT: CREATE TABLE IF NOT EXISTS. Mevcut tablolara dokunmaz.

CREATE TABLE IF NOT EXISTS task_events (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id  INT UNSIGNED    NOT NULL DEFAULT 1,
  task_id    BIGINT UNSIGNED NOT NULL,
  kind       VARCHAR(16)     NOT NULL,
  field      VARCHAR(32)     NULL,
  old_value  VARCHAR(500)    NULL,
  new_value  VARCHAR(500)    NULL,
  body       TEXT            NULL,
  user_id    INT UNSIGNED    NULL,
  created_at DATETIME(6)     NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_tevent_task (task_id, created_at),
  KEY idx_tevent_tenant (tenant_id),
  CONSTRAINT fk_tevent_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_tevent_task   FOREIGN KEY (task_id)   REFERENCES tasks   (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migrations (version) VALUES ('061_task_events');
