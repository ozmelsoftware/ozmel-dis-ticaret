# Claude Code brief — Chevron düzeltmesi + telefon uyumu (Bölüm A)

Dal: doğrudan `krc-port` üzerinde çalışılır (Oytun kararı, 22 Ekim — ayrı `mobil` dalı
açılmaz; menü işi zaten `krc-port`'ta). Tempo: **düşük risk** — tüm adımları sırayla yap, her
adım ayrı commit, sonunda push ve tek rapor. Brief'te karşılığı olmayan bir karar gerekirse dur, sor.

Hedef: Uygulama telefon tarayıcısında (360–430 px genişlik) açılır, okunur, kullanılır.
**Sayfanın tamamı hiçbir ekranda yana kaymaz**; geniş tablolar kendi kutusunun içinde kayar.

Bölüm A = kabuk + ortak bileşenler (bütün sayfalar bundan faydalanır). Sayfaya özel düzeltmeler
Bölüm B'de, Oytun'un telefon testinden sonra.

---

## A1 — Chevron çalışmıyor (masaüstünde de)

**Sebep:** `renderNav` kapalı grubun gövdesine `hidden` veriyor, ama `.nav-group-body`
CSS'te `display: flex` taşıyor. Tarayıcının `[hidden] { display: none }` varsayılanı yazar
CSS'ine yeniliyor, gövde hiç gizlenmiyor. Ok işareti dönüyor, öğeler yerinde kalıyor.

**Düzeltme (`app.css`):** `.nav-group-body[hidden] { display: none; }`
Global `[hidden]` kuralı **ekleme**: başka ekranlardaki davranışı değiştirebilir.

Commit: `Menü: kapalı grup gövdesi gizlenmiyordu (hidden + display:flex)`

---

## A2 — Telefonda açılır-kapanır menü (≤ 900 px)

- **☰ düğmesi:** `.topbar`'ın ilk çocuğu. `aria-controls="sidebar"`, `aria-expanded`,
  `aria-label` = `t('nav.open')` (TR "Menü", EN "Menu"). Masaüstünde görünmez.
  `<aside class="sidebar">`'a `id="sidebar"` ver.
- **Yerleşim:** `.app` tek sütun. `.sidebar` sabit konumlu, sol kenarda, genişlik
  `min(280px, 85vw)`, varsayılan `transform: translateX(-100%)`, kısa geçiş animasyonu.
  `.app.nav-open .sidebar` → `translateX(0)`. Arkasında yarı saydam `.nav-backdrop`.
  Katman sırası: menü drawer ve dialog'ların **altında** kalsın (drawer backdrop z-index 50).
- **Kapanma:** ☰'ye tekrar basınca, backdrop'a dokununca, Escape ile, bir menü bağlantısına
  basınca (`hashchange`). Grup başlığına (chevron) basmak menüyü **kapatmaz**.
- **Kaydırma:** `.sidebar-nav`'a `overscroll-behavior: contain` (menü kayarken alttaki sayfa kaymasın).
- **Yükseklik:** `.app` ve `.drawer` için `height: 100vh; height: 100dvh;` (iOS Safari'de adres
  çubuğu yüzünden 100vh ekrandan taşar). `.ss-modal`'daki `100vh` hesabı da `dvh` olsun.
- Dokunma hedefi: telefonda menü bağlantıları en az 44 px yüksek.

## A3 — Üst çubuk (≤ 900 px)

- `renderCrumb` metni iki parça çizsin: `<span class="crumb-path">Üretim / Üretim Planlama / </span>`
  + `<span class="crumb-leaf">İş Emirleri</span>`. Telefonda `.crumb-path` gizli, yalnız sayfa
  adı görünür. Masaüstünde görünüm aynen kalır. (textContent ile — innerHTML'e metin koyma.)
- Dar ekranda sırayla gizle: kullanıcı adı (`.who`) → ayırıcılar (`.sep`) → avatar.
  Kalanlar: ☰, sayfa adı, arama ikonu, TR/EN, Çıkış. **360 px'te üst çubuk taşmamalı.**
- Padding/gap küçülsün (ör. `0 12px` / `8px`).

## A4 — Ortak bileşenler

- `.content` padding telefonda küçülsün (ör. `14px 12px 32px`).
- `.table-wrap { overflow-x: auto; }` — **her genişlikte** (masaüstüne zararsız). Geniş tablo
  kendi kutusunda kayar, sayfa kaymaz. `table.js` tabloyu zaten `.table-wrap` içine koyuyor.
- `.toolbar` → `flex-wrap: wrap`; ≤ 600 px'te `.toolbar .search` tam genişlik.
- `.drawer`: ≤ 600 px'te tam genişlik, gövde padding'i küçük. Kaydet/İptal görünür kalsın.
- `.dialog-backdrop` padding'i telefonda küçük.
- **Telefonda form alanları en az 16 px yazı** (`.input`, `select`, `textarea`): iOS 16 px'ten
  küçük alana dokununca sayfayı yakınlaştırıyor ve geri uzaklaştırmıyor.

Commit: `Mobil Adım A: açılır menü, üst çubuk, ortak bileşenler`.
`app.css?v` bir artır. Yeni i18n anahtarı TR + EN birlikte (`nav.open`).

---

## Dokunma

- Modül dosyalarındaki sayfaya özel düzenler (Bölüm B)
- Masaüstü görünümü: 900 px üstünde hiçbir şey değişmemeli (A1 hariç — o masaüstü hatası)
- API, migration, ETL

## Doğrulama

- CI yeşil; rapor: her commit için `git show --stat` + tam diff.
- Statik tarama raporu (Bölüm B'ye girdi): `public/js/modules` içinde sabit genişlikler
  (`min-width`/`width` ≥ 600 px, sabit `grid-template-columns`). Her biri için: hangi ekran,
  `overflow-x: auto` bir kutunun içinde mi, değil mi. **Düzeltme yapma, sadece listele.**

Oytun'un testi (dal staging'e alınınca):
1. Masaüstü: gruplar chevron ile kapanıp açılıyor, yenileyince durum korunuyor.
2. Masaüstü görünümü öncekiyle aynı (A1 dışında).
3. Telefon / Chrome DevTools cihaz modu (iPhone SE 375 px, 390 px): ☰ menüyü açıyor; bağlantıya
   basınca kapanıyor; backdrop ve Escape kapatıyor; chevron menüyü kapatmıyor.
4. Üst çubuk 360 px'te taşmıyor, sayfa adı görünüyor.
5. Bir tablo sayfasında (ör. İş Emirleri) tablo kendi içinde yana kayıyor, sayfa kaymıyor.
6. Bir drawer açılınca tam ekran, Kaydet görünür; bir form alanına dokununca iOS yakınlaşmıyor.
