# Ozmel — Üretim ve Tedarikçi Kalite Takip Sistemi

Özmel Dış Ticaret için geliştirilen katmanlı web uygulaması. Eski tek-dosya
sürümün (v1, tarayıcı `localStorage`) yerini alır.

Kimlik doğrulama `public/login.php` / `public/logout.php` üzerinden, ortak
`users` + `sessions` tabloları ile. İki rol var: `editor` (yazar) ve `viewer`
(salt okur — tablolarda düzenle/sil kapalı). Oturum düşerse (API 401) uygulama
giriş ekranına döner.

**Spesifikasyon:** Melih'in gönderdiği en son `index.html`. v2 ekranları o
dosyadaki davranışla birebir çalışmalı (bkz. [Referans](#referans-spesifikasyon)).

---

## Ortamlar

| Ortam | Adres | Dal | Klasör | Veritabanı |
|---|---|---|---|---|
| Staging | `staging.ozmel.com` | `krc-port` | `httpdocs/test` | `ozmel_test` |
| Üretim | `ozmel.com` | `main` | `httpdocs/prod` | `ozmel_db` |

Dağıtım Plesk Git ile otomatik. Geliştirme `krc-port`'ta yapılır, staging'de
doğrulanır, `main`'e birleştirilip üretime alınır. Ayrıntı:
`docs/calisma-duzeni.md`.

Migration'lar **staging'de** dağıtımla otomatik çalışır: Plesk → Git → "Ek
dağıtım eylemleri"nde `php tools/migrate.php` var. Araç yalnız en son kayıtlı
sürümden sonraki dosyaları uygular, hata olursa durur (Plesk dağıtım günlüğünde
görünür). **Üretimde (`ozmel_db`) otomatik çalışmaz** — araç orada kendini
atlar; üretime alırken yeni migration'ları önce veritabanı yedeği alıp elle
uygula (ya da bilinçli olarak `php tools/migrate.php --uretim`). Lokal:
`php tools/migrate.php` (`--kuru` yalnız listeler).

`config.php` ve `data/` klasörü `.gitignore`'dadır — her ortamda elle
oluşturulur.

---

## Mimari

```
FE (veri tutmaz)  ->  Controller  ->  Repository  ->  DB
                       yetki          SQL (tek yer)
                       doğrulama      tenant filtresi
                       DTO dönüşüm    eşzamanlılık kontrolü
```

Frontend saf ES modülleri — derleme adımı yok. `public/js/core/` ortak
altyapı, `public/js/modules/` ekranlar.

### Ortak frontend katmanı

`core/`'da karşılığı olan bir hesap ya da bileşen ekranda yeniden yazılmaz.

| Dosya | İş |
|---|---|
| `core/api.js` | HTTP sarmalayıcı, `listAll()` sayfalama, hata türleri (422/409/403) |
| `core/store.js` | Oturum içi önbellek, yazma sonrası geçersiz kılma |
| `core/session.js` | Jeton yoksa ya da 401 gelirse giriş ekranına dönüş |
| `core/i18n.js` | TR/EN sözlük, canlı dil değişimi |
| `core/table.js` | Sıralanabilir tablo, arama, sayfalama |
| `core/drawer.js` | Form paneli, optimistic locking |
| `core/fkselect.js` | Aramalı FK seçici (tekli / çoklu) |
| `core/lookups.js` | FK kaynak listeleri, id → ad/kod haritası |
| `core/states.js` | Yükleniyor, boş liste, hata, çakışma, onay diyaloğu |
| `core/toast.js` | Kaydetme bildirimi, satır vurgusu |
| `core/taglist.js` | Serbest metin çoklu giriş (rota varyantı, ölçüm değeri) |
| `core/collapsible.js` | Katlanabilir panel (durum `localStorage`'da) |
| `core/search.js` | Global arama paleti (`Cmd/Ctrl+K`, `/`) |
| `core/eta.js` | Tahmini bitiş (makine planı > son 7 üretim ortalaması) |
| `core/capacity.js` | Kapasite ve duruş süresi (mola düşülmüş) |
| `core/capacityAnalysis.js` | Kapasite Analizi hesapları (Projeksiyon da kullanır) |
| `core/bottleneck.js` | Darboğaz tespiti, kapasite veri uyarıları |
| `core/projection.js` | Üretim Projeksiyonu hesabı |
| `core/bom.js` | Ürün ağacı verim ve hammadde ihtiyacı (Stok kullanır) |
| `core/report.js` | Dönem şeridi, eşik renkleri, KPI kartı |
| `core/format.js` | tr-TR sayı, süre, tarih biçimi |
| `core/phone.js` | TR telefon biçimi (DB'de yalnız rakam) |

---

## Kurulum (yeni ortam)

Lokal makinede adım adım kurulum: `docs/kurulum.md`.

1. Depoyu klonla, `config.php`'yi kök dizine koy:

```php
<?php
return [
    'db_host'        => 'localhost',
    'db_name'        => '...',
    'db_user'        => '...',
    'db_pass'        => '...',
    'allowed_origin' => 'https://...',
];
```

2. `users` ve `sessions` tablolarını oluştur — bunlar migration'larda **yok**,
   v1'den paylaşılan tablolar olarak tasarlanmıştı. `CREATE TABLE`
   tanımları `docs/kurulum.md`'de.

3. Migration'ları sırayla çalıştır (`000` → `050`). `000b_tenant_columns`
   atlanmamalı; sütun zaten varsa hata verir, geçilebilir. Numaralardaki
   boşluklar normal: `009` hiç yok, `046` `giris-kalite-b` dalında.

4. `data/` klasörü oluştur, Melih'in son yedek JSON'unu koy.

5. ETL çalıştır (aşağıda).

6. Belge kökünü `public/` olarak ayarla.

---

## Endpoint deseni

mod_security PUT/DELETE'i kesiyor; yazma işlemleri POST + `?op=` ile:

```
GET   api/index.php/work-centers?page=1&limit=50
GET   api/index.php/work-centers/12
POST  api/index.php/work-centers
POST  api/index.php/work-centers/12?op=guncelle
POST  api/index.php/work-centers/12?op=sil
POST  api/index.php/work-orders/batch        # toplu, transaction içinde
```

Yanıt zarfı her zaman aynı:

```json
{ "ok": true, "data": [], "meta": { "page": 1, "total": 0 }, "errors": [] }
```

---

## Modüller

Menü `public/index.html` içindeki `MENU` ağacından çizilir. Açılış sayfası
menünün ilk öğesidir.

**Kalite** — Günlük Kalite Raporları (sekmeler: Günlük Özet · First Off ·
Saatlik · Giriş Kalite)

**Üretim › Üretim Planlama** — Üretim Planı · İş Emirleri · Üretim Girişi ·
Üretim Siparişleri

**Üretim › Üretim Analiz ve Raporlama** — Kapasite Analizi · Üretim Raporu ·
Üretim Panosu · Verimlilik · Üretim Projeksiyonu

**Ürün Yönetimi** — Rotalar · İş Merkezi ve Operasyonlar (iki sekme) ·
Kapasite Yönetimi · Ürün Ağaçları · Kod Tanımları

**Satış** — Satış Siparişleri (Güncel / Sevk Edilenler) · Satış Raporları
(liste + TV panosu)

**Satın Alma** — Satın Alma İstekleri · Satın Alma Girişleri ·
Tedarikçi & Site

**Stok** — Stok Durumu

**Yönetim** — Görev Takibi · Kullanıcı Yönetimi · Operatörler

**Gizli sayfalar** (`HIDDEN` listesi) — menüde görünmez, adresle açılır
(ör. `#dashboard`): Genel Bakış · Kalite Kontrol · First-Off Noktaları ·
Saatlik Noktalar · Çalışma Saatleri · Terimler · Duruş Nedenleri

---

## Yeni modül eklerken

1. `migrations/0XX_<tablo>.sql` — numara için önce `git pull` +
   `ls migrations | tail -3`; ortak sütunlar: `id, tenant_id, legacy_id,
   created_at, updated_at, created_by, updated_by`; benzersizlik
   `UNIQUE(tenant_id, ...)`; `INSERT IGNORE INTO schema_migrations` ile kendi
   kaydını düşür
2. `src/Dto/<Ad>.php` — API sözleşmesi, camelCase ↔ snake_case sınırı
3. `src/Validator/<Ad>Validator.php`
4. `src/Repository/<Ad>Repository.php` — `table()` + `columns()` whitelist
5. `src/Controller/<Ad>Controller.php`
6. `public/api/index.php` içindeki `$routes` dizisine bir satır
7. `public/js/modules/<ad>.js`
8. `public/index.html` içindeki `MENU` ağacına kayıt (menüde görünmeyecekse
   `HIDDEN`); etiket `menu.<key>`, grup `group.<grup>` anahtarından gelir
9. `core/i18n.js`'e TR + EN anahtarlar, `docs/ceviri-sozlugu.md`'ye belgele
10. `public/index.html`'deki sürüm numarasını (`?v=`) artır — artmazsa
    tarayıcı eski dosyayı önbellekten okur

---

## Kurallar

- SQL yalnızca Repository'de; tablo adı yalnızca `table()` metodunda
- Her sorgu tenant kapsamlıdır — `BaseRepository` garanti eder
- Güncellemede istemci `updatedAt` gönderir; değişmişse 409 döner
- Kimlik DB'de üretilir, `uid()` yok
- Açılışta veri düzeltme kodu çalışmaz; düzeltmeler migration'dır
- Enum değerleri veritabanında Türkçe saklanır, gösterimde `t()` ile çevrilir
- `text-transform: uppercase` yalnızca sabit başlıklarda; veri metnine
  uygulanmaz
- Migration'lar idempotent yazılır — `information_schema` kontrolü +
  `PREPARE`/`DO 0` deseni
- Çalıştırılmış migration dosyası düzenlenmez; değişiklik yeni migration'dır
- Her ekran telefonda da kullanılabilir olmalı: 900 px altında mobil düzen,
  form alanları en az 16 px (iOS daha küçük alanda sayfayı yakınlaştırır)

---

## ETL (v1 → v2 taşıma)

`tools/etl.php` Melih'in yedek JSON'unu v2 tablolarına aktarır.

```bash
php tools/etl.php --file=data/qfw_konsol_yedek_2026-11-24.json --dry-run
php tools/etl.php --file=data/qfw_konsol_yedek_2026-11-24.json
php tools/etl.php --file=data/qfw_konsol_yedek_2026-11-24.json --reconcile   # aşağıya bak
```

Önce her zaman `--dry-run`: her şeyi tek transaction'da yapar, sonunda geri
alır; rapor "ne olurdu"yu gösterir.

SSH yoksa `tools/etl_web.php` sarmalayıcısı `public/` içine kopyalanır,
anahtarı ve `require` yolu ayarlanır, tarayıcıdan çalıştırılır:

```
etl_web.php?key=<ANAHTAR>                  # dry-run (varsayılan)
etl_web.php?key=<ANAHTAR>&live=1           # yazma modu
...&reconcile=1                            # uzlaştırma
...&file=/mutlak/yol.json                  # varsayılan: data/ içindeki ilk *.json
```

**İş bitince silinmelidir** — kalıcı bir uç nokta değildir.

### Nasıl çalışır

- Her v1 kaydının eski string id'si `legacy_id` sütununa yazılır; bellekte
  `[koleksiyon][eski_id] => yeni_id` haritası tutulur, FK'ler bundan çözülür
- Metin → FK: iş merkezi, operasyon, kişi adları ad üzerinden; ürün ve malzeme
  kod üzerinden çözülür. Referans tablolarda yoksa otomatik oluşturulur;
  `product_codes`'ta kod yoksa kayıt **atlanır** (kod uydurulamaz)
- Yeniden çalıştırılabilir: `legacy_id` varsa güncellenir, ikilenmez
- Her koleksiyon kendi `Db::transaction()`'ında; biri patlarsa öncekiler korunur
- Sonda koleksiyon başına rapor: okundu / eklendi / güncellendi / atlandı /
  oto-referans

### Uzlaştırma (`--reconcile`)

Varsayılan kapalı. Açılırsa yedekte artık olmayan kayıtları v2'den **sert
siler** (yumuşak silme yok):

- Yalnız `legacy_id` dolu ve yedekte o id'si olmayan satırlar silinir;
  `legacy_id` NULL satırlara dokunulmaz
- Yalnız bütün koleksiyonlar hatasız bittiyse çalışır
- Silinecek tablolara gelen FK'lar `CASCADE` değilse durur, hiçbir şey
  silmez. Tek istisna `machine_plans.work_order_id` (tasarım gereği
  `SET NULL`)
- Silme tek transaction; dry-run'da silinecekleri tablo bazında raporlar

Geri dönüş yolu yalnızca veritabanı yedeğidir — çalıştırmadan önce yedek al.

### Bilinen atlamalar (2026-09-09 yedeği)

- **1 terim** — `Cap Plugging` boş çeviri, doğal anahtar çakışması
- **60 kalite ölçümü** — silinmiş iki siparişe bağlı (`orderId` çözülemiyor)

### Dikkat

ETL tek yönlüdür: yedek → v2. Ters yön yok. `--reconcile` olmadan silme
yapmaz; v1'de silinen kayıt v2'de kalır. Yeni yedek aktarılırken tekil anahtar
ihlali çıkarsa eski kayıt elle temizlenir.

---

## CI

`.github/workflows/ci.yml` her push ve pull request'te çalışır:

- Tüm `src/`, `public/`, `tools/` PHP dosyalarında `php -l`
- Tüm `public/js/` dosyalarında `node --check`
- "i18n TR/EN dengesi" adımı: şu an yalnızca `i18n.js`'teki anahtar
  satırlarını sayıp yazdırır; TR ile EN'i karşılaştırmaz, hata vermez

Hata kodu açık döngüyle yakalanır — `find -exec` hata kodunu yutar, kullanma.

PHP sürümü **8.3** (sunucuyla aynı), Node **20**. Lokal sürüm farklı olabilir;
CI sunucu sürümünü kullanır.

`node --check` çalışma zamanı hatalarını (ör. TDZ) yakalamaz — ekranı
tarayıcıda açıp konsola bakmak hâlâ gerekli.

---

## Referans (spesifikasyon)

Melih'in gönderdiği `index.html` sürümleri `docs/referans/<tarih>.html` olarak
durur (gitignore'da). Yeni bir referans gelince önceki port edilen sürümle
farkı çıkarılıp brief'e yazılır (ör. `docs/referans-2026-11-24-brief.md`,
`docs/staging-v81-fark.md`); port o brief'e göre yapılır. En son port edilen
referans: **2026-11-24** (sevk takibi, açık satınalma).

---

## Belgeler

`docs/` altında:

- `CLAUDE.md` — AI asistanları için proje bağlamı, kurallar ve bu projede
  yaşanmış hatalar
- `kurulum.md` — lokal ortam kurulumu (Windows / macOS)
- `calisma-duzeni.md` — dallar, üretime alma, migration numarası, commit
- `ceviri-sozlugu.md` — tüm i18n anahtarları, modül modül
- `tutarlilik-raporu.md` — v78 referansı ile karşılaştırma (2026-09-06
  anlık görüntüsü; birçok maddesi sonradan kapandı)
- `staging-v81-fark.md` — v81 referansı ile staging farkı
- `referans-2026-11-24-brief.md` — 24 Kasım referansının port brief'i
- `*-brief.md` — her modülün geliştirme brief'i
- `Makine-Durumu.md`, `Rotalar-v2.md`, `Uretim-Plani.md` — ekran uygulama
  notları
- `ANALIZ.md` — ilk mimari analiz

Gitignore'daki klasörler: `tasarim/` (Claude Design çıktıları),
`docs/referans/` (Melih'in `index.html` sürümleri), `data/*.json` (yedekler).

---

## Bilinen eksikler

- Giriş Kalite'de "kapsadığı girişler" (bir kalite kaydının birden çok
  satınalma girişini kapsaması) yok — `giris-kalite-b` dalında yarım,
  migration `046` o dalda
- Satınalma durum takibi (Bekliyor / Kısmi / Tamamlandı) yok
- Yetki yalnız iki rol (`editor` / `viewer`); ekran bazlı yetki matrisi
  ertelendi
- Otomatik test yok — CI sadece sözdizimi kontrolü yapıyor
