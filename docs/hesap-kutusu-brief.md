# Brief — "Nasıl hesaplandı" kutusu (21 Aralık 2026)

## Neden

Yönetim Raporu'nda (18.12) İE-SP-2026-50818-3 satırı "500 / 500" yazarken altında **%17**
görünüyordu. %17 iş emri ilerlemesi değil, "Gün Toplamı" sütunundaki günlük hedef oranıydı
(500 ÷ 2.950). Ekranda bunu anlatan bir şey yoktu. İmleç bir ilerleme çubuğunun ya da
yüzdenin üzerine gelince küçük bir kutu açılır. Kutu sayının nasıl hesaplandığını ve hangi
veriden geldiğini gösterir.

## Kararlar (Oytun)

- **Kime:** herkes sade açıklamayı görür (ekran adlarıyla). Yöneticiler (`adminLevel ≥ 1`,
  `/me`) ek olarak teknik bölümü görür: **alınan veriler** ("Sayfa → Alan: hangi kayıtlar",
  ör. "Üretim Girişi → Üretilen: bu iş emrinin kayıtları, 18.12.2026 dahil önceki tüm günler")
  ve **genel formül** (yuvarlama ve sınırlar dahil). Kod, tablo/alan ya da dosya adı
  gösterilmez (Oytun, 21.12 — ilk sürümdeki tablo/dosya adları kaldırıldı).
- **Kapsam:** ilerleme, gerçekleşme ve doluluk çubukları **ve** yüzde yazıları (Gün Toplamı
  altındaki %, KPI kutuları). Hariç: Pareto/dağılım çubukları, Kalite Kontrol tolerans
  göstergesi.
- **Bugünkü formüller anlatılır.** Hesap düzeltmeleri ayrı bir iş (`docs/hesap-denetimi.md`).
  O iş yapılınca katalog metinleri de güncellenir.

## Yapı

- `public/js/core/hesapKutusu.js`: `hk(tür, değerler)` → `data-hk` + `data-hk-v` (JSON)
  + `tabindex`. `setHk(el, …)` canlı güncellenen öğeler içindir. `installHesapKutusu()`
  kabukta bir kez çağrılır ve `document` üzerinde olay devri kullanır:
  - fare ~120 ms sonra açar;
  - klavyede odak açar, `Esc` kapatır;
  - dokunmada yakalama aşamasındaki tıklama kutuyu açar/kapatır ve satırın kendi
    tıklamasını durdurur.
- `public/js/core/hesapKatalog.js`: tür başına `{ title, formula, sources[{plain, tech}],
  notes, where }`. Metinler `hk.<tür>.*` i18n anahtarlarıdır (TR + EN). `tech` ve `where`
  çevrilmez. Formülü farklı ekranlar farklı tür alır; tutarsızlık kutuda da görünür.
- Formülün hesaplandığı satırda `// hesapKatalog: <tür>` yorumu bulunur. Formülü değiştiren
  kişi katalog metnini de günceller.

## Ekranlar ve türler

| Ekran | Öğe | Tür |
|---|---|---|
| Yönetim Raporu | İş emri ilerlemesi çubuğu; sipariş adım simgeleri | `woProgressDay` |
| | Gün Toplamı altındaki % | `dayPct` |
| | KPI Girilen % | `dayTotalPct` |
| | Sipariş çubuğu / % | `orderStepsPct` |
| | KPI Ortalama ilerleme | `orderAvgPct` |
| İş Emirleri | Sipariş kartı / adım / iş emri çubuğu | `orderQtyPct` / `stepPct` / `woProgress` |
| Üretim Girişi | İş emri ilerlemesi (canlı) | `woProgressEntry` |
| | Başlıktaki vardiya % | `shiftHeaderPct` |
| Satış Siparişleri | Sipariş çubuğu | `orderLastStepPct` |
| | Detay iş emri çubukları | `woProgress` |
| Üretim Siparişleri | Sipariş çubuğu | `orderRouteLastStepPct` |
| Satış Raporları panosu | Sipariş % | `orderStepsPct` |
| Üretim Panosu | Kart / KPI | `dayPlanPct` / `dayPlanTotalPct` |
| Verimlilik | Satır % / KPI | `dayPlanPct` / `periodPlanPct` |
| Üretim Raporu | KPI ve tablolardaki gerçekleşme / fire | `periodAllPct` / `scrapPct` |
| Genel Bakış | Doluluk / darboğaz / risk | `wcLoad` / `bottleneckRel` / `riskFinalWoPct` |
| Kapasiteler | Makine durumu | `machineRemainingShare` |
| Kapasiteler | Adım karşılaştırma çubuğu (yeni tasarım, 21.12) | `capStepRel` |
| Görev Takibi | Görev ilerlemesi | `taskCompletion` |
| Operatör Performans | Hedef % | `operatorTargetPct` |

## Kapsam dışı

Migration yok. Formüllerin kendisi değişmez.

**Uygulamada sapma (21 Aralık):** Yönetim Raporu'nun adım simgeleri için
`src/Service/ManagementReport.php` adım çıktısına `done` ve `target` eklendi (yalnız ek
alan; hesap değişmedi). Kutunun "Üretilen ÷ Hedef" satırını gerçek sayılarla yazabilmek için
gerekti.

**Bu turda kutusu olmayan yüzdeler:** Görev Takibi "Tamamlanma oranı" kartı, Operatör
Performans fire oranı sütunu. İstenirse aynı desenle eklenir.

## Mobil

- Kutu görünür alana kıstırılır, sayfa yana kaymaz.
- Dokununca açılır; % yazısı da `data-hk` taşır, böylece dokunma alanı büyür.
- 375 px'te kontrol: Yönetim Raporu satırında çubuğa dokunmak kutuyu açmalı, satır
  detayını açmamalı.
