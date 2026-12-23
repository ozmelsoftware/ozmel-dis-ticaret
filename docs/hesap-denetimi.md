# Hesap denetimi — 21 Aralık 2026

Tetikleyen: Yönetim Raporu (18.12) İE-SP-2026-50818-3 satırında "500 / 500" altında %17.
Bütün ekranlardaki hesaplar beş alanda okundu: üretim/iş emri, raporlar, kapasite/projeksiyon,
stok/satış/satınalma, kalite. Kod `c56ee42`. Referans: `docs/referans/2026-11-24.html`.
Hiçbir şey çalıştırılmadı. Projeksiyon çekirdeği referansla 36 siparişte birebir aynı çıktı.

**Durum:** düzeltmeler ertelendi. Önce "nasıl hesaplandı" kutuları yapıldı
(`docs/hesap-kutusu-brief.md`); kutular bugünkü formülleri anlatıyor. Düzeltme yapılınca
`public/js/core/hesapKatalog.js` metinleri de güncellenmeli.

## Kök neden (%17)

> **Düzeltildi (21 Aralık, migration 060):** `machine_plans.capacity_target` ham hedefi saklar,
> `target_quantity` = MIN(ham, iş emrinde gün başında kalan); kalan 0 ise MIN(ham, o gün üretilen).
> Plan kaydında ve üretim değişince `MachinePlanRepository::recalcTargets` yeniden hesaplar.
> Plan hedefini bölen olarak kullanan bütün ekranlar (Yönetim Raporu, Verimlilik, Üretim Raporu,
> Üretim Panosu, Üretim Girişi başlığı) böylece düzeldi; Üretim Planı'nda iş emri seçilince
> varsayılan hedef min(kapasite, kalan). Kutu metinleri güncellendi.

`%17 = Gün toplamı ÷ Günlük hedef = 500 ÷ 2.950`. Günlük hedef =
`machine_plans.target_quantity` (kapasiteden gelen ham değer) ve iş emrinde gün başında kalan
miktarla sınırlanmıyor. 18 Aralık'ta vardiya hedefine bu sınır konmuştu, plan hedefine
konmamıştı. İlgili commit `dd86045`, migration 058, `ProductionRepository::recalcTargets`.
Kural şu: hedef = MIN(kapasite, kalan); kalan 0 ise MIN(kapasite, üretilen).
Aynı ekranda Press Machine -2 satırı: hedef 2.600, kalan 534, gün 250. Ekran %10 gösteriyor,
doğrusu %47.

## Kullanıcı kararları (Oytun, 21.12)

- **Sipariş ilerlemesi** her ekranda = biten adım ÷ toplam adım.
- **Tahmini bitiş:**
  - Hız = son 7 üretim gününün günlük toplam ortalaması.
  - Kalan, iş günlerine yayılır; hafta sonu ve tatil hariç.
  - Plan bazlı tahmin üretileni düşer ve geçmiş plan günlerini saymaz.
  - Bütün ekranlar plan + kapasite girdisini kullanır.
- **Üretim Planı:** iş emri seçilince hedef = min(kapasite, kalan).
- **Olduğu gibi kalacaklar:** tek limitli tolerans (Excel "Red", ekran "uygun") ve Kapasite
  Analizi öneri yuvarlaması (50).
- **Stok kuralları:** emin değil, Melih'e sorulacak (aşağıda).

## Kesin hatalar

### Günlük hedef sınırı (kök neden ile aynı)
Bölen olarak sınırsız plan hedefini kullanan yerler:
- `src/Service/ManagementReport.php:51,57,70,79`
- `public/js/modules/verimlilik.js:70,84-87`
- `public/js/modules/uretimRaporu.js:67,92,109`. Referans Σ üretim kaydı hedefini kullanır.
  Plansız üretim paya girer ama paydaya girmez, bu yüzden %120 görülebilir.
- `public/js/modules/uretimPanosu.js:107,119-122`
- `public/js/modules/production.js:127-132`. Başlık ham toplamı kullanıyor, kartlar sınırlı
  hedefi.
- Hedef kaynağı `machinePlans.js:309`. Plan girerken hedef = min(kapasite, kalan) (karar).

### Diğer
1. **Hedefi boş plan.** İş emrinin üretimi paya giriyor, paydaya 0 → %130 (doğrusu %90).
   - Etkilenen: Yönetim Raporu, Verimlilik, Üretim Panosu.
   - Referans bu planları atlar (`:5054`, `:5310`).
2. **A/B bölünmüş adım** (`workOrders.js:106-107`). 4800/4000 + 3200/4000 = 8000/8000 ✓
   görünüyor. Doğrusu Σmin(üretilen, hedef) = 7200.
3. **Genel Bakış risk listesi** (`dashboard.js:221-224`). Bölünmüş son adımda yalnız
   `steps[0]`'a bakıyor.
4. **Tahmini bitiş girdisi** (`workOrders.js:124,590,957`, `orders.js:119`,
   `dashboard.js:223`). Plan ve kapasite verilmiyor; `_orderReport.js:55` veriyor.
5. **Üretim Girişi kart hedefi** (`production.js:226,230`). Kalan sonraki tarihleri de düşüyor.
   Kalan 0 iken ham kapasiteyi kullanıyor; BE'de min(kap, üretilen).
6. **Yönetim Raporu geçmiş gün** (`ManagementReportRepository.php:104-114`). Sipariş listesi
   bugünkü `shipped_at`/durumla geliyor; `shipped_at > gün` olanlar da açık sayılmalı.
   `created_at` ETL zamanı olduğu için açılış filtresinde kullanılamaz.
7. **İş Emirleri liste filtresi** (`workOrders.js:897-901`).
   - İptal/Tamamlandı durumundakiler "Aktif"te görünüyor.
   - Tarih filtresi plansız girişleri göstermiyor.
8. **Yuvarlama.**
   - %99,95 "%100 ✓" gösteriliyor, kalan ise 5 (`ManagementReport.php:68,98`,
     `salesReports.js:63`). `floor` kullanılmalı.
   - Fire oranı tam sayıya yuvarlanıyor (`uretimRaporu.js:116,131,148`); referans 1 ondalık.
9. **Giriş Kalite Excel.**
   - Ölçüm hücreleri boş çıkıyor (`_girisKaliteExcel.js:327`, `degerler: c.values` olmalı).
   - Şartlı Kabul "—" yazıyor (`:206`).
10. **Ondalık virgül** (`core/taglist.js:33`). Ölçümde "13,28" iki değer oluyor (13 ve 28).
    Yapıştırınca metin olarak saklanıyor.
11. **Günlük Kalite tarihi** (`gunlukKalite.js:63`). localStorage'dan geliyor; ertesi gün
    kayıtlar dünkü tarihe düşüyor.
12. **First-Off numune sırası** (`src/Dto/FirstOffRecord.php:147,190`). Boş numunede pozisyon
    kayıyor.
13. **Kapasite Analizi "Uygula"** (`kapasiteAnalizi.js:103-111`).
    - Dakika yuvarlaması kapasiteyi kaydırıyor (2000 → 1961).
    - CNC dışı satırlar kilitleniyor.
    - Öneri 0 olunca kapasite 0'a yazılabiliyor.
14. **Genel Bakış doluluğu** (`dashboard.js:67-94`). Σplan ÷ (baskın ürün kapasitesi × 5).
    - Karışık üründe yanlış; doğrusu Σ(plan_i ÷ kap_i) ÷ iş günü.
    - Tatil düşülmüyor.
15. **Çok operatörlü kayıt** (`core/capacityAnalysis.js:34-35`). Vardiya süresi iki kez
    sayılıyor.
16. **Negatif dakika/adet** kabul ediliyor (`capacities.js:510,514`).
17. **Operatör Performans** (`operators.js:154-162`). Hedefsiz kayıtların üretimi paya
    giriyor (%200).
18. **Kalite Kontrol "son ölçüm"** (`kaliteKontrol.js:63-71`). id'ye göre seçiliyor; doğrusu
    `measuredAt` sonra id.
19. **Satınalma gecikmesi** (`purchaseRequests.js:52`). UTC tarih kullanıyor; 00–03 arası bir
    gün geri. Gelen %'si yuvarlanıp gizleniyor (`:107`).
20. **Mola bitişi başlangıçtan önce** olabiliyor (`workingHours.js:117`, `capacity.js:18`).
21. **Gece yarısını aşan duruş** 0 dk sayılıyor (`capacity.js:70`).
22. **`production.target_quantity` bayatlıyor.**
    - İş emri hedefi değişince ya da ETL yeniden çalışınca recalc yapılmıyor.
    - Aynı vardiyada iki operatör varsa hedef iki kez sayılıyor.
    - Bugün ekranda okunmuyor.
23. **`listAll` 10.000 kayıtta kesiyor** (`core/api.js:139`). Eski üretim sessizce düşer.

## Melih'e sorulacak (kullanıcı emin değil)

- **İptal siparişler.** Stok "gerekli" (`stokModel.js:206`), Yönetim Raporu, Satış panosu ve
  Projeksiyon bunları açık sayıyor. Üretim Siparişleri saymıyor. Sayılmasın mı?
- **Ret giriş.** Satınalma isteğinde "gelmiş" sayılıyor (`purchaseRequests.js:44-49`,
  `stokModel.js:238-240`). Malzeme planlamadan kayboluyor.
- **Fire.** Hammadde tüketsin mi? Şu an yalnız sağlam adet düşülüyor (`stokModel.js:88`).
- **Yarı mamül Kalan.** Tüketilen düşülsün mü (`stokModel.js:272-274`)? Örnek: 1000 üretilmiş,
  600 kullanılmış, 400 gerekli. Ekran 600 gösteriyor, doğrusu 0.
- **Sayım tarihi.** Fark sayım tarihindeki stoka göre mi alınsın (`stok.js:279,297`)?
- **Kg birimi, ağırlık tanımsız.** Birim karışıyor (`stokModel.js:186,210,229,244`).
- **Yeniden muayene.** Hangi karar geçerli? Kod en yeniyi alıyor, yorum ve referans en eskiyi
  diyor (`stokModel.js:121-126`).
- **"Kapasite Yetersiz"** (`_orderReport.js:63-73`). Üretileni yok sayıp sipariş adedini
  başlangıçtan sayıyor. Kalan ÷ kapasite, bugünden mi olsun?
- **Sipariş ilerlemesi.** Karar "biten adım ÷ adım". A/B bölünmüş adım tek adım mı sayılsın?
  Yönetim Raporu bugün ayrı sayıyor.

## Kontrol edilip doğru bulunanlar (özet)

- `recalcTargets` ile migration 058 aynı sonucu veriyor.
- `downtimeMinutes` molaları düşüyor.
- `shiftTarget`, `resolveCapacity` ve darboğaz seçimi referansla aynı.
- Projeksiyon referansla birebir aynı.
- Kabul/Red/Şartlı Kabul yazımları tutarlı.
- Açık Satınalma "yolda" hesabı ve kg↔adet dönüşümü doğru.
- Tolerans sınırları kapsayıcı.
- Görev tarih farkları yerel saatle hesaplanıyor.
- Dönem şeritleri (Pazartesi başlangıç) doğru.

## Ortak vardiya hedefi (23 Aralık, Oytun)

O gün Üretim Planı'nda **aynı makineye birlikte konmuş** (061) iki ya da daha fazla iş emrinin aynı
vardiyadaki kayıtları vardiya kapasitesini paylaşır: E = Σ üretilen_i ÷ kapasite_i, hedef_i =
üretilen_i ÷ E (tam adet) → hepsine aynı verim; hedefler toplamı ≈ vardiya kapasitesi.
Örnek: 221177 500 + 221122 1.150, kapasite 1.606 → hedefler 487 + 1.119, ikisi de %103 (önce
%100 ve %72). Plansız giriş gruba girmez (iş emrinin kendi makinesi fiilen kullanılan makine
olmayabilir; ilk denemede bu yüzden geçmişte %300'lük sahte gruplar çıktı).
Başlangıç `ProductionRepository::SHARED_FROM` = 2026-12-24. Geçmiş kontrolü (16 Aralık verisi):
plan bazlı gruplamayla ortak olacak geçmiş vardiya **0** — 061'den önce bir hücrede tek plan
vardı. Geçmişe açmak = SHARED_FROM'u 061'in yüklendiği güne çekmek + o günlerin kayıtlarını
yeniden hesaplamak. Plan ya da kayıt değişince grup yeniden hesaplanır (MachinePlanController,
ProductionController). Günlük plan hedefi (machine_plans) bu kurala dahil değil.

