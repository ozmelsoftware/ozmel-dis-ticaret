# Claude Code brief — Yönetim Raporu (e-posta + WhatsApp)

Branch: **`mel-yonetim-raporu`** (`krc-port`'tan). İstek: Oytun, 17 Aralık.

Üst yönetime gün sonu raporu: tek ekranda üç bölüm, bir düğmeyle (ve her gün otomatik)
belirlenen kişilere e-posta; WhatsApp için hazır metinli paylaş düğmesi.

## Kararlar (Oytun, 17 Aralık)

| Soru | Karar |
|---|---|
| Kanal | **E-posta** (sunucudan) + **WhatsApp paylaş düğmesi** (wa.me; ücretsiz, "Gönder"e kullanıcı basar). WhatsApp Business API YOK. |
| Zamanlama | Düğme **+ her gün otomatik** (sunucuda zamanlanmış görev: `php tools/rapor_gonder.php`). |
| E-posta içeriği | **Kısa özet + link.** Detay programda (şifreli). Link girişten sonra doğrudan rapora gider. |
| Alıcılar | **Programdan yönetilir**: ad, e-posta, telefon, kanal (e-posta / WhatsApp), hangi bölümler. |

Neden "özet + link": veri hassas (iletilen ek kontrolden çıkar), link her zaman günceli
ya da seçilen günün gün sonunu gösterir; özet sayesinde giriş yapmadan ana rakamlar görülür.

## Rapor bölümleri (ekran: `#yonetim-raporu?gun=YYYY-MM-DD&bolum=…`)

1. **Günlük Üretim** (`bolum=uretim`) — o gün planlanan iş emirleri (Haftalık Plan): makine,
   operasyon, ürün, günlük hedef, **Sabah** ve **Öğleden Sonra** girişleri, gün toplamı;
   iş emrinin toplam üretileni / hedefi, **%** ve **kalan adet**. Üstte özet kutuları.
2. **Sipariş İlerleme** (`bolum=siparis`) — Satış Raporları panosunun küçük hâli: açık satış
   siparişleri (üretimi bitmemiş, sevk edilmemiş), teslim tarihine göre; genel % (tamamlanan
   adım / adım — panoyla aynı) + her operasyon için küçük ikon (✓ bitti, ◐ sürüyor, ○ başlamadı)
   ve %. Geciken siparişler işaretli.
3. **Stok Durumu** (`bolum=stok`) — Stok ekranıyla **aynı hesap** (`core/stokModel.js`):
   Hammadde, Satınalınan Malzeme, Yarı Mamül ayrı tablolar. Gün sonu = seçilen günün sonuna
   kadarki üretim, giriş ve sayım düzeltmeleri.

Gün seçilebilir: geçmiş günün gün sonu da görülür.

**Tüm Rapor** (`bolum=tum`, varsayılan; 17 Aralık güncellemesi): üç bölüm tek sayfada alt alta.
`goster=u,s,k` alıcının seçtiği bölümleri süzer (u üretim, s sipariş, k stok).

**WhatsApp (17 Aralık, Oytun):** mesaj yalnız başlık + o günün Tüm Rapor linki; linke tıklayan
giriş yapar ve doğrudan o günün raporunu görür. Girişsiz (gizli/süreli) link istenmedi.

## E-posta özeti (sunucu, PHP)

Sunucu stok hesabını yapmaz (hesap FE'de, tek kopya kalsın). E-postada:
- Üretim: planlanan iş emri sayısı, günlük hedef toplamı, sabah / öğleden sonra / toplam giriş,
  hedefe göre %, en çok geride kalan 5 iş emri.
- Siparişler: açık sipariş sayısı, ortalama %, geciken sayısı, teslim tarihi en yakın 8 sipariş ve %'leri.
- Stok: "Stok durumu linkte" (rakam yok — yukarıdaki karar).
- Her bölümün altında doğrudan o bölüme giden link. Alıcının seçtiği bölümler gönderilir.

WhatsApp metni FE'de üretilir: başlık + Tüm Rapor linki (alıcının bölümleriyle).
E-postada bölüm linklerine ek olarak "Günün raporunun tamamı" linki.

## Şema (yüksek risk — gözden geçirin)

`055_management_report.sql`:
- `report_recipients`: ad, e-posta, telefon, `via_email`, `via_whatsapp`, `rep_production`,
  `rep_orders`, `rep_stock`, `is_active`, not.
- `report_dispatches`: gönderim günlüğü (zaman, rapor günü, tetik `manuel`/`otomatik`,
  alıcı, adres, durum `gönderildi`/`hata`, hata metni). Otomatik gönderimin çalıştığı buradan görülür.

## Sunucu ayarı (`config.php`, gitignore'da — elle)

```php
'app_url' => 'https://staging.ozmel.com/',   // linklerin kökü
'mail' => [
  'host' => 'mail.ozmel.com', 'port' => 587, 'secure' => 'tls',   // 'ssl' (465) | 'tls' | ''
  'user' => 'rapor@ozmel.com', 'pass' => '…',
  'from' => 'rapor@ozmel.com', 'from_name' => 'Özmel Rapor',
],
```
`mail` yoksa gönderim 503 + açıklama döner (ekranda "e-posta ayarı yapılmamış"). Bağımlılık
yok (composer yok): küçük bir SMTP istemcisi (`src/Core/Mailer.php`, STARTTLS/SSL, AUTH LOGIN).

Otomatik gönderim: Plesk → Zamanlanmış Görevler → her gün 18:00
`php /…/httpdocs/test/tools/rapor_gonder.php` (`--date=YYYY-MM-DD`, `--dry-run` destekli).

## Giriş sonrası rapora yönlendirme

`toLogin()` mevcut adresi (hash) saklar; giriş ekranı başarılı girişten sonra oraya döner.
Böylece maildeki link → giriş → doğrudan rapor.

## Adımlar

| # | İş | Risk |
|---|---|---|
| 1 | Stok hesabı ortak modele (`core/stokModel.js`) — davranış aynı, altın değerlerle doğrulandı | düşük |
| 2 | Migration 055 | yüksek |
| 3 | BE: alıcılar CRUD, gönderim günlüğü, özet + gönder ucu, Mailer, CLI | yüksek |
| 4 | FE: Yönetim Raporu ekranı (3 bölüm + Gönder/Alıcılar), menü, i18n | düşük |
| 5 | Girişten sonra hedef sayfaya dönüş | düşük |

## Kapsam dışı / riskler

- **Rol yok:** v2'de tüm kullanıcılar `editor`. Yöneticilere açılacak hesaplar her şeyi
  düzenleyebilir. Salt-okuma rolü ayrı iş.
- WhatsApp otomatik gönderim (Business API) yok; paylaş düğmesi telefonda/bilgisayarda
  WhatsApp'ı açar, "Gönder"e kullanıcı basar.
- E-postada stok rakamı yok (sunucuda stok hesabı yok).
