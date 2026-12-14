# Claude Code brief — 9 Aralık referansı: sipariş silme, stok hesabı, sayım, hariç tarihler

Branch: **`mel-v1-guncel`** (`krc-port`'tan). `krc-port`/`main`'e birleştirilmez — gözden
geçirme için ayrı dal. Kaynaklar:
- **Spesifikasyon:** `docs/referans/2026-12-09.html` (v1 v101, 9 Aralık; gitignore'da).
  Önceki port edilen referans `docs/referans/2026-11-24.html`.
- **Veri:** `data/qfw_konsol_yedek_2026-11-02.json` (gitignore'da).
- **Altın değerler:** aynı yedek v101'de açıldığında Stok ekranının gösterdiği rakamlar
  (aşağıda "Doğrulama").

---

## Fark (11-24 → 12-09)

**Port edilecek:**

| Referans | Ne değişti | v2 karşılığı |
|---|---|---|
| `deleteOrderCascade`, `siparisSilKapsami` | Satış Siparişleri'nde "Sil"; onay penceresi birlikte silinecekleri sayar | `satisSiparisleri.js` + `OrderRepository::delete` (kalite ölçümleri) |
| `birimDonusum` | Ağaçtaki **birim miktar = ham parça (boru, lama, kapak) adedi**. 1 parça = `hammaddeAgirlik` kg. Eski "tüp → parça adedi × …" dönüşümü kalktı | `stok.js` |
| `bomTumDugumler`, `malzemeTuketimIsEmirleri`, `siparisMalzemeKullanimi` | Tüketim **sipariş bazında**, siparişin kendi ürününün ağacından: düğümde "Tüketildiği Operasyon" varsa o adımın iş emirleri, yoksa rotanın ilk adımı (sıra `parseFloat`). Ara ürün düğümleri de (yalnız yaprak değil) | `stok.js` |
| `hammaddeStokBilgisiByKod` | Gelen = onaylı giriş + sayım düzeltmeleri; tüketilen kg = parça × `hammaddeAgirlik` | `stok.js` |
| `acikSiparislerIcinGerekliKalan` | Kalan ihtiyaç = tam − kapsanan (üretilmiş sayılan); kg malzemede × ağırlık. Yarı mamülde ara düğümler de sayılır | `stok.js` |
| `stokHaricTarihler`, `ensureStokHaricTarihler`, `stokHaricPaneli` | Bu tarihlerin üretimi hammaddeden **düşülmez** (önceden üretilmiş parçaların toplu girişi) ama siparişin kalan ihtiyacından düşülür | yeni tablo `stock_exclusions` + Stok paneli |
| `stokDuzeltmeleri`, `openStokSayimModal`, `stokDuzeltmeSil` | "Sayım": fiili miktar girilir, fark tarihli düzeltme olarak saklanır | yeni tablo `stock_adjustments` + Stok "Sayım" |
| `girisKaliteKapsananGirisIdleri` | Bir giriş kalite raporu **birden çok** satınalma girişini kapsar | yeni tablo `incoming_inspection_receipts` |
| `urunAgaclari.tuketildigiOperasyon` | Ağaç düğümünde serbest metin operasyon adı | `product_trees.consumed_operation` |

**Şema boşlukları (veri kaybı):**
- `product_trees.unit_quantity DECIMAL(12,3)`: 16 düğümde değer kırpılıyor (0.0346590… →
  0.035). `material_weight` 7 düğümde (0.2628571… → 0.263). Bu fark 20.000 adetlik siparişte
  kg'larca sapma yapar → ikisi `DOUBLE` (JS sayısıyla birebir).
- `tuketildigiOperasyon` 88 düğümde dolu, v2'de sütunu yok (ETL "eşlenmemiş" diye raporluyor).
- Çoklu giriş bağı: 31 kalite kaydının 8'i 2–4 girişi kapsıyor; v2 yalnız birini bağlıyor →
  diğer girişler "kalite bekliyor" görünüp stoğa girmiyor, açık satınalmada şişiyor.

---

## Kararlar

- **Tüketildiği operasyon metin olarak saklanır** (FK değil). Eşleşme referanstaki gibi
  çeviri-duyarlı: `anahtar(x) = (Terimler'deki TR karşılığı || x).trim().toLocaleLowerCase('tr')`.
  Böylece ağaçtaki "Kaynak", iş emrindeki "Welding" (Terimler: Welding → Kaynak) ile eşleşir;
  "Kaynak" bir operasyon kaydı olmadığından FK kurulamazdı. Ürün Ağaçları formunda operasyon
  adları öneri listesi (datalist) olarak gelir.
- **Sipariş silme:** satış siparişi referanstaki gibi siler (iş emri, üretim, kalite ölçümü).
  v2'deki farklar korunur: makine planı satırları **silinmez, bağı kalkar** (`fk_mplan_workorder`
  SET NULL — "plan geçmişi kaybolmasın"); satınalma isteği bağı kalkar. Üretim Siparişleri
  ekranının "iş emri varsa silinemez" engeli değişmez.
- **`Şartlı Kabul` → Uygun** (24 Kasım kararı) korunur; referansta bu sonuç yok.
- **Hariç tarih otomatik tespiti** (referans `ensureStokHaricTarihler`: ≥15 kayıt, operatör yok,
  duruş yok) v2'de çalışma anında YAPILMAZ (v2'de açılışta veri düzeltmesi yok). Yedekte zaten
  sonucu var (`2026-07-01`) → ETL ile gelir. Yeni tarih Stok panelinden elle eklenir.
- **Çoklu giriş bağı:** `incoming_inspections.purchase_receipt_id` (ilk giriş) kalır; tam liste
  `incoming_inspection_receipts`'te. API kalite kaydında `purchaseReceiptIds` döner. Form tek
  girişi düzenlemeye devam eder; kaydedilince seçili giriş listede tutulur, ETL'den gelen diğer
  bağlar **silinmez**. Formda çoklu seçim → ayrı iş (aşağıda).
- Stok ekranı hesabı FE'de kalır (mevcut v2 deseni: `listAll` + hesap).

## Adımlar

| # | İş | Risk |
|---|---|---|
| 1 | BE: sipariş silme kalite ölçümlerini de siler (`9c53737`) | yüksek — gözden geçir |
| 2 | Satış Siparişleri: Sil + sayılı onay (`a763148`) | düşük |
| 3 | Migration `051_product_tree_precision.sql`: `unit_quantity`, `material_weight` → DOUBLE; `consumed_operation VARCHAR(120)` | yüksek — gözden geçir |
| 4 | Migration `052_stock_exclusions.sql`, `053_stock_adjustments.sql`, `054_incoming_inspection_receipts.sql` | yüksek — gözden geçir |
| 5 | BE: DTO / Validator / Repository / Controller / route (`stock-exclusions`, `stock-adjustments`); kalite kaydına `purchaseReceiptIds` | yüksek — gözden geçir |
| 6 | ETL: `tuketildigiOperasyon`, `stokHaricTarihler`, `stokDuzeltmeleri`, `satinalmaGirisIdleri` | yüksek — gözden geçir |
| 7 | Stok hesabı (`stok.js`) referans mantığına | düşük |
| 8 | Stok: hariç tarihler paneli, Sayım çekmecesi, düzeltme listesi | düşük |
| 9 | Ürün Ağaçları: "Tüketildiği Operasyon" alanı | düşük |

Doğrulama: `php -l`, `node --check`, TR/EN anahtar dengesi, temiz DB'de tüm migration'lar +
ETL, tarayıcıda Stok ekranı (konsol hatası yok) ve altın değerlerle karşılaştırma.

### Altın değerler (11-02 yedeği, v101)

| Kod | Mevcut | Açık satınalma | Gerekli | Kalan |
|---|---|---|---|---|
| 221CM016 | 206.42 kg | 335.5 | 121.83 | 420.09 |
| 221CM017 | 2742.091 kg | 0 | 2550.91 | 191.18 |
| 221CM018 | 0 | 1800 | 1713.32 | 86.68 |
| 221CM019 | −205.124 | — | 0 | — |
| 11037 | 42.192 kg | 0 | 2373.3 | −2331.11 |
| 1586 | 99 | — | 3465 | — |
| 1588 | 1448.928 | — | 3088.8 | — |
| 11632 | −15604.8 | — | 16905.2 | — |
| 1080 | −4715.8 | — | 2080.5 | — |
| CEC2 | 83000 | — | 80000 | — |
| CEC3 | 40000 | — | 28000 | — |

## Kapsam dışı (sonraki iş)

- Giriş Kalite formunda çoklu giriş seçimi (veri ve stok hesabı hazır; yalnız form).
- Eski iş merkezleri temizliği (11-24 brief'inden devreden).
- Hariç tarihlerin otomatik tespiti (bilinçli olarak yok — bkz. Kararlar).
