# Claude Code brief — Yeni sol menü (iç içe gruplar)

Dal: `menu` (`krc-port`'tan açıldı). Canlıya çıkış bitene kadar `krc-port`'a **birleştirme**.
Kaynak karar: Oytun, 22 Ekim. Bu bir v2 kabuk değişikliği; referans index.html'deki menüyü
taklit etmiyor, Oytun'un yapısını uyguluyor.

Değişen yer: `public/index.html` (GROUPS, renderNav, renderCrumb, route), `public/js/core/i18n.js`,
`public/css/app.css`. **Hiçbir modül dosyası değişmez, hiçbir sayfa silinmez.**

---

## Hedef menü (sıra ve etiketler birebir)

```
1. Kalite
     Günlük Kalite Raporları          gunluk-kalite
2. Üretim
     Üretim Planlama                  (alt başlık)
       Üretim Planı                   machine-plans
       İş Emirleri                    work-orders
       Üretim Girişi                  production
       Üretim Siparişleri             orders
     Üretim Analiz ve Raporlama       (alt başlık)
       Kapasite Analizi               kapasite-analizi
       Üretim Raporu                  uretim-raporu
       Üretim Panosu                  uretim-panosu
       Verimlilik                     verimlilik
       Üretim Projeksiyonu            uretim-projeksiyonu  (PASİF — "Yakında"; sayfa yok)
3. Ürün Yönetimi
     Rotalar                          routes
     İş Merkezi ve Operasyonlar       sekmeli: work-centers | operations
     Kapasite Yönetimi                capacities
     Ürün Ağaçları                    product-trees
     Kod Tanımları                    product-codes
4. Satış
     Satış Siparişleri                satis-siparisleri
     Satış Raporları                  sales
5. Satın Alma
     Satın Alma İstekleri             purchase-requests
     Satın Alma Girişleri             purchase-receipts
     Tedarikçi & Site                 sites
6. Stok Durumu                        stok        (grup değil, doğrudan bağlantı)
7. Yönetim
     Görev Takibi                     tasks
     Kullanıcı Yönetimi               users
     Operatörler                      operators
```

**Menüde görünmeyen ama adresle açılmaya devam eden sayfalar** (silinmez, kayıtta kalır):
`dashboard`, `kalite-kontrol`, `first-off-points`, `hourly-points`, `working-hours`,
`terms`, `downtime-reasons`.

Dosya/fonksiyon adları bugünkü `GROUPS` içindekilerin aynısı; yalnız yerleri değişiyor.

---

## Adım 1 — Menü ağacı, açılır-kapanır gruplar, gizli sayfalar, üst şerit

**Kayıt yapısı:** `GROUPS` düz listesi yerine ağaç. Öneri (birebir şart değil, sade kalsın):

```js
// Öğe: [key, dosya, fn]  ·  Sekmeli öğe: { key, tabs: [[key, dosya, fn], ...] }
// Grup: { group, items }  ·  Alt gruplu: { group, sub: [{ group, items }, ...] }
// Tekil bağlantı: { item: [key, dosya, fn] }
const MENU = [ /* yukarıdaki yapı */ ];
// Menüde görünmez, adresle açılır — silinmedi (Oytun kararı, 22 Ekim)
const HIDDEN = [ /* 7 sayfa */ ];
```

`BY_KEY` bu ikisinden üretilir. Her kayıt kendi yolunu (`path`: grup anahtarları dizisi) taşır.

**Menü çizimi:**
- 1. seviye gruplar tıklanınca açılıp kapanır. Başlık bir `<button>`, `aria-expanded` ile;
  yanında ▸ / ▾.
- 2. seviye (Üretim'in iki alt başlığı) **kapanmaz**, sadece girintili alt başlık.
- Açık gruplar `localStorage`'da (`navOpen`) tutulur. İlk açılışta hepsi açık.
  Grup açma kuralı (Adım 1c): `renderNav` **yalnız kayıtlı durumu** kullanır; `route()`
  gidilen sayfanın üst grubu kapalı kaydedilmişse onu açık olarak kaydeder. Böylece sayfaya
  gelince grup açılır ama kullanıcı başlığa tıklayıp **tekrar kapatabilir** (eski "her zaman
  açık zorla" kuralı bunu engelliyordu).
- Gizli sayfalar menüde hiç çizilmez. Gizli bir sayfadayken hiçbir öğe vurgulanmaz.

**Pasif öğe (Üretim Projeksiyonu — Adım 1b):** Üretim Analiz ve Raporlama'nın son öğesi.
Kayıtta `{ key: 'uretim-projeksiyonu', soon: true }`. Tıklanamaz `<span>` (bağlantı değil,
`aria-disabled="true"`), yanında küçük mono **"Yakında"** rozeti (`nav.soon`). `BY_KEY`'e
**girmez** → router tanımaz: `#uretim-projeksiyonu` elle yazılırsa ilk sayfaya düşer.
Projeksiyon dalı sayfayı ekleyince bu kaydı `[key, dosya, fn]` yapacak, menüde başka hiçbir
yere dokunmayacak.

**Üst şerit (crumb):** yol + sayfa adı.
- `Üretim / Üretim Planlama / İş Emirleri`
- `Satın Alma / Tedarikçi & Site`
- `Stok Durumu`
- Gizli sayfada yalnız sayfa adı (ör. `Genel Bakış`)

**Varsayılan sayfa:** Boş ya da bilinmeyen hash → menünün **ilk öğesi** (`gunluk-kalite`).
Bugünkü `'work-centers'` sabit yedeği (`parseHash` ve `route` içinde iki yer) kaldırılır.
Bilinmeyen adres (Adım 1c): `route()` içinde anahtar `BY_KEY`'de yoksa önce
`history.replaceState(null, '', '#' + FIRST_KEY)` ile adres ilk sayfaya düzeltilir, sonra
devam edilir — adres, içerik, menü vurgusu ve üst şerit hep aynı sayfayı gösterir.

**i18n (`core/i18n.js`, TR + EN birlikte; CI TR/EN dengesine bakıyor):**

| Anahtar | TR | EN |
|---|---|---|
| `group.quality` | Kalite | Quality |
| `group.production` | Üretim | Production (var, aynen kalır) |
| `group.productionPlanning` | Üretim Planlama | Production Planning |
| `group.productionAnalysis` | Üretim Analiz ve Raporlama | Production Analysis & Reporting |
| `group.productManagement` | Ürün Yönetimi | Product Management |
| `group.sales` | Satış | Sales (var, aynen kalır) |
| `group.purchasing` | Satın Alma | Purchasing |
| `group.admin` | Yönetim | Administration (var, aynen kalır) |
| `menu.capacities` | Kapasite Yönetimi (eskisi: Kapasiteler) | Capacity Management |
| `menu.purchase-requests` | Satın Alma İstekleri (eskisi: Satınalma İstekleri) | Purchase Requests |
| `menu.purchase-receipts` | Satın Alma Girişleri (eskisi: Satınalma Girişleri) | Purchase Receipts |
| `menu.uretim-projeksiyonu` | Üretim Projeksiyonu | Production Projection |
| `nav.soon` | Yakında | Soon |

- Bu değişiklikle kullanılmaz hale gelen grup anahtarlarını (`group.general`,
  `group.supplierQuality`, `group.purchasingStock`, `group.definitions`) TR ve EN'den sil.
  Silmeden önce `grep` ile başka yerde kullanılmadığını doğrula (bugün yalnız kabukta).
- Diğer `menu.*` etiketlerine dokunma. Global arama ve modül başlıkları onları kullanıyor.

**CSS (`app.css`):** Grup başlığı butonu (mevcut `.nav-group` görünümünü koru, tıklanabilir
yap), 2. seviye alt başlık (girintili, daha soluk), 2. seviye altındaki bağlantılarda ek girinti.
Pasif öğe (`.disabled`, soluk, tıklanamaz) + küçük mono `.nav-soon` rozeti (Adım 1b). Mevcut
renk ve token'lar dışına çıkma. `index.html`'de `app.css?v=70` → `v=71` (Adım 1), → `v=72` (1b).

**Commit:** `Menü Adım 1: iç içe gruplar, açılır-kapanır menü, gizli sayfalar`. **Dur, raporla.**
Ek commit'ler: `Menü Adım 1b: Üretim Projeksiyonu pasif öğe`;
`Menü Adım 1c: Satın Alma etiketleri, grup açma kuralı, bilinmeyen adres`.

---

## Adım 2 — "İş Merkezi ve Operasyonlar" sekmeleri

Yeni modül dosyası **yok**. Sekmeleri kabuk çizer:

- Menü öğesi `#work-centers`'a gider. Bulunulan anahtar `work-centers` **ya da** `operations`
  ise bu menü öğesi vurgulanır.
- Bu iki sayfadan birindeyken kabuk, içeriğin üstüne iki sekmelik bir şerit çizer:
  **İş Merkezleri** (`#work-centers`) · **Operasyonlar** (`#operations`). Sekmeler düz
  `<a href>`; aktif olan vurgulu. Modül, şeridin altındaki ayrı bir kapsayıcıya çizilir
  (`content` içinde iki çocuk: şerit + modül alanı); modüle o alt kapsayıcı verilir.
- Sekme etiketleri mevcut `menu.work-centers` / `menu.operations` anahtarlarıyla.
  Yeni anahtar: `menu.work-centers-operations` → TR "İş Merkezi ve Operasyonlar",
  EN "Work Centers & Operations".
- Üst şerit: `Ürün Yönetimi / İş Merkezi ve Operasyonlar`.

**Bunlar bozulmamalı** (eski adresler aynen çalışır, bu yüzden yeni anahtar açmıyoruz):
- Global arama: `#work-centers?id=…` ve `#operations?id=…` sonuçları kaydı odaklayarak açar.
- `routes.js` drawer'ındaki "İş Merkezleri" bağlantısı (`#work-centers`).

**Commit:** `Menü Adım 2: İş Merkezi ve Operasyonlar sekmeleri`. **Dur, raporla.**

---

## Dokunma

- Modül dosyaları (`public/js/modules/*`), API, migration'lar
- Global arama (`core/search.js`)
- Yetki: Yönetim grubu şimdilik herkese görünür. Rol/yetki ayrı bir iş (`admin` rolü + sunucu
  kontrolü + menüde gizleme birlikte). Bu dalda yok.
- Projeksiyon **sayfası/modülü**: projeksiyon dalı ekleyecek. Menüdeki pasif öğe (Adım 1b)
  hazır; o dal yalnız kaydı `[key, dosya, fn]` yapıp `soon` bayrağını kaldıracak.

## Doğrulama

Her adımda: CI yeşil (`node --check`, `php -l`, i18n dengesi). Rapor: `git show --stat HEAD`
ve tam diff.

**Tarayıcı testi** (dal canlıya çıkıştan sonra `krc-port`'a alınıp staging'de yapılacak;
`node --check` çalışma anı hatalarını yakalamıyor — İş Emirleri TDZ hatası dersi):

1. Menü yukarıdaki listeyle **sıra ve etiket olarak birebir** aynı; Üretim Projeksiyonu pasif
   ("Yakında", tıklanamaz).
2. Gruplar açılıp kapanıyor; sayfa yenilenince durum korunuyor; bulunulan sayfaya gelince grubu
   açılıyor **ama kapatılabiliyor** (Adım 1c). Bilinmeyen adres ilk sayfaya düzeliyor.
3. Yedi gizli sayfa adresle açılıyor (`#dashboard` … `#downtime-reasons`); menüde vurgu yok;
   üst şeritte yalnız sayfa adı.
4. `#work-centers` ve `#operations`: menüde "İş Merkezi ve Operasyonlar" vurgulu, sekmeler
   geçiş yapıyor.
5. Global arama → bir iş merkezi sonucu → kayıt odaklı açılıyor. Rotalar drawer'ındaki
   "İş Merkezleri" bağlantısı çalışıyor.
6. Boş adres (`staging.ozmel.com/`) → Günlük Kalite Raporları açılıyor.
7. EN'e geçince menü ve üst şerit İngilizce.
8. Üretim altındaki bir sayfada üst şerit üç seviyeli.
