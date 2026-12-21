# Claude Code brief — Üretim Projeksiyonu

> **21.12.2026:** görünüm Claude Design tuvaline (`UretimProjeksiyonu.dc.html`, Mobil) geçti — bkz.
> `docs/yeni-tasarim-brief.md` ekran 10. Sonuç cümlesi, durum sayaçları (süzgeç), tek "Tahmini
> bitiş" + "Neden?" sütunu, Adımlar ▾; Makine doluluğu ve Tatil günleri katlanır. Simülasyon,
> sınıflandırma, dağılım kararları ve tatil CRUD'u DEĞİŞMEDİ.

Doğrudan `krc-port`. Kaynaklar:
- **Hesap, kurallar, metinler:** referans `docs/referans/2026-10-22.html` (Melih'in 22 Ekim
  index.html'i; gitignore'da). Satır numaraları bu dosyaya göre.
- **Görünüm:** `tasarim/Uretim-Projeksiyonu.dc.html` (Claude Design; gitignore'da).
- **Doğrulama:** `docs/projeksiyon-golden-2026-10-22.json` (referansın kendi hesabı, aynı yedek).

**Kural: görünüm tasarımdan, davranış referanstan.** Tasarımda referansta olmayan şeyler var;
bunları alma: tatil eklerken hafta sonu reddi, "Kapasiteye oranla"da 5'e yuvarlama, ek toast'lar,
uydurma örnek rakamlar ve makine adları.

**Tempo:** P1 ve P3 yüksek risk (ETL, migration) → her birinden sonra dur, raporla. P2 P1'le
birlikte, P4 tek başına. Her iş ayrı commit; CSS commit'lerinde `app.css?v` artır; i18n TR + EN.

---

## P1 — Kapasite hariç tarihler ETL'e (ön koşul) · yüksek risk

Projeksiyonun "gerçekleşen" senaryosu Kapasite Analizi'nin gerçek hızını kullanıyor. Yedekteki
tek hariç tarih (1 Temmuz, 196.100 adetlik toplu giriş) aktarılmazsa bu hız şişer.

- `tools/etl.php`: `kapasiteHaricTarihler` → `capacity_exclusions` (`id`→`legacy_id`,
  `tarih`→`date`, `not`→`note`). Tablo migration 045'te var, `legacy_id` sütunu hazır.
- Silinen kayıt denetimi ve reconcile listesine ekle (referans tablo **değil**).
- Koleksiyon tablosunda kendi satırı olsun.

Commit: `ETL: kapasite hariç tarihler (kapasiteHaricTarihler → capacity_exclusions)`

## P2 — Kapasite Analizi hesaplarını `core/`'a taşı

`kapasiteAnalizi.js` içindeki `hesaplaKayitlar`, `grupla`, `metrik` kapanış (closure) içinde ve
ekran durumuna (`S.notDisla`) bağlı. Projeksiyon da kullanacağı için:

- **P2a:** Yeni `public/js/core/capacityAnalysis.js`. Üç fonksiyon saf hale gelsin: girdileri
  parametre olarak alsın (`production`, `workOrders`, `wh`, `exclusions`, `{ notDisla }`).
  Kod **birebir taşınsın, davranış değişmesin.** `kapasiteAnalizi.js` bunları import etsin.
  Commit: `Kapasite Analizi: hesaplar core/capacityAnalysis.js'e (davranış aynı)`
- **P2b (ayrı commit, referans uyumu):** Referansta not filtresi varsayılan **açık**
  (`KAP_AN_NOT_DISLA = true`, satır 5361); v2'de `S.notDisla: false`. Varsayılanı `true` yap.
  Bu, Kapasite Analizi'nin açılıştaki rakamlarını değiştirir; raporda açıkça yaz.
  Commit: `Kapasite Analizi: not filtresi varsayılan açık (referans uyumu)`

**Dur, raporla** (P1 + P2a + P2b).

## P3 — İki yeni tablo + API + ETL · yüksek risk

Migration **046 dolu** (`giris-kalite-b` dalında `046_incoming_inspection_receipts.sql`).
Bunlar **047 ve 048**. Desen: 045 + `CapacityExclusion*` dosyaları (Repository, DTO, Validator,
Controller, `public/api/index.php` kaydı).

- **`047_holidays.sql`** → `holidays`: ortak sütunlar + `date` (DATE, tenant başına tekil) + `note`.
  API: `/holidays` (liste, ekle, sil).
- **`048_projection_decisions.sql`** → `projection_decisions`: ortak sütunlar + `order_id`
  (FK orders, `ON DELETE CASCADE`) + `sequence` + `distribution` (JSON: iş merkezi id → yüzde).
  Tekil: (`tenant_id`, `order_id`, `sequence`). `sequence` tipini `routes` ve `work_orders`
  migration'larından doğrula (rotada `1.0` gibi ondalık var); ikisiyle de eşleşebilsin.
  API: `/projection-decisions` (liste, ekle-ya-da-güncelle, sil).
- **ETL:**
  - `tatilGunleri` → `holidays` (`tarih`→`date`, `not`→`note`). Yedekte 1 kayıt (29 Ekim).
  - `projeksiyonKararlari` → `projection_decisions`: `orderId` sipariş eşlemesiyle;
    `sira`→`sequence`; `dagilim` anahtarları **makine adı** → iş merkezi id'sine, ETL'in diğer
    yerlerde kullandığı ad çözücüsüyle. Çözülemeyen anahtar → kaydı atla, sebebiyle raporla.
    Yedekte şu an 0 kayıt.
  - İkisi de silinen kayıt denetimi ve reconcile listesinde.
  - `tatilKuruldu` bayrağını aktarma.
- Bu adımda arayüz yok; yeni uçları kullanan ekran P4'te.

Commit'ler: `Migration 047: holidays` · `Migration 048: projection_decisions` ·
`API: holidays + projection-decisions` · `ETL: tatil günleri ve projeksiyon kararları`

**Dur, raporla.** (Oytun: staging'de önce 047 ve 048'i çalıştırır, sonra dağıtır, sonra ETL.)

## P4 — Hesap ve ekran

**`public/js/core/projection.js` (saf fonksiyonlar):** Referanstaki karşılıklarının birebir
çevirisi: `pIsGunuMu`, `pSonrakiIsGunu`, `pVarsayilanBaslangic` (5674–5683),
`projeksiyonDagilimKaydi`, `projeksiyonVarsayilanDagilim`, `projeksiyonEtkinDagilim`,
`projeksiyonVeriHazirla` (5715–5791), `projeksiyonSimule` (5793–5853), sınıflandırma
(`viewProjeksiyon` içi, 5944–5951).
- Sabitler: `PROJ_ESIK_GUN = 2`, `PROJ_MAKS_GUN = 700`, `KAP_AN_MIN_GUN = 3`.
- **Makine anahtarı = iş merkezi id'si.** Referanstaki `pMakineAnahtari`/`terimCevir` ad
  eşleştirmesi v2'de gereksiz.
- `getCapacity` → `core/capacity.js` `resolveCapacity`; `workOrderStats(w).produced` → iş emrinin
  üretim kayıtlarının `actualQuantity` toplamı; gerçek hız → P2'deki `core/capacityAnalysis.js`
  (`notDisla: true`).
- Tatil günleri `holidays`'ten; dağılımlar `projection_decisions`'tan.

**`public/js/modules/uretimProjeksiyonu.js` (`viewUretimProjeksiyonu`):** Tasarımdaki bölümler
ve sırası; metinler ve davranış `viewProjeksiyon` (5931–6074), `pFarkHtml` (5925) ve
karar/tatil işleyicilerinden (5883–5924). Başlangıç tarihi, senaryo düğmesi, açılır satırlar, dağılım düzenleme
("Kapasiteye oranla", "Varsayılana dön"), tatil ekle/kaldır, boş haller. Salt okuma
(`SESSION_ROLE !== 'editor'`): düzenleme kontrolleri görünmez. Telefon uyumu Bölüm A/B
kurallarıyla (kartlar 2×2, tablolar kendi kutusunda kayar).

**Menü:** `{ key: 'uretim-projeksiyonu', soon: true }` →
`['uretim-projeksiyonu', 'uretimProjeksiyonu.js', 'viewUretimProjeksiyonu']`. Başka yere dokunma.

**Kapsam dışı — hammadde uyarıları** (Uyarı kolonu, açılır satırdaki "Hammadde yetmiyor"
satırı, `projeksiyonMalzemeUyarilari` 5855). Referans bunu Melih'in **yeni** stok hesabıyla yapıyor
(tüketildiği operasyon, stok hariç tarihler, stok sayımı); v2'nin stok hesabı henüz v81'de.
Şimdi port edilirse Melih'in ekranından farklı rakam çıkar. Faz 2 stok güncellemesinden sonra
eklenecek. Bu adımda kolon ve satır **çizilmez**.

**Geçici doğrulama yardımcısı:** `window.__projeksiyonKontrol(baslangic)` →
`{ ozet, siparisler: [{ no, urun, teslim, bitisTanimli, bitisGercek, durum }] }`, golden
dosyasıyla aynı biçim ve sıra (`durum`: Yetişir / Riskli / Geç kalır / Hesaplanamaz).
Kodda `// GEÇİCİ — golden karşılaştırması bitince silinecek` notu. Doğrulama bitince ayrı
commit'le silinecek.

Commit'ler: `core/projection.js: projeksiyon hesabı` ·
`Üretim Projeksiyonu ekranı` · `Menü: Üretim Projeksiyonu etkin`

**Dur, raporla.**

---

## Dokunma

- Hammadde/stok hesabı (Faz 2)
- `giris-kalite-b` dalı ve migration 046
- Kapasite Analizi'nin görünümü (P2 yalnız hesabın yerini değiştirir)

## Doğrulama

- Her adımda CI yeşil (`php -l`, `node --check`, TR/EN dengesi); rapor: `git show --stat` + diff.
- P1/P3 sonrası staging dry-run'da yeni koleksiyon satırları: `capacity_exclusions` 1,
  `holidays` 1, `projection_decisions` 0.
- **Golden karşılaştırma (P4 sonrası, Oytun):** staging verisi 22 Ekim (2) yedeğiyle aynıyken
  (P1/P3 ETL'i dışında yeni yükleme yapılmadan), masaüstü Chrome konsolunda
  `copy(JSON.stringify(__projeksiyonKontrol('2026-10-23')))` → çıktı golden dosyayla
  karşılaştırılır. Beklenen özet: **15 Yetişir · 1 Riskli · 10 Geç kalır · 0 Hesaplanamaz.**
