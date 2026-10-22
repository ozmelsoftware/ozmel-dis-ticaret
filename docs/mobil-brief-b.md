# Claude Code brief — Mobil Bölüm B: sıkışık ekranlar

Doğrudan `krc-port`. Tempo: **düşük risk**. Her adım ayrı commit, sonunda push ve tek rapor.
Her CSS commit'inde `app.css?v` artır. **900 px üstünde hiçbir görünüm değişmez.**

Şikâyet (Oytun, telefonda): ekranlar çok sıkışık, tablolar ve kutular birbirine girmiş.
İki kök sebep var, ikisi de ortak CSS'te. Önce onlar, sonra sayfaya özel satır içi stiller.

---

## B1 — Tablolar: hücreler kırılıyor, tablo kaymıyor

**Sebep:** `.table { width: 100% }` ve `.table td` metni satır satır kırıyor. Tablo yana taşmak
yerine 360 px'e sıkışıyor; her hücre 3–4 satıra bölünüyor. `.table-wrap`'teki `overflow-x: auto`
hiç devreye girmiyor çünkü tablo hiç taşmıyor.

**Düzeltme (≤ 900 px):**
- `.table td { white-space: nowrap; }` → tablo doğal genişliğinde kalır, kendi kutusunda kayar.
- İstisna sınıfı: `.table td.wrap { white-space: normal; min-width: 220px; }` — uzun serbest metin
  kolonları için (açıklama, not, tanım). `table.js` `col.className` ile uygulanır. Hangi
  modüllerin hangi kolonlarına verdiğini raporda listele; tahmin edemediğin yerde verme.

Commit: `Mobil B1: tablolar telefonda kırılmadan kaysın`

## B2 — Çok sütunlu özet ve KPI ızgaraları (≤ 600 px)

- **2 sütun:** `.pano-kpis`, `.uo-kpis`, `.gkr-fo-meta`, `.ss-kpis`, `.stok-stage-nums`
- **1 sütun:** `.ss-r-info`, `.uo-frow`, `.char-block .char-body`
- **`.pano-week` (7 gün):** sütun sayısını bozma; kendi kutusunda yatay kaysın
  (gün başına en az ~130 px). Haftanın şekli korunsun.
- `.kpi-value` 34 px → 26 px.
- `.module-head` ve `.panel-head`: `flex-wrap: wrap`. Başlık bir satırda, düğmeler altta.
- Zaten uygun, dokunma: `.kpis` (auto-fit), `.gb-kpis` ve `.gt-kpis` (1100 px'te 2 sütun).

Commit: `Mobil B2: özet ızgaraları ve başlıklar`

## B3 — Yan panel + içerik bölmeleri (≤ 900 px → tek sütun)

`.rt-body` (Rotalar), `.stok-wip`, `.kk-grid`, `.gkr-fo-bottom`. Sıra: üstte liste/yan panel,
altında içerik. Zaten uygun: `.split`, `.gb-mrp`, `.gt-board`.

## B4 — Sabit px sütunlu satırlar (≤ 600 px)

`.load-row`, `.gb-bn-row`, `.gb-risk-row`, `.meas-detail .mrow`, `.cap-mstat-row`, `.q-row`,
`.tree-head`/`.tree-row`, `.gt-dist-row`.

Hedef: metin üst üste binmesin, satır taşmasın. Etiket sütunu esnesin (`minmax(0, 1fr)`),
sabit sütunlar küçülsün. Dört sütunlu satırlar gerekirse iki satıra kırılsın. Her sınıf için
ne yaptığını raporda tek satırla yaz.

Commit (B3 + B4): `Mobil B3–B4: bölmeler ve sabit sütunlu satırlar`

## B5 — Modüllerdeki satır içi stiller

Satır içi `style="…"` medya sorgusuyla ezilemez (`!important` dışında). Bu yüzden önce sınıfa
taşı, mobil kuralı sınıfa yaz. Masaüstü değerleri birebir aynı kalsın.

- `workOrders.js:326` — `280px minmax(520px, 1fr)`. **Yüksek öncelik:** telefonda en az ~800 px
  istiyor. ≤ 900 px tek sütun: sipariş listesi üstte, iş emirleri altta.
- `production.js:200` — `minmax(340px, 1fr)` → `minmax(min(340px, 100%), 1fr)` (sınıf gerekmez).
- `production.js:252` — `repeat(3, …)` → ≤ 600 px tek sütun.
- `orders.js:300/424` — `.uo-modal` sabit 720/640 px → `max-width: 100%`.
- `dashboard.js:207`, `salesReports.js:145` — 336 px içerik genişliğine sığıyor mu bak;
  sığmıyorsa sabit px'leri küçült, sığıyorsa dokunma ve raporda "sığıyor" yaz.

Commit: `Mobil B5: modüllerdeki satır içi düzenler`

---

## Dokunma

- 900 px üstündeki görünüm
- `.gkr-table`, `.ss-table`, `.gb-table` — kendi kaydırma kutuları zaten var
- API, migration, ETL

## Doğrulama

- CI yeşil. Rapor: her commit için `git show --stat`, değişen her sınıf için tek satır, `td.wrap`
  verilen kolonların listesi.
- Oytun'un testi: telefon ya da DevTools cihaz modu (375 px ve 390 px). İş Emirleri, Stok Durumu,
  Üretim Panosu, Rotalar, Üretim Girişi, Satış Raporları, Ürün Ağaçları öncelikli.
  Ölçüt: **sayfanın tamamı yana kaymıyor, metin üst üste binmiyor, tablolar kendi içinde kayıyor.**
