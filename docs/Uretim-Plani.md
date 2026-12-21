# Üretim Planı (Haftalık Makine Planlama) — uygulama notu

Ekranın tasarım kaynağı (21.12.2026'dan beri): Claude Design tuvali `UretimPlani.dc.html` / `Mobil-UretimPlani.dc.html` (bkz. `docs/yeni-tasarim-brief.md`). Önceki kaynak `Uretim-Plani-v2.dc.html` idi (v78 `viewUretimPlani()` yapısı). Hesap kuralları (aşağıda) değişmedi; yalnız görünüm ve düzenleme biçimi (hücre içi seçim yerine plan paneli) değişti.

Not: `Uretim-Plani.dc.html` bu ekranın ilk (salt okunur doluluk ızgarası) denemesidir, geçerli tasarım v2'dir.

## Ne yapar

Planlamacı, hangi makinenin hangi gün hangi işe çalışacağını belirler. **Gözlem ve planlama aracıdır** — iş emri açmayı tetiklemez, Kapasite ve İş Emirleri modüllerinden bağımsız çalışır. Kapasite kayıtları yalnızca hedef adedin ön dolmasında kullanılır.

## Veri

Kayıt birimi: `machine_plan` — bir **(tarih, iş merkezi)** çifti için tek satır.

```json
{
  "id": 4412,
  "date": "2026-09-02",
  "work_center": "Upcut Saw 1",
  "product": "221173",
  "work_order_id": 8814,
  "target_qty": 3360,
  "note": ""
}
```

- `(date, work_center)` **tekildir**; aynı makineye aynı gün ikinci kayıt açılmaz, var olan güncellenir.
- `work_order_id` boş olabilir → "plansız ürün" planı.
- Seçim temizlenirse (`—`) kayıt **silinir**, boş `product` ile tutulmaz.
- Makine listesi rotalardan gelir (`routes.work_center` distinct). Rota tanımlı makine yoksa ekran boş hal gösterir: "Rota tanımlı makine yok / Önce Rotalar modülünden ürün rotası ekleyin."

Hücre seçenekleri iki gruptur:

| Grup | Kaynak |
| --- | --- |
| Açık İş Emirleri | O makineye ait, `durum = Aktif` ve `kalan > 0` iş emirleri. Etiket: `IE-8814 — 221173 (3.360 kalan)` |
| Ürün (plansız) | O makinenin rotasında geçen ürün kodları, alfabetik |

## Hedef adet

- İş emri seçildiğinde `target_qty`, o **ürün + makine + operasyon** için tanımlı kapasite kaydından otomatik gelir. Kapasite kaydı yoksa alan boş kalır ve elle girilir.
- Plansız üründe hedef her zaman elle girilir.
- Girilen hedef kapasitenin üstündeyse: alan `2px solid var(--color-danger)` + `--color-danger-fill`, altında `kapasite 20.000` notu. **Kayıt engellenmez** — plan yazılır, yalnızca uyarılır. Metin sebebi ve çıkışı söyler (kapasiteyi güncelle ya da işi iki güne böl).
- Sayı biçimi `toLocaleString("tr-TR")`; miktar alanları `IBM Plex Mono`, sağa hizalı.

## Yerleşim (yeni tasarım, 21.12.2026 — `UretimPlani.dc.html`)

1. **Başlık** — "Üretim Planı" + tek cümle açıklama; sağda gruplama seçimi (`Makineye göre` / `Operasyona göre`).
2. **Süreç şeridi** — Satış Siparişi → Üretim Siparişi → İş Emri → **Üretim Planı** → Üretim Girişi → Sevk.
3. **Hafta şeridi** — ‹ tarih aralığı (ör. "14 – 20 Aralık 2026") ›; bu haftaysa "Bu hafta" rozeti, değilse
   "Bu haftaya dön"; sağda "Sadece bu hafta işi olan makineler (n / toplam)".
4. **Izgara** — `Makine` (200px, yatay kaydırmada sabit) + 7 gün. Gün başlığı "Pzt 14.12", bugün "· bugün";
   bugün kolonu açık lacivert, Cmt-Paz gri. Altta **Gün toplamı** satırı: o gün planı olan makinelerin hedef
   toplamı + makine sayısı (hedefi boş plan toplama 0 girer, makine sayısına girer).
5. **Hücre** — plan varsa kart: ürün kodu, adet, iş emri no (tam no ipucunda); kapasite aşımında kırmızı kenar
   + `kapasite 2.000`. Plan yoksa "+" düğmesi. Karta ya da "+"ya tıklayınca hücrenin altında **plan paneli**
   açılır: başlık "Çar 16.12 · makine", `İş emri` seçimi (Açık İş Emirleri / Ürün (plansız) grupları), `Adet`
   ve altında "Makinenin günlük kapasitesi: n adet"; düğmeler `Vazgeç` + `Plana ekle` (doluysa `Kaydet` ve
   `Plandan çıkar`). Esc ya da dışarı tıklama kapatır.
6. **Haftalık toplamlar** — katlanır kutu; içinde üç tablo (İş Merkezi / Operasyon / Ürün bazlı, 7 gün +
   `Hafta Toplamı`). Açık/kapalı durumu kullanıcı başına saklanır.
7. **Bu ekran nasıl okunur?** — renk anahtarı (plan kartı, +, bugün, hafta sonu, kapasite aşımı), adet kuralı,
   Üretim Girişi bağlantısı.

Telefonda (≤600px) ızgara yerine gün seçici (7 düğme) ve seçili günün makine listesi çıkar; satırda kart ya
da "+", en altta gün toplamı. Panel aynıdır.

Gruplama operasyona alındığında: operasyon başlık satırı (aç/kapa düğmesi, "Cutting · 2 makine"; ad büyük
harfe çevrilmez), makine adı girintili ve ad altındaki operasyon satırı kaldırılır. Grup açık/kapalı durumu
kullanıcı başına saklanır.

Operasyon sırası sabit önceliktedir: `Cutting → Countersink → Marking → Pressing → Packaging`, kalanlar alfabetik.

## Tarih hesabı

Hafta **yerel** tarihe göre hesaplanır; `toISOString()` kullanılmaz (pozitif saat diliminde gece yarısı bir gün geriye kayar). Hafta başı Pazartesi. Bugün kolonu yerel tarihle karşılaştırılır.

## Durum halleri

| Hal | Gösterim |
| --- | --- |
| Yükleniyor | Izgara başlıkları basılır, satırlarda iskelet hücreler; kolon genişlikleri gerçek satırla aynı — tablo zıplamaz. |
| Makine yok | Panel içinde boş hal: başlık + tek satır açıklama + "Rotalar'a git" düğmesi. |
| Plan yok (hafta boş) | Izgara dolu basılır (her hücre `—`), özet tabloları "Henüz plan girilmedi." satırını gösterir. |
| Hata | Panelin içine `--color-danger-fill` şerit: ne olduğu, saat, "Tekrar dene". Diğer paneller etkilenmez. |
| Kapasite üstü | Hücrede kırmızı alan + not; kayıt yine yazılır. |

HTTP durum kodu (409, 422, 500) arayüzde görünmez; kullanıcıya Türkçe açıklama yazılır, teknik ayrıntı konsola gider.

## Yetki

Salt okuma yetkisinde kartlar düğme değildir, "+" düğmeleri ve plan paneli yoktur; açıklama cümlesi "Salt okuma yetkiniz var; planı değiştiremezsiniz." der. Hafta gezinme, gruplama, gün seçici ve toplamlar çalışır.

## Çakışma

Aynı hücreyi iki kişi düzenlerse sunucu reddeder ve mesaj şudur: "Bu kayıt siz açtıktan sonra başkası tarafından değiştirildi." Uyarıda değiştiren kişi ve saat yazar, iki çıkış sunulur: **Farkları göster** ve **Yeniden yükle**. Kopya olarak kaydetme yoktur — `(date, work_center)` tekil kısıtı ikinci kaydı kabul etmez.

## Kaçınılacaklar

- Hücrede iş emri numarasını gizleyip yalnız ürün kodu göstermek — seçim iş emrinin kendisidir; panelde etiket `221173 · İE-SP-2026-50505-3 (kalan 500)` biçimindedir.
- Üç özet tablosunu tek anahtara indirmek (v78 üçünü alt alta gösterir; planlamacı üçünü birlikte okur).
- Kapasite aşımında kaydı engellemek.
- Aynı makine-güne ikinci plan satırı yazmak.
- Makine, ürün ve operasyon adlarını çevirmek veya kısaltmak — sunucudan geldiği gibi basılır.
