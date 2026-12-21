# Yeni tasarım — "Sadeleştirilmiş ekranlar" (21 Aralık 2026)

## Kaynak

- Claude Design tuvali: https://claude.ai/artifact/9jCvcWqwnvw7svZ6bC3Ws1 (17.12.2026). İçinde 35
  masaüstü çizimi (26 ekran, 7 ayrıntı/durum ekranı, giriş, menü) ve 30 telefon çizimi (320 px)
  var. Bir de "Sadeleştirme rehberi" sayfası.
- Ortak stil tuvaldeki iki CSS dosyasında: masaüstü ve onun üstüne eklenen mobil. Sınıf adları
  tasarıma özgü (`.tb`, `.ph`, `.st`, `.oz` …). Kodda bugünkü sınıf adları korunur; tasarımın
  görünümü bunlara taşınır. Yeni parçalar için yeni sınıflar açılır.

## Kararlar (Oytun, 21.12.2026)

1. **Kapsam: hepsi, sırayla.** Ortak görünüm, kabuk, ortak parçalar, sonra ekranlar tek tek.
   Ayrıntı sayfaları, boş/hata durumları, tablet ve telefon çizimleri dahil.
2. **Menü katlanır kalır.** Tasarımda gruplar hep açık; bugünkü grup katlama ve « gizleme
   düğmesi korunur. Yalnız menünün görünümü tasarıma göre değişir.
3. **Hesaplara dokunulmaz.** Formüller bugünkü haliyle kalır (21.12 hesap denetimi ayrı iş,
   `docs/hesap-denetimi.md`). Tasarımdaki bir sayı ya da cümle farklı bir formüle dayanıyorsa
   ekranda bugünkü formülün sonucu gösterilir. Fark aşağıdaki **Hesap farkları** listesine yazılır.
   Özet cümleleri yalnız ekranın zaten hesapladığı sayılardan kurulur. Yeni hesap isteyen cümle
   parçası (ör. Üretim Raporu'ndaki "bu saatte beklenen …") yapılmaz, listeye yazılır.

Benim varsayılanlarım (aksi söylenmedikçe):

- **Hiçbir alan ya da işlev silinmez.** Tabloya sığmayan sütun aynı hücrede gri alt satıra,
  ayrıntıya ya da "⋯" menüsüne taşınır.
- Tasarımdaki rakamlar örnektir; ekranlar gerçek veriyi gösterir.
- Hesap kutusu ("Nasıl hesaplandı") ve lacivert imleç kalır; yeni görünüme uyarlanır.
- Menüde olmayan sayfalar (Genel Bakış, Kalite Kontrol, First Off noktaları, Saatlik noktalar,
  Çalışma saatleri, Terimler, Duruş nedenleri) tasarımda yok. Bunlar yalnız ortak görünümü alır.
- Bütün yeni metinler `t()` ile TR + EN, `docs/ceviri-sozlugu.md`'ye yazılır.

## Tasarım sistemi (Adım 1)

Renkler ve yazı tipleri aynı. Değişenler:

| Konu | Bugün | Yeni |
|---|---|---|
| Köşe | `--radius: 0` (kare) | kart 20, karo 16, kontrol 11, küçük 8, çok küçük 4 px. `corner-shape: squircle` destekleyen tarayıcıda 30 / 24 / 16 / 12 / 6 |
| Sayfa zemini | `#f2f2f3` | `#f5f5f7` |
| Kart | beyaz, ince kenar | yarı saydam beyaz + bulanıklık, çok ince kenar, yumuşak gölge |
| Ana düğme | aksan mavi `#5980a6` | menü laciverdi `#1d2d3d`, üzerine gelince `#2c4157` |
| Seçim şeridi (seg) | kenarlı kutular | gri zemin içinde beyaz "hap" |
| Tablo | gri başlık zemini | şeffaf başlık, daha geniş satır, üzerine gelince hafif lacivert |
| Rozet | kare | yuvarlatılmış, solda renk noktası |
| İlerleme çubuğu | düz | 6 px, yuvarlak uç |
| Metin tonları | — | soluk metin `#646467`; iyi/dikkat metni bir ton koyu (`#36693a`, `#85600f`), kontrast için |

Yazı tipi ağırlıkları eklenir: Barlow 600, Barlow Condensed 500/700.
Tasarımın getirdiği yeni renk değerleri `:root`'a token olarak yazılır. "Mevcut renk token'larını
kullan" kuralından tek sapma budur ve kaynağı tasarımdır.

**Renk sözlüğü (her ekranda aynı):** yeşil = tamam/hedefte (%90 ve üstü), mavi = devam ediyor,
sarı = dikkat, kırmızı = gecikti/sorun, gri = başlamadı / giriş yok. Gri "kötü" demek değildir.

## Kabuk (Adım 2)

- **Üst bar** (64 px, yapışkan, buzlu cam): solda geniş arama kutusu (⌘K, bugünkü genel arama),
  sağda TR/EN · avatar + ad · Çıkış (simgeli). Dar ekranda ☰ görünür.
- **Konum satırı** üst bardan sayfanın içine, başlığın üstüne iner: ev simgesi › grup › alt grup ›
  sayfa.
- **Menü:** grup etiketleri mono ve küçük harf aralıklı, seçili öğede solda açık mavi çizgi.
  Katlama ve « kalır (Karar 2).
- **Giriş ekranı:** solda lacivert logo alanı ve "Tedarikçi Kalite ve Üretim Takip Sistemi",
  sağda form; dil seçici sağ üstte.
- **Telefon:** 56 px üst bar: ☰ · logo · arama · avatar.

## Ortak parçalar (Adım 3)

`public/js/core/` altında yeni bir modülde toplanır. Her ekran bunları kullanır:

1. **Sayfa başlığı:** konum satırı, başlık, tek cümlelik açıklama ve sağda işlem düğmeleri.
2. **Süreç şeridi:** üç akış.
   - Üretim: Satış Siparişi → Üretim Siparişi → İş Emri → Üretim Planı → Üretim Girişi → Sevk.
   - Satın alma: İstek → Giriş → Stok.
   - Tanımlar: Kod → Ürün Ağacı → İş Merkezi ve Operasyon → Rota → Kapasite.

   Bulunulan ekran koyu renkle işaretlenir, sağında "Buradasınız: …" yazar. Telefonda tek satır
   özet: aşama noktaları, önceki ve sonraki ekran bağlantıları. Akışta olmayan ekranlarda şerit
   yoktur (raporlar, yönetim).
3. **"Bu ekran nasıl okunur?"** kapalı açıklama kutusu. Bugün sayfada açık duran uzun açıklamalar
   buraya taşınır.
4. **Sayaç-filtre:** sayaç kartları ile filtre sekmeleri tek kontrol olur. Her kartta sayı,
   etiket ve tek satır anlam bulunur; tıklayınca liste süzülür. Liste yüklenemediyse sayılar
   "0" değil "—" görünür.
5. **Aşama göstergesi (5 parça):**
   1. Sipariş alındı
   2. İş emri açıldı
   3. Üretimde
   4. Üretim bitti
   5. Sevk edildi

   Aşama, bugünkü sipariş durumu ve iş emri verisinden okunur; yeni bir hesap getirmez.
6. **Satır "⋯" menüsü:** Düzenle, Sil, Alt Ekle gibi işlemler satırda tekrar etmez. Klavyeyle
   açılır, Esc ile kapanır. Satıra tıklamak ayrıntıyı açar.
7. **Özet kutusu:** rapor ekranlarının başında bir-iki cümlelik yorum (Karar 3'e bağlı).
8. **Uyarı satırı:** sarı, kırmızı ve mavi tonlu; isteğe bağlı bir düğme alabilir.
9. **Boş sonuç ve "yüklenemedi" durumu:** neden boş olduğunu söyler, tek tıkla genişletme sunar
   ("Tüm isteklerde göster", "Aramayı temizle"). Hata durumunda "Tekrar dene" ve yöneticiye
   iletilecek kod gösterilir. Bugünkü `core/states.js` genişletilir.
10. **Liste + ayrıntı düzeni:** solda liste, sağda ayrıntı. Telefonda liste bir seçici düğmeye
    dönüşür.
11. **Telefonda tablo → kart:** her ekran tablosunun yanında aynı satırlar için kart düzeni
    çizilir; ≤600 px'te kart, üstünde tablo görünür. Kartta başlık, gri alt satır, sağda
    durum/sayı ve iki sütunlu alan listesi bulunur.
12. **Hesap kutusu:** yeni köşe ve gölgeyle yeniden stillenir.

### Adım 3'te yapılanlar (uygulama notu)

- `core/ui.js`: `pageHead`, `flowStrip`, `howBox`, `counterFilter`, `stageBar` + `stageOf`,
  `rowMenu`, `summaryBox`, `alertRow`, `splitLayout`, `mobileCards`. Stiller `app.css` sonunda.
- `core/states.js`: boş durum simge + çok düğme (`actions`); hata durumu yöneticiye iletilecek
  kod (`ERR-<durum> · tarih saat`). Eski çağrılar aynen çalışır.
- `core/table.js` (bütün liste ekranlarını etkiler):
  - Düzenle / Sil / ek satır işlemleri tek "⋯" menüsünde (kural 5).
  - Yazma yetkisi varsa satıra tıklamak Düzenle'yi açar. Düğme, bağlantı, alan, hesap kutusu
    ya da metin seçimi açmaz.
  - Arama ya da filtre yüzünden boş kalan listede "Tümünde göster" ve "Aramayı temizle".
  - Telefon kartları isteğe bağlı (`card: true`); her ekran kendi adımında açar.
- Gri alt satır için ortak sınıf: `.cell-sub`.
- Günlük Kalite'nin "Kontrol sırası" şeridi (sekmeler arası) üç akışa dahil değil; o ekranın
  adımında eklenecek.
- Ekran 3'te eklenen: `progressBar(pct, {tone, attrs})` — ince ilerleme çubuğu (`.pbar`, HTML
  dizgesi; yüzdeyi çağıran hesaplar). `splitLayout` sağ kolonu `flex: 1 1 0` oldu (geniş tablo sol
  listeyi daraltıyordu).

### Simge düğmeleri (21.12, kullanıcı geri bildirimi)

Yalnız simge içeren düğmelerde (‹ › ⋯ × +) yazı karakteri kullanılmaz: karakter yazı tipinin
taban çizgisine oturur ve düğmede ortalanmaz (Günlük Kalite gün okları aşağıda kalıyordu).
Bunun yerine `core/icons.js` → `icon('prev'|'next'|'close'|'plus'|'more')` SVG'si kullanılır;
düğmeye `aria-label` verilir. Kare simge düğmesi: `.btn.btn-ico` (dokunmatikte 44 px).
Metnin yanındaki oklar ("‹ İş Emri") metin olarak kalabilir. Her ekranda bu kurala bakılır.

## Ekranlar (Adım 4 …) — menü sırasıyla, her biri ayrı commit

Her ekranda kurallar ortaktır. Başlık altında tek cümle. Tabloda en çok 6–7 sütun; ikinci bilgi
gri alt satırda. Satırda tek işlem, gerisi ⋯ menüsünde. Tarih 17.12.2026, sayı 1.000 ve 0,037
biçiminde. Eski iç kodlar (ör. sicil no) listede gösterilmez, ayrıntıda kalır. Her ekranın
telefon hali kendi commit'inde yapılır.

| # | Ekran (modül) | Tasarımda değişen |
|---|---|---|
| 1 | Günlük Kalite Raporları (`gunlukKalite.js`) | gün + vardiya seçici; 4 sayaç-filtre: Günlük özet, Giriş kalite, First Off, Saatlik; vardiya özet cümlesi; tablo: ürün·operasyon, First Off, saatlik kontroller (8 saat), kararlar, sonuç |
| 2 | Üretim Planı (`machinePlans.js`) | hafta ızgarası yeni görünümde; boş hücre → "Plana ekle" paneli; gün toplamı satırı; telefonda gün seçici + makine listesi |
| 3 | İş Emirleri (`workOrders.js`) | görünüm seçimi (Siparişe göre / Tüm iş emirleri / Duruş kayıtları). Solda sipariş listesi: arama, Devam eden/Biten/Hepsi, "8 / 10 adım bitti", gecikme. Sağda seçili sipariş: aşama + özet cümlesi + adım tablosu (Adım, Operasyon·makine, İlerleme, Adet, Durum); ⋯ menüsü |
| 4 | Üretim Girişi (`production.js`) | plandaki işler tek tabloda: Makine·iş, Vardiya hedefi, İş emri ilerlemesi, Üretilen, Fire, Operatör; satırda "+ Duruş", altta "Temizle / N satırı kaydet". "Sadece görür" yetkisinde üstte uyarı, alanlar kilitli. Tablette (dar ekran) makine kartları |
| 5 | Üretim Siparişleri (`orders.js`) | 5 sayaç-filtre: Tümü, Üretimde, İş emri bekliyor, Termin riski, Tamamlandı; tablo: Sipariş, Ürün, Üretilen/hedef, Teslim, Aşama |
| 6 | Kapasite Analizi (`kapasiteAnalizi.js`) | 6 sayaç-filtre: Tümü, Uygun, Düşürülmeli, Artırılmalı, Tanımsız, Az veri; tablo 7 sütun + "Uygula"; "Hesaba katılmayan kayıtlar" katlanır + "Tarih hariç tut" |
| 7 | Üretim Raporu (`uretimRaporu.js`) | özet cümlesi; uyarı satırları (Giriş yok, Geride); makine tablosu, en geride olan üstte; Dışa aktar |
| 8 | Üretim Panosu (`uretimPanosu.js`) | TV ekranı; yeni görünüm, tam ekran düğmesi; düzen büyük ölçüde aynı |
| 9 | Verimlilik (`verimlilik.js`) | özet cümlesi; iş emri tablosu (6 sütun), en geride üstte; satıra tıklayınca iş emri açılır |
| 10 | Üretim Projeksiyonu (`uretimProjeksiyonu.js`) | sonuç cümlesi; 5 sayaç-filtre: Tümü, Yetişir, Riskli, Geç kalır, Hesaplanamaz; tablo + "Neden? (en uzun süren adım)"; "Adımlar ▾" satır açma |
| 11 | Rotalar (`routes.js`) | sol ürün listesi, sağda rota paneli (adım · makine sayısı, Düzenle, ⋯) |
| 12 | İş Merkezi ve Operasyonlar (`workCenters.js`, `operations.js` → `isMerkeziOperasyon.js`) | bugün iki sekme; tasarımda iki liste yan yana tek sayfada (telefonda alt alta) |
| 13 | Kapasite Yönetimi (`capacities.js`) | "Makine durumu" katlanır özet; ürün seçimi + adım tablosu: Adım, Operasyon, Makine (aktif hat), Adet/gün, Karşılaştırma; Kaydet/Vazgeç |
| 14 | Ürün Ağaçları (`productTrees.js`) | ağaç tablosu: Parça, Miktar, Birim, Tip; "Tümünü daralt"; telefonda girintili liste |
| 15 | Kod Tanımları (`productCodes.js`) | 4 sayaç-filtre: Tümü, Ürün, Yarı mamül, Hammadde; tablo 5 sütun; sağda düzenleme paneli, katlanır bölümler: Çizim, Stok ve tedarik, Bağlantılar |
| 16 | Satış Siparişleri (`satisSiparisleri.js`) | 5 sayaç-filtre: Açık, İş emri bekliyor, Gecikme riski, Sevke hazır, Sevk edildi; "Sıradaki iş" uyarısı; tablo 6 sütun + Aşama + Sevk Et. **Yeni ayrıntı sayfası:** özet cümlesi, "Sipariş nerede?" aşaması, kalem tablosu, sipariş bilgileri, Sevk paneli |
| 17 | Satış Raporları (`salesReports.js`) | 3 sayaç-filtre: Açık, Zamanında, Geç kalacak; katlanır sipariş satırları (ilerleme · şu anki adım · tahmini ve gecikme) |
| 18 | Satın Alma İstekleri (`purchaseRequests.js`) | 4 sayaç-filtre: Tümü, Bekleniyor, Gecikti, Geldi; gecikme uyarısı; tablo 6 sütun; boş ve hata durumları. **Yeni ayrıntı sayfası:** girişler tablosu, kalan uyarısı, "+ Bu istek için giriş kaydet" |
| 19 | Satın Alma Girişleri (`purchaseReceipts.js`) | tablo 5 sütun: Tarih, Malzeme, Gelen, Bağlı istek, Giriş kalite |
| 20 | Tedarikçi & Site (`tedarikciSite.js`) | tablo 4 sütun: Tedarikçi·site, Trigo sorumlusu, SQE, SQM; kısaltmalar açıklanır |
| 21 | Stok Durumu (`stok.js`) | 3 sayaç-filtre: Hammadde, Satın alınan malzeme, Yarı mamul; özet cümlesi; tablo: Malzeme, Elde, Yolda, Gereken, Kalan, Sonuç + Sayım |
| 22 | Yönetim Raporu (`yonetimRaporu.js`) | özet cümlesi; numaralı 3 bölüm: Günlük üretim (hedefin altında kalan üstte), Sipariş ilerlemesi (yalnız dikkat isteyenler), Stok (yalnız sorunlu malzemeler); Yazdır/PDF, Gönder |
| 23 | Görev Takibi (`tasks.js`) | 4 sayaç-filtre: Açık, Geciken, Tamamlandı, Tümü; tablo 5 sütun; "Günlük hatırlatmayı hazırla". **Yeni ayrıntı sayfası:** gecikme uyarısı + "Yeni termin gir", İlerleme, Notlar, Bilgiler |
| 24 | Kullanıcı Yönetimi (`users.js`) | tablo 4 sütun: Kişi, Yetki, Yönetici, Durum; "Yetkiler ne demek?" |
| 25 | Operatörler (`operators.js`) | 4 sayaç-filtre: Aktif, Yetkinliği girilmemiş, Pasif, Tümü; tablo 3 sütun; sicil no listeden kalkar, ayrıntıda kalır |

Ayrıntı sayfaları hash adresiyle açılır (`#<ekran>?id=…`, bugünkü yönlendirici kuralı).

## O adımda durup sorulacaklar (sunucu ya da veritabanı gerektirebilir)

- **Satın alma isteğini elle kapatma** (tasarımda "İsteği kapat"). Bugün istek durumu yalnız
  gelen miktardan çıkıyor. Elle kapatmak yeni bir alan, yani migration ister. Yüksek risk.
  **Karar (Oytun, 21.12.2026):** şimdilik eklenmiyor. Ayrıntı sayfası düğmesiz; kalan uyarısındaki
  "gelmeyecekse kapatın" cümlesi yok. Sonra ayrı bir işte (migration + Stok Durumu "yolda").
- **Görev değişiklik geçmişi** (tasarımda "Notlar ve geçmiş"). Bugün değişiklik kaydı tutulmuyor.
  Yeni tablo ister. Yüksek risk. Yapılmazsa ayrıntı sayfasında yalnız notlar görünür.
  **Karar (Oytun, 21.12.2026):** eklenecek (yeni tablo + migration). Ekran 23'te yüksek risk
  kuralıyla: her adımdan (migration, sunucu kaydı, ekran) sonra durulup onay alınır.
  Yapı (onaylı): `task_events` tablosu (`061_task_events.sql`): görev, tür (oluşturdu /
  değişti / not), alan, eski → yeni değer, not metni, kim (`users.id`), ne zaman. Sunucu görev
  kaydedilince değişen her alanı kendisi yazar; not için yeni uç. Bugünkü tek parça "Notlar"
  alanı silinmez, taşınmaz; ayrıntı sayfasında "Önceki notlar" olarak en altta. Geçmiş yalnız
  migration'dan sonra dolar. Not eklemek yalnız düzenleyiciye (izleyici okur). Tasarımdaki
  "sorumluya ve yardımcıya bildirim gider" ve görev başına "Günlük hatırlatmada göster"
  şimdilik yok (bildirim sistemi yok; hatırlatma bugünkü gibi tüm açık görevler).
  Adımlar: 1) migration (staging'e gider, durulur) · 2) sunucu (durulur) · 3) ekranlar: liste +
  ayrıntı sayfası. Sunucu (adım 2): görev oluşturma ve güncelleme aynı transaction'da geçmiş
  satırı yazar (değişen her alan için bir 'değişti'; eskimiş kayıtta hiçbiri yazılmaz);
  `GET tasks/{id}?op=gecmis` → notlar + değişiklikler, en yenisi üstte, yazanın adıyla; meta'da
  oluşturan / son güncelleyen. `POST tasks/{id}?op=not` `{body}` → not (yalnız düzenleyici, boş
  olamaz, en fazla 5000 karakter; görevin `updatedAt`'i değişmez). Liste her göreve `noteCount`
  ekler. ETL geçmiş yazmaz.
- **Üretim Girişi toplu kaydet** ("N satırı kaydet"). Bugün her kart ayrı kaydediliyor ve kayıt
  zaten varsa önce onay soruluyor. Toplu kayıtta bu onayın nasıl sorulacağı o adımda
  netleştirilir. Sunucu değişikliği beklenmiyor; her satır bugünkü uçla kaydedilir.
  **Karar (Oytun, 21.12.2026):** satır başına Kaydet kalır (toplu "N satırı kaydet" yok);
  onaylar bugünkü gibi satır satır sorulur. Alttaki "Bugünkü Girişler" tablosu kalkar (kayıt
  satırda görünür, silme ⋯ menüsünde). Aynı vardiyada ikinci operatör = ayrı satır; ⋯ →
  "Başka operatör için satır ekle".
- Bir ekranda tasarımın istediği veri API yanıtında yoksa o ekranda durulur ve sorulur.
  Varsayılan: yeni uç ya da yoklama yok.

## Hesap farkları (Karar 3 — ekranlar yapıldıkça doldurulur)

Tasarımın gösterdiği ama bugünkü formülle farklı çıkan ya da yeni hesap isteyen yerler:

- **Günlük Kalite özeti:** tasarım özeti vardiya vardiya veriyor ("1. vardiya özeti"); bugünkü
  özet günün bütün vardiyalarını kapsıyor. Özet aynı kaldı; vardiya seçimi yalnız First Off ve
  Saatlik sekmelerinde görünüyor.
- **Günlük Kalite saat kutuları:** tasarımda vardiya başına 8 saat var; sistemde saatlik kontrol
  4 sabit saatte (10:30, 12:00, 15:00, 18:00). Kutular bu 4 saati (ve varsa başka girilen
  saatleri) gösteriyor.
- **Günlük Kalite "Sonuç" sütunu:** tasarım First Off ile saatlik ölçümleri birleştiren tek bir
  sonuç (Uygun / Şartlı kabul / Kontrol yok) gösteriyor. Böyle bir kural yok; sütun eklenmedi.
  First Off kararı ve saatlik uygunsuz sayısı ayrı sütunlarda duruyor.
- **Üretim Planı "Gün toplamı":** yeni bir toplam satırı (tasarımda var). Hesap: o gün planı olan
  makinelerin hedef toplamı + makine sayısı. Hedefi boş plan toplama 0 olarak girer ama makine sayısına
  girer (ör. "0 · 1 makine"). Yeni plan eklerken adet min(kapasite, iş emrinde kalan) ile dolar;
  sunucu da kayıtta aynı tavanı uygular (migration 060, commit 92f665d, ayrı oturumdaki hesap işi).
- **İş Emirleri sol liste çubuğu:** tasarımda çubuk adım sayısıyla dolu (8 / 10 adım → %80). Çubuk
  bugünkü formülde kaldı: bütün iş emirlerinde Σmin(üretilen, hedef) ÷ Σhedef (`orderQtyPct`).
  "x / y adım bitti" yazısı ayrıca gösteriliyor (hedefi tamamlanan adım). Bu yüzden ikisi farklı
  olabilir (deneme verisinde 4 / 6 adım bitmişken çubuk %73); "Bu ekran nasıl okunur?" bunu anlatıyor. Karar
  (biten adım / toplam adım) `docs/hesap-denetimi.md`'de, sonraki işte.
- **İş Emirleri tahmini bitiş:** tasarımın açıklaması "makine planı varsa ona, yoksa son 7 günün
  hızına" diyor; bugünkü hesap son adımın son 7 üretim kaydının ortalaması (plan kullanılmıyor).
  Açıklama metni bugünkü hesabı anlatıyor. Karar (gün bazlı + iş günü) sonraki işte.
- **Üretim Girişi satır durumu:** tasarım "hedefin %100'ü / %92'si" diye yüzde gösteriyor. Yeni bir
  yüzde hesabı eklenmedi; bugünkü "Hedefe ulaşıldı / Hedefin altında" (kayıtlı adet ≥ vardiya hedefi)
  kaldı. Türkçe sayı ekleri de böylece gerekmedi.
- **Üretim Girişi özeti:** tasarımın "2 dolduruldu · 6 bekliyor" sayısı kaydedilmemiş satırları
  sayıyor (toplu kayıt). Satır başına kayıt kaldığı için sayı "girildi" oldu: bu vardiyada en az bir
  kaydı olan iş. Başlıktaki vardiya yüzdesi (`shiftHeaderPct`, hesap kutulu) tasarımda yok ama kaldı.
- **Üretim Siparişleri sayaçları:** tasarımda "Üretimde = iş emri açık, hedefe ulaşmadı", "Tamamlandı
  = hedef adet üretildi". Bugünkü tanımlar kaldı: Üretimde = açık (durumu Tamamlandı / İptal değil) ve
  iş emri olan; Tamamlandı = durumu Tamamlandı. Eski "Aktif" sayacı (bütün açıklar) Üretimde + İş emri
  bekliyor diye ikiye ayrıldı; Tümü = Üretimde + İş emri bekliyor + Tamamlandı + İptal. Termin riski
  aynı (tahmini bitiş teslimden sonra ya da kapasite yetmiyor).
- **Üretim Siparişleri aşama çubuğu:** yeni sunum, yeni hesap yok. Aşama veriden: durum Sevk Edildi →
  5; son adım hedefe ulaştı ya da durum Tamamlandı → 4; herhangi bir iş emrinde üretim var → 3; iş emri
  var → 2; yoksa 1. "x / y adım bitti" İş Emirleri'yle aynı kural. Çubuk ve yüzde bugünkü son adım
  hesabı (`orderRouteLastStepPct`); tahmini bitişin açıklaması bugünkü hesabı anlatıyor (son 7 kayıt).
- **Kapasite Analizi sayaçları:** yeni sunum, yeni hesap yok. Sayaçlar bugünkü öneri türünü sayar
  (`oneriHesapla`: Uygun ±%10, Düşür / Artır, Tanımla, Az veri < 3 gün); duruşsuz değeri olmayan satır
  ("—") yalnız Tümü'de. Sayaçlar makine ve arama süzgecine uyar. Tasarımın "1 gün = 195 + 315 dk"
  örneği yerine çalışma saatlerinden gelen gerçek süre yazılır. Fark rozeti yuvarlanmış yüzdeden
  işaret alır (önce "+0%" çıkabiliyordu, şimdi "0%"); renk kuralı aynı (±%10 yeşil, düşük kırmızı,
  yüksek mavi), az veri satırında gri.
- **Üretim Raporu:** tasarım gün sürerken karşılaştırmayı girilmiş vardiyanın hedefiyle yapıyor
  ("Sabah hedefi" sütunu, "bu saatte beklenen %38", "giriş yapılanlarda %94"). Bugün böyle bir hesap
  yok: gerçekleşme = üretilen ÷ seçili dönemin bütün planı (`periodAllPct`). Bu sütun ve sayılar
  eklenmedi; özet cümlesi gün / dönem sürerken oranın düşük görüneceğini söylüyor. "Giriş yok"
  yeni hesap değil: planı olan ama dönemde hiç üretim kaydı olmayan makine (kayıt sayımı). Fire
  oranı bugünkü gibi tam sayı (%0,8 değil %1; denetimde ertelendi). Sıra "en geride olan üstte":
  giriş yok → gerçekleşmesi düşük → planı olmayan (önce en çok duruşu olan üstteydi).
- **Üretim Panosu:** tasarımın lejantı "Geride %70–89, Çok geride %70 altı" ve kartlarda "sabah
  hedefi" kullanıyor. Panonun bugünkü eşiği kaldı: ≥%90 hedefte, ≥%60 geride, altı çok geride (30
  puan; lejant buna göre yazıldı). Hedef günün planı ("/ 2.950 günlük plan"); vardiya hedefi
  hesaplanmıyor. Gerçekleşme bugünkü gibi (tarih, iş emri) eşleşmesi. "Giriş yok": plan satırının
  iş emrine bugün hiç üretim kaydı girilmemiş (ya da planda iş emri yok) — sayım, yeni hesap değil.
- **Verimlilik:** tasarım satırları dönem boyunca iş emri başına topluyor ve "hafta sürerken yalnız
  geçmiş günler ve girilmiş vardiyalar sayılır" diyor. Bugünkü hesap kaldı: satır = plan kaydı
  (gün × iş emri), planlanan seçili dönemin bütün günleri (gelecek günler dahil); açıklama buna göre
  yazıldı. "Giriş yok" (bugün ya da geçmiş gün, o gün ve iş emri için kayıt yok) ve "Bekliyor"
  (gelecek gün) sayım / tarih karşılaştırması, yeni hesap değil.
- **Üretim Projeksiyonu:** simülasyon ve durum (Yetişir / Riskli / Geç kalır / Hesaplanamaz)
  değişmedi. Tasarımın "Riskli = son 2 güne kalıyor" tanımı yerine bugünkü tanım kaldı (tanımlıyla
  yetişir, gerçek hızla geç kalır); sayaç açıklaması buna göre. "Hesaplanamaz" yalnız kapasite eksik
  (rotası olmayan sipariş projeksiyona hiç girmez). "Neden?" en uzun süren adımı artık SEÇİLİ
  hesaptan okur (önceden hep tanımlı kapasite); adım süresi hesabı aynı. Sıralama: geç kalan (en
  geç üstte), riskli, hesaplanamaz, yetişir (önceden teslim tarihine göre). Sonuç cümlesindeki
  "gecikmenin biriktiği adım": en az iki geç siparişin en uzun adımı olan operasyon (en çok iki).

- **Satış Siparişleri kalem ilerlemesi (ayrıntı):** tasarımda çubuk adım sayısıyla dolu
  (8 / 10 adım → %80). Çubuk bugünkü formülde kaldı: son adımda üretilen ÷ son adım hedefi
  (`orderLastStepPct`, hesap kutulu; eski listedeki çubukla aynı). Yanında "x / y adım" ve "şu an
  <operasyon>" ayrıca yazıyor; ikisi farklı olabilir. Listede yüzde çubuğu yok (tasarımda da yok),
  aşama çubuğu var. "Sevke hazır" bugünkü kural: her adım hedefine ulaştı (`uretimBittiMi`).
- **Satış Siparişleri tahmini bitiş açıklaması:** tasarım "Üretim Projeksiyonu'ndan gelir" diyor;
  bugünkü hesap son adım iş emirlerinin `estimateCompletion` sonucu (makine planı → son günlerin
  hızı → adım kapasitesi). Açıklama bugünkü hesabı anlatıyor.

- **Satış Raporları yüzdesi:** tasarımın açıklaması "biten adımların ve devam eden adımın
  ilerlemesinin ortalaması" diyor; bugünkü hesap (Pano'daki) biten iş emri ÷ iş emri sayısı
  (`orderStepsPct`, hesap kutulu; bölünmüş adımın her parçası ayrı sayılır). Devam eden adımın
  kısmi ilerlemesi yüzdeye girmiyor. Açıklama bugünkü hesabı anlatıyor. Karar (biten adım /
  toplam adım) `docs/hesap-denetimi.md`'de, sonraki işte.
- **Satış Raporları "Zamanında / Geç kalacak":** tasarım "Üretim Projeksiyonu ile aynı hesaptan
  gelir" diyor; bugün değil. Rozet `orderSummary`'den (son adım tahmini bitişi > teslim =
  Geç kalacak; başlangıç + adet ÷ darboğaz kapasitesi > teslim = Kapasite yetersiz). Tasarımda
  yalnız iki rozet var; bugünkü İş Emri Bekliyor ve Kapasite Yetersiz rozetleri de kaldı, bu
  yüzden Zamanında + Geç kalacak sayıları Açık siparişler sayısını tutmayabilir. Üretimi biten
  ama sevk edilmeyen sipariş "Zamanında · Tamamlandı" görünür (bugünkü kural).

- **Satın Alma İstekleri gecikmesi:** "Gecikti" bugünkü kuralla (beklenen tarih ISO dizgesi
  `toISOString` ile bugünle karşılaştırılıyor; denetimde "UTC tarih" bulgusu, sonraki işte). "n
  gün" yazısı yerel takvim günü farkı. Gelen yüzdesi gelen ÷ istenen (eski "Gelen" sütunundaki
  gibi). Giriş kalite eşlemesi Stok Durumu ile aynı (girişi kapsayan ilk kalite kaydı).

- **Stok Durumu "Sonuç":** yeni bir hesap yok, bugünkü rakamlardan sınıflama: Kalan < 0 →
  Yetmez; stok tek başına gerekeni karşılamıyor (bugünkü `stoklaYetmez`) → Satın alma gelirse
  yeter; gereken yok → İhtiyaç yok; diğerleri → Yeter. Gereken olmayan ama eksi stoklu ve
  isteği olmayan malzeme bu yüzden "Yetmez" görünür (eski ekranda kalan kırmızıydı). "istek n
  gün gecikmiş": yolda miktarı olan isteklerin beklenen tarihi ile bugün (yerel takvim) arası,
  en büyüğü.
- **Yönetim Raporu:** rakamlar değişmedi (üretim ve sipariş BE özeti, stok `stokModel`).
  Yeni olan yalnız gösterim kuralları. **Karar (Oytun, 21.12.2026):** "Sonuç" rozeti = bugünkü
  günlük % (gün toplamı ÷ makine planı hedefi); ≥%90 yeşil, %70–89 sarı, <%70 kırmızı (eski
  ekranda ≥%100 yeşil, ≥%50 mavi, >%0 turuncu). Özetteki "sorun" makineleri kırmızı olanlar.
  Özetin başı da toplam %'ye göre: "hedefte" / "hedefin biraz altında" / "hedefin altında".
  **Karar:** "dikkat isteyen" sipariş = teslim tarihi geçmiş, üretimi bitip sevk edilmemiş
  (eski Sevke Hazır listesi), iş emri açılmamış, teslimine 7 gün ya da daha az kalmış ve %100
  olmayan. Tasarımdaki "tahmini 22.12" rapor verisinde yok, yazılmıyor. Aşama çubuğu bugünkü
  `stageOf` kuralıyla (iş emri yok → 1, iş emri var → 2, üretim başlamış → 3, bitmiş → 4).
  Duruş dakikası o günün kayıtlarındaki başlangıç–bitiş farkları toplamı (yalnız yazı). Stok
  bölümündeki sınıflama Stok Durumu ile aynı (`_stokSonuc.js` ortak dosya); "gecikme" günü
  bugün yerine raporun günü ile hesaplanır. Eski "Ortalama ilerleme" kutusu (orderAvgPct)
  kalktı; sunucu bu sayıyı e-posta için hesaplamaya devam ediyor.
- **Görev Takibi:** hesap değişmedi. İlerleme yüzdesi elle girilen tamamlanma oranı (×100);
  gecikme = durum Tamamlandı değil ve termin bugünden önce, gün sayısı yerel takvim günü farkı.
  Sıralama bugünkü gibi (geciken üstte, sonra açık görevler termin sırasıyla, en sonda
  tamamlananlar; terminsizler kendi grubunun sonunda). Sayaçlar: Açık = durumu Tamamlandı
  olmayan (Beklemede dahil, tasarımın "Başlamadı ya da devam ediyor" açıklaması bunu tam
  söylemiyor); Geciken; Tamamlandı; Tümü. Pano ve Kişiye göre sayıları eski Pano ve Kişi Özeti
  sekmeleriyle aynı. "Tamamlandı olarak işaretle" durumu Tamamlandı ve tamamlanma oranını 1
  (%100) yapar.
- **Operatörler (Performans):** hesap değişmedi (Σüretilen ÷ Σhedef, fire ÷ (üretilen + fire),
  duruş dakikası; hedefsiz kayıtlar paya girer — denetimde bulgu, sonraki işte). Rozet eşikleri
  aynı: hedef ≥%90 yeşil (report.js eşiği), fire ≤%2 yeşil, ≤%5 sarı, üstü kırmızı.

## Tasarımdan sapmalar (ekran ekran — sondaki raporda toplanır)

- **Kabuk:** konum satırında ev simgesi yok (ana sayfa yok). Kartlarda buzlu cam (blur) yok
  (performans). Tablo satır boşluğu 12 px (tasarım 14). Menü katlanır kaldı (Karar 2).
  Telefon menüsünde rol satırı mevcut "Yazma / Salt okuma" etiketlerini kullanıyor.
- **Günlük Kalite:** başlıktaki "+ Kontrol Kaydı" düğmesi eklenmedi (hangi kontrolün kaydı
  açılacağı belli değil; her sekmenin kendi "Yeni" düğmesi var). Özet sekmesinde ürün /
  operasyon / vardiya seçimleri gizli (özeti etkilemiyorlar). "Tüm ürünler" seçeneği yok.
- **Üretim Planı:** hücre kartında "SP-50505 · adım 5" yerine iş emri no (SP-2026-50505-5) gösteriliyor
  (aynı bilgi; ayrıştırma yapılmıyor), tam "İE-…" etiketi ipucunda. Üç haftalık özet tablosu (iş merkezi /
  operasyon / ürün) tasarımda yok ama kaldırılmadı: "Haftalık toplamlar" katlanır kutusunda, açık/kapalı
  kullanıcı başına saklanır. Hafta sonu hücrelerinde de "+" var (tasarımda boş; bugün hafta sonu plan
  girilebiliyor). Telefonda "Bu hafta" rozeti gizli (hafta yazısı tek satıra sığsın; bugün gün seçicide
  belli). Operasyona göre gruplama aç/kapa olarak kaldı.
- **İş Emirleri:** "Plan tarihi" süzgeci sol listede kaldı (tasarımda yok; müşteri isteği "tarih
  filtresi"). Bakım araçları (rotaya göre eksik adım ekle, mükerrer adımları birleştir) ⋯ menüsünde
  ve ayrıca kartta sarı uyarı satırı olarak (tasarımda yalnız ⋯). Adımın kendi tahmini bitişi
  teslimi geçerse durum sütununda "N gün gecikme" alt satırı var (tasarımda yok; bugün vardı).
  Satır ayrıntısı (tasarımda tarif edilip çizilmemiş): iş emri no, makine, plan günleri (ilk 6 +
  kalan sayısı), bölünmüş adımda A/B çubukları, tahmini bitiş rozeti, üretim kayıtları (Tarih·vardiya,
  Operatör, Üretilen·fire, Duruş, Not, Sil), "Üretim Girişi" düğmesi. Açılışta ayrıntı kapalı
  (önceden şu anki adım açık geliyordu); `#work-orders?id=` ile gelinen adım açık. Tüm iş emirleri
  ve Duruş kayıtları görünümleri tasarımda çizilmemiş: aynı dille yeniden düzenlendi, 12 sütun →
  6 (İş emri·sipariş, Ürün·operasyon, Makine, İlerleme·kalan, Durum·tahmini bitiş, Plana ekle).
  Telefonda adımlar, iş emirleri, duruşlar ve üretim kayıtları kart.
- **Üretim Girişi:** satır başına Kaydet / Güncelle (karar 21.12); alttaki "Temizle · N satırı
  kaydet" çubuğu yok. "Bugünkü Girişler" tablosu kalktı (karar), kaydın güncellenme saati artık
  görünmüyor. Aynı vardiyada ikinci operatör ayrı satır (⋯ → "Başka operatör için satır ekle").
  Duruş ve not satırın altında açılan "Duruş ve not" bölümünde (başlangıç, bitiş, süre, neden, not);
  "+ Duruş" boş satırda, ayrıca ⋯ içinde; girilen duruş ve not makine adının altında etiket
  (duruşta × ile kaldırma). Değişiklik geri alma ⋯ içinde. Adet alanında Enter o satırı kaydeder
  (yeni kolaylık). Salt okuma uyarısında kişi adı yok ("bir yöneticiden"). "saate göre / elle
  seçildi" notu kalktı (vardiya hâlâ saate göre seçilir). Tarih alanı tarayıcının tarih seçicisi
  (tasarımda yazı alanı). Operatör seçiminde sicil no yok (yalnız ad). ≤900 px'te kartlar (tasarımın
  tablet kartı); tabletteki "+ 3 makine daha" katlaması yok, bütün kartlar görünür.
- **Üretim Siparişleri:** saklanan 9 aşamalı durum, Aşama çubuğunun altında "Durum: …" satırı olarak
  kaldı (karar: 9 aşamayı koru; tasarımda yok). İptal siparişte çubuk yerine "İptal" rozeti. Ayrı
  Risk sütunu yok: "kapasite yetmiyor" ve "N gün geç" Teslim'in alt satırında. Tamamlanan siparişte
  "05.12'de bitti" yerine "bitti" (bitiş tarihi tutulmuyor). "Sevk bekliyor" yalnız satış
  siparişinde (stok / üretim siparişi sevk edilmez). İş emri olmayan açık siparişte Aşama'nın altında
  "İş emri aç" düğmesi (tasarımda yalnız ⋯; açıklama bu eylemi öne çıkarıyor). Sütun başlığına
  tıklayıp sıralama kalktı; sıra açık → iptal → tamamlandı, her grupta teslime göre. Kaynak ve
  müşteri sipariş no'nun altında ("Satış · Mosdorfer CCL"). Pencerelerde × simgesi SVG, ortalı.
  Telefonda kartlar (≤600 px).
- **Kapasite Analizi:** toplam adet sütunu yok (tasarım); gün ve kayıt sayısı Makine'nin altında,
  duruşlu günlük Gerçek'in altında ("duruşlarla …"). Sütun başlığına tıklayıp sıralama kalktı; sıra:
  işlem bekleyenler (Düşür / Artır / Tanımla) → Uygun → Az veri, her grupta toplam adede göre.
  Sayaçlar yalnız "Tüm zamanlar"da; Aylık / Haftalık dönem tablosu ve "Gösterilen değer" seçimi
  korunur (tasarımda dönem görünümü çizilmemiş). Tasarımın "Tanımlıyı 2.610'a düşür" metni
  "Tanımlıyı düşür: 2.610" oldu (Türkçe sayı eki yok). "Hesaba katılmayan kayıtlar" kutusunda
  tarihler satır satır ve "Hesaba geri kat" düğmeli; not süzgeci ve boş / mesai özeti de bu kutuda.
  "+ Tarih hariç tut" kutunun içinde tarih + açıklama formu açar. Arama yazarken süzer (önce Enter /
  alan dışına çıkınca). Telefonda kartlar (≤600 px).
- **Üretim Raporu:** tasarımda olmayan duruş nedenleri (Pareto), ürün bazında ve gün gün tabloları
  kaldırılmadı; makine tablosunun altında katlanır kutu (kapalı gelir; gün gün yalnız haftalık /
  aylıkta). Uyarılar tasarımdaki rozetli satır yerine ortak uyarı satırı (⚠); bugünkü otomatik
  uyarılar (genel gerçekleşme, fire, tek neden, neden girilmemiş, makine %70 altı) korunur, giriş yok
  makinesinin "%0" uyarısı tekrar edilmez. "Giriş yok" uyarısında "Üretim Girişi'ne git" düğmesi.
  Makine adının altında operasyon yok, plandaki ürün kodları var (plan kaydında operasyon tutulmuyor).
  "Bugüne dön" düğmesi kaldı (bugünden başka döneme geçince rozetin yerinde). Dönem şeridi ortak
  (`core/report.js`): Verimlilik de şimdiden yeni şeridi kullanıyor. Dışa aktar bugünkü gibi
  "yakında" bildirimi. Telefonda makine kartları (≤600 px).
- **Üretim Panosu:** tasarımda olmayan "Bu hafta" şeridi kaldı (Pzt–Paz plan / gerçekleşen / %).
  Göstergeler 3 değil 4: tasarımın Planlanan, Üretilen, Makineler kutularına bugünkü "Bugün duruş"
  eklendi; ayrı "Genel gerçekleşme" kutusu kalktı, oranı Üretilen'in altında. Makineler kutusunda
  sıfır olan durum yazılmaz (hedefte hep yazılır). Başlıkta vardiya durumu ("sabah girildi,
  öğleden sonra sürüyor") yok (vardiya hesabı yok). Yenileme 60 sn değil bugünkü gibi 15 sn. Kartlar
  plan satırı başına (bir makinede iki plan varsa iki kart).
- **Verimlilik:** haftalık / aylıkta aynı iş emri her gün için ayrı satır (tarih iş emri no'nun
  yanında, "İE-SP-4 · 21.12"). Duruş hücresinde neden alt satırı yok (hesap neden tutmuyor).
  Gerçekleşme rozetinde hedefteyken yalnız yüzde ("%96"), değilse "· geride / · çok geride". Gelecek
  günler en altta "Bekliyor". Satırlara klavyeyle de (Enter) girilir. Telefonda kartlar (≤600 px).
- **Üretim Projeksiyonu:** tasarımda olmayan üç parça kaldı ve katlanır oldu: Makine doluluğu (8
  hafta; renk tonu 4 basamaklı sınıf, önceden sürekli satır içi renk), Tatil günleri (ekle / kaldır)
  ve hesap yöntemi ("Bu ekran nasıl okunur?" içinde 4. paragraf). Ayrı "Uyarılar" paneli kalktı:
  geç kalma günü, diğer hesabın sonucu ve en uzun adım tablodaki Tahmini bitiş / Neden? hücrelerinde.
  İki bitiş sütunu (tanımlı / gerçekleşen) tek "Tahmini bitiş" oldu; diğer hesap farklıysa altında
  ("gerçek hızla 2 gün geç"). Tasarımdaki "+ 3 sipariş daha geç kalıyor" gruplama satırı yok; her
  sipariş kendi satırında. "Neden?" alt satırında "fason" / "aynı makinede … sonra sırada" yok
  (veri yok); yerine adımın günlük kapasitesi. Adımlar açılınca adım tablosu (makine dağılımı
  yüzdeleri, Kapasiteye oranla / Varsayılana dön) bugünkü gibi; telefonda kartın altında açılır.
- **Rotalar:** hesap yok (yalnız kayıt). Panel özeti "N adım · M operasyon" yerine tasarımdaki gibi
  "N adım · M makine" (farklı iş merkezi sayısı). Operasyon altındaki açıklama ("· kesim") ve
  "fason" etiketi yok (veride karşılığı yok). Tasarımdaki "⋯" menüsü yok; düzenleme modunda panelin
  altında "+ Adım ekle" (seçili ürün dolu gelir). Düzenleme modu oturum boyu açık kalır. Görüntülemede
  tek makineli adımda ad düz yazı; çok makinelide aktif olan rozet ("· aktif"), diğerleri
  "yedek: …". Aktif hattı olmayan adım uyarısı ortak uyarı satırı (`alertRow`) oldu. Alt not
  ("hangi hat aktif Kapasiteler'den seçilir") "Bu ekran nasıl okunur?" içine taşındı. Telefonda
  (≤900 px) ürün listesi yerine seçim kutusu (tasarımdaki "Seçili · … kayıttan" düğmesi yerine
  yerel seçim kutusu); arama kutusu kaldı ve seçim kutusunu süzer.
- **İş Merkezi ve Operasyonlar:** iki sekme tek sayfa oldu (`isMerkeziOperasyon.js`; eski
  `workCenters.js` / `operations.js` silindi). Menü kaydında öğe `merged: true` — sekme şeridi
  çizilmez, `#work-centers` ve `#operations?id=…` aynı sayfayı açar (id hangi listedeyse o satır
  vurgulanır, gerekirse "tümünü göster" açılır). Tasarımdaki **"Türkçe karşılığı (öneri)"
  sütunu yeni alan OLMADAN** yapıldı: mevcut Terimler listesinden (terms: original → translation,
  operasyon adıyla birebir) okunur, salt okunur; düzenleme Terimler sayfasında (menüde gizli,
  adresle açılır — "Nasıl okunur" kutusunda bağlantı). Tasarımın "diğer ekranlarda adın yanında
  gri görünür" önerisi yapılmadı. "fason" etiketi
  yok (veride karşılığı yok). Eski tablodaki arama kutusu ve sütun sıralaması kalktı (kısa
  listeler, ada göre sıralı). Satır işlemleri ⋯ menüsünde (Düzenle / Sil). Hesap yok.
- **Kapasite Yönetimi:** tasarımdaki **Vazgeç / Kaydet düğmeleri YOK** — kayıt bugünkü gibi
  alan alan (değer kutudan çıkınca); panelin altında bunu söyleyen not var (Üretim Girişi'ndeki
  "satır başına kaydet kalsın" kararıyla aynı çizgi). Birden çok makinesi olan adımda tasarım
  yalnız aktif hattın seçim kutusunu gösteriyor; alternatif makinelerin kendi kapasitesi
  girilemez olurdu — bu yüzden alternatifler ana satırın altında kendi kapasite kutusuyla ayrı
  satırda. CNC adımlarındaki **dakika/adet** kutusu (tasarımda yok) Adet/gün hücresinde kaldı.
  Eski 3 KPI kartı (hedef kapasite, darboğaz istasyonu, tanımsız adım) özet cümlesine ve panel
  alt başlığına ("6 adım · 2 tanımsız") taşındı. Veri kontrolü uyarıları (tasarımda yok) ikinci
  katlanır kutu olarak kaldı. "fason" etiketi yok (veride karşılığı yok). Karşılaştırma çubuğu
  yeni bir GÖSTERİM: adım kapasitesi ÷ üründeki en yüksek adım kapasitesi (hesap kutusu
  `capStepRel`); darboğaz hesabı değişmedi.
- **Ürün Ağaçları:** tasarımdaki "birimler tek tipe çekildi" **veride yapılmadı** — yalnız ekranda
  "pcs" "adet" gösterilir (ürün kodundaki birim değişmez). Miktar en çok 4 ondalık gösterilir;
  tam değer miktarın üzerine gelince (title) ve formda. Açılış durumu bugünkü gibi hepsi açık
  (tasarım örneğinde bazı ürünler kapalı); "Tümünü daralt" basılınca düğme "Tümünü aç" olur.
  Arama bugünkü gibi kod + açıklamada (ürün adında değil). Açıklamadaki kalın vurgu yok
  (ortak başlık bileşeni düz metin). Ekran dili "düğüm" → "parça" (form başlıkları dahil).
- **Kod Tanımları:** düzenleme **sağda sabit panel değil, bugünkü yan çekmece** (satıra
  tıklayınca açılır; çekmece ortak bileşen, diğer ekranlarla aynı). Çekmecedeki katlanır
  bölümler ve tip düğmeleri ortak bileşene isteğe bağlı eklendi (`fold`, `seg`); diğer
  formlar değişmedi. Tasarımdakinden fazla alan var (durum, kategori, revizyon tarihi, koli
  adedi, tedarikçiler, not) — hepsi kaldı; Ölçüler bölümü yalnız Hammadde'de, açık gelir.
  Müşteri "Stok ve tedarik"ten "Bağlantılar"a taşındı (gönderilen veri aynı). Kod/Birim yan
  yana değil, alt alta. Birimde "pcs" burada **olduğu gibi** görünür (tanım ekranı; Ürün
  Ağaçları'ndaki gibi çevrilmez). Salt okuma kullanıcısı satırı genişletip ek alanları görür
  (form açılmaz); düzenleyende genişletme yok. Şerit ipucu diğer tanım ekranlarıyla aynı
  ("Bir kez kurulur…"), tasarımdaki "İlk adım: her şey bir kodla başlar" değil. Tip etiketi
  renkleri Ürün Ağaçları ile ortak (`.mt-tag`).
- **Satış Siparişleri:** "Güncel / Sevk Edilenler" sekmeleri sayaçlara geçti (Sevk edildi
  sayacı eski ikinci sekme). Sütun başlığına tıklayarak sıralama **kalktı** — liste teslim
  tarihine göre (sevk edilenlerde son sevk üstte), tasarımdaki gibi. Rapor penceresi kalktı;
  yerine ayrıntı sayfası. Satırda yalnız Sevk Et (hazırsa) + ⋯ (Ayrıntıyı aç, Üretim siparişinde
  gör, Düzenle, Sevk Et, Sevki geri al, Sil); tasarımda hazır satırda ⋯ yok. Ayrıntı = aynı takip
  no'lu (SP-…) satış siparişleri (kalemler); başlıkta Düzenle yalnız tek kalemde, kalem
  işlemleri satır menüsünde. Özet cümlesi kalıp cümlelerden (tasarımdaki serbest anlatım değil;
  sayı eki yok: "2 kalem: 2 üretimde."). "Sipariş nerede?": Üretim planı adımı, kalem planda ya da
  üretimi başlamışsa geçilmiş sayılır. Başlıkta "Düzenle ⋯" yerine geri bağlantısı + (tek kalemde)
  Düzenle. Sevk panelinde hazır kalemler tek tek "Sevk Et" ile; toplu sevk yok. Kalem tablosunda
  iş emri yoksa "İş emri aç →" Üretim Siparişleri'ne gider (iş emri orada açılır).
- **Satış Raporları:** sevk edilen siparişler artık listede yok (tasarımın sayaçları yalnız açık
  siparişler; sevk edilenler Satış Siparişleri → Sevk edildi). Sıra teslim tarihine göre, geç
  kalacaklar üstte (önceden başlangıç tarihi, yeniden eskiye). Açılan satırda eski rapor gövdesi
  (bilgi kutuları, Üretilen / Kalan / Tahmini bitiş, bölünmüş son adım tablosu, iş emri
  tablosu) yerine tasarımdaki adım çubukları; altına tasarımda olmayan bir satır eklendi: "Son
  adımda x / y adet üretildi, z kalan." + "Ayrıntıyı aç →" (Satış Siparişleri ayrıntı sayfası).
  Bölünmüş son adımın parça parça tahmini bitişi artık gösterilmiyor (satırdaki tahmin en geç
  parçanınki). Bölünmüş adım "4/A · Pressing" diye ayrı satır. Rozet "Gecikme Riski" yerine
  tasarımdaki "Geç kalacak"; İptal rozeti sipariş durumundan. Pano görünümü değişmedi (tasarımı
  yok); seçici başlığın sağına taşındı. Satırın açık/kapalı durumu eskisi gibi tarayıcıda
  saklanıyor.
- **Satın Alma İstekleri:** "İsteği kapat" yok (karar, migration ister); kalan uyarısında "gelmeyecekse
  kapatın" cümlesi çıkarıldı. Sayaçlar bugünkü kurala göre bölündü: Gecikti = tamamı gelmemiş ve
  beklenen tarih geçmiş (kısmen gelenler dahil; tasarım "giriş yok" diyor), Bekleniyor = geri
  kalan açık istekler, Geldi = tamamı geldi; "Kısmen geldi" rozet olarak kalıyor. Gecikme
  uyarısındaki "bunlardan 1080 ve 11632 açık siparişler için gerekiyor" kısmı stok hesabı ister;
  yerine Stok Durumu bağlantısı. Tasarımın "satıra tıklayınca girişler açılır" yerine satır
  ayrıntı sayfasını açıyor (girişler orada). Malzemesi seçilmemiş (ETL'de koda çözülemeyen)
  istekler için sarı uyarı + "Yalnız bunları göster" süzgeci (eski işaret çipi). Giriş kalite
  rozeti kayıttaki sonucu yazıyor (Kabul / Şartlı Kabul / Red; tasarımda "Uygun"), kayıt yoksa
  "Kontrol yok"; rozete tıklayınca kalite kaydı açılmıyor (Giriş Kalite sekmesine doğrudan adres
  yok). Ayrıntıda giriş satırının ⋯ menüsü Düzenle / Sil (tarih, miktar, not); isteğin Düzenle /
  Sil'i başlıktaki ⋯ menüsünde. Not varsa ayrı panelde. Hata durumunda sayaçlar "—" yerine hiç
  çizilmiyor (bugünkü hata kartı; "Tekrar dene" + hata kodu).
- **Satın Alma Girişleri:** "Bağlı istek" numarası her satırda isteğin ayrıntı sayfasına bağlantı
  (tasarımda yalnız çok girişli isteklerde). Tek girişli ve tamamı gelmemiş istekte alt yazı
  "%x geldi" (tasarımda örnek yok). Giriş kalite rozeti kayıttaki sonucu yazıyor (Kabul / Şartlı
  Kabul / Red; tasarımda "Uygun") ve tıklanınca kalite kaydı açılmıyor (Satın Alma İstekleri ile
  aynı gerekçe); "Nasıl okunur" metninden bu cümle çıkarıldı. Girişin notu malzeme altında
  "not: …" olarak duruyor (eski Not sütunu). Satıra tıklayınca giriş düzenleme paneli açılır;
  ⋯ menüsü İsteği aç / Düzenle / Sil. Giriş düzenlemesi artık `updatedAt` gönderiyor (başkası
  aynı anda değiştirdiyse kaydetmez; istek ayrıntısındaki giriş düzenlemesiyle aynı).
- **Tedarikçi & Site:** Sütun başlığına tıklayarak sıralama kalktı (tasarımda yok); liste tedarikçi
  adına, sonra şehre göre sıralı. Ülke, şehir ve site kodu ayrı sütun değil, tedarikçinin altında
  ("Samsun, Türkiye · site kodu 1"); arama bu alanlarda ve e-postalarda da çalışıyor. Arama varken
  sayaç "x / n site" yazıyor. Satıra tıklayınca düzenleme paneli açılır; Düzenle / Sil ⋯
  menüsünde (eski satır içi düğmeler kalktı). Hiç site yoksa boş durum kartı, altında yine
  kısaltmalar paneli.
- **Stok Durumu:** Özet cümlesi sayı eki kullanmıyor ("6'sı" yerine "6 tanesi"); gecikme kısmı
  "bu isteklerin çoğu 37 gündür gecikmede" yerine "bunların n tanesinde istek gecikmiş, en eskisi
  d gün". Aynı sonuçtaki satırlar kalanı küçükten büyüğe sıralı (tasarım örneğinde büyükten
  küçüğe görünüyor). "Stok hesabına dahil edilmeyen tarihler" paneli tasarımda yok, işlev
  kaybolmasın diye tablonun altında duruyor (hammadde sekmelerinde). Satır açılınca: ikinci
  birim (≈ tüp / kg), açık satın alma istekleri (geciken tarih kırmızı), siparişlere göre
  gereken, sayım düzeltmeleri (Sil). Sayım düğmesi yalnız eksi stokta doğrudan görünür, diğer
  satırlarda ⋯ menüsünde. Yarı mamul sekmesi aynı tablo düzeninde: Üretilen · Gereken · Kalan ·
  Sonuç (Sayım yok, Yolda yok). Sekme açıklamaları ("Boru, lama, levha" …) tasarımdaki gibi.
  Ürün ağacı yoksa boş durum kartında "Ürün Ağaçları" düğmesi.
- **Yönetim Raporu:** Sekmeler ve KPI kutuları kalktı; eski adresler çalışıyor (`bolum=uretim`,
  `siparis`, `hazir`, `stok` yalnız o bölümü gösterir; `hazir` artık Sipariş ilerlemesi bölümü;
  `goster=u,s,k` bölümleri süzer). "Gönder" ayrı sayfa (`bolum=gonder`): Gönder, Alıcılar (tablo:
  Ad · İletişim · Kanal · Bölümler · Durum, Düzenle/Sil ⋯ menüsünde), Görev Takibi kişilerinden
  ekle, gönderim günlüğü. Gün çubuğunda gün adı ve "Gün tamamlandı" (geçmiş gün) / "Gün sürüyor"
  (bugün); alıcılar etkin olanlar, ilk 3'ü. Üretim tablosunda "İş" = ürün · operasyon, altında
  iş emri no (tasarımda yalnız ürün); plan dışı iş emirleri en altta "Plan dışı" rozetiyle;
  hedefsiz satırda Sonuç "—". Satır açılınca (tasarımda yok) iş emri ilerlemesi ve o günün
  vardiya kayıtları; telefonda kartın altında "Ayrıntı". Öğleden sonra dışı vardiyalar Toplam
  altında "diğer vardiya n". Sipariş satırında müşteri de var. Stok bölümünde kısa satırlar:
  Satın alma gelirse yeter, Yetmez, Sayım gerekli, Yarı mamul yetmez; en fazla 5 kod, sonrası
  "ve n tanesi daha". Özet cümleleri sayı eki kullanmıyor ("hedefin %68'i" yerine "hedefe göre
  %68"). Bağlantılar "tümü Satış Raporları ekranında" biçiminde. Yazdırmada gün çubuğu, başlık
  düğmeleri ve "nasıl okunur" gizli.
- **Görev Takibi:** Beş sekme ve beş KPI kutusu kalktı. Liste: 4 sayaç-filtre (Açık, Geciken,
  Tamamlandı, Tümü) + görünüm seçici Liste · Kişiye göre · Pano · Kişiler + arama (Liste ve
  Kişiler'de). "Günlük hatırlatmayı hazırla" eski Günlük Hatırlatma sekmesini açar (aynı
  kopyalanacak mesajlar; tekrar basınca listeye döner). Tablo: No · Görev (departman · sorumlu ·
  yardımcı · n not) · Öncelik · Termin (altında "n gün gecikti" / "n gün kaldı" / "Termin
  bugün") · Durum (rozet; açık ve %0'dan büyükse çubuk + %) · ⋯ (Ayrıntıyı aç, Düzenle,
  Tamamlandı olarak işaretle / Yeniden aç, Sil). Sayfalama ("8 açık görevden 6'sı · devamı")
  yok, hepsi listelenir; üstte "n görev" ya da aramada "N görevden n tanesi gösteriliyor".
  "Neler değişti?" kutusu yerine "Bu ekran nasıl okunur?". Ayrıntı sayfası yeni (`#tasks?id=`):
  çipler (#no, öncelik, durum, gecikme), başlık, departman · sorumlu · yardımcı; Düzenle,
  Tamamlandı olarak işaretle, ⋯ (Sil; tamamlandıysa Yeniden aç). Gecikmişse kırmızı uyarı +
  "Yeni termin gir" (yalnız termin soran çekmece). İlerleme: büyük %, kaydırıcı (5'er adım,
  bırakınca kaydeder), durum seçici dört seçenekli (tasarımda üç; Beklemede bugün de var).
  Notlar ve geçmiş: not ekle (yalnız düzenleyici; "bildirim gider" cümlesi yok), zaman
  çizelgesi (not, alan değişikliği "Alan eski → yeni", oluşturma), en altta "Önceki notlar"
  (eski Notlar alanı). Bilgiler: Departman, Sorumlu, Yardımcı, Öncelik, Termin, Oluşturan
  (eski görevlerde oluşturma geçmişi yok; Oluşturan `created_by`'dan gelir, boşsa yalnız
  tarih). "Günlük hatırlatmada göster" anahtarı yok (karar). Düzenle çekmecesindeki Notlar
  alanı kaldı, yardım yazısı "yeni notları ayrıntı sayfasından ekleyin" diyor. Telefonda
  liste ve Kişiye göre / Kişiler kart; ayrıntıda iki sütun alt alta, durum seçici 2×2.
- **Kullanıcı Yönetimi:** Tablo: Kişi (ad, kendi satırında "(siz)", altında kullanıcı adı) ·
  Yetki · Yönetici · Durum · ⋯. Yetki adları tasarımdaki gibi "Düzenleyebilir / Sadece görür"
  (eski "Yazma / Salt okuma"; çekmece seçenekleri ve yardım yazıları da). Sistem admini Yönetici
  sütununda "Sistem admini" yazar (tasarımda yalnız "Yönetici"). ⋯ menüsü: Düzenle (ad,
  kullanıcı adı, yetki, aktiflik; sistem admini için yöneticilik), Şifre sıfırla, Pasife al
  (onay ister) / Aktif et, Kaldır (kalıcı, onaylı; tasarımda yok, bugün var). Kendi satırında
  yalnız Düzenle ve Şifre sıfırla; dokunulamayan (üst seviyedeki) kullanıcıda ⋯ yok. Arama
  kutusu kalktı (tasarımda yok, liste kısa). Sıra: aktifler önce, siz en üstte, sonra
  yöneticiler, ada göre; pasif kullanıcı soluk. Yönetici olmayanlar tablonun altında "Kullanıcı
  açma ve yetki değiştirme yalnız yöneticilere açık" görür. Telefonda kart.
- **Operatörler:** Sekme şeridi yerine görünüm seçici Liste · Performans (seçim hatırlanır).
  4 sayaç-filtre: Aktif, Yetkinliği girilmemiş (aktif olup yetkin operasyonu girilmemiş olanlar),
  Pasif, Tümü. Tablo: Ad soyad · Yetkin operasyonlar ("n operasyon" ya da sarı "girilmemiş") ·
  Durum · ⋯ (Düzenle, Sil). Sicil no listeden kalktı; satıra tıklayınca açılan ayrıntıda sicil
  no ve operasyon adları görünür (eski açılır satır yalnız operasyonları gösteriyordu); arama
  sicil noyu da bulur. "fason" etiketi yok (veride böyle bir alan yok). Sayfalama ("18 aktif
  operatörden 12'si · devamı") yok, hepsi listelenir; üstte "n operatör". Sıra: aktifler önce,
  yetkin operasyonu çok olan üstte, sonra ada göre. Performans: hesap ve eşikler aynı; dönem
  seçici araç çubuğunda; rozetler yeni stilde; üretim kayıtları yalnız Performans açılınca
  yüklenir. Telefonda kart; ayrıntı kartın içinde açılır. Liste ile "nasıl okunur" kutusu
  arasına bölüm boşluğu (Görev Takibi listesinde de).

## Sıra ve teslim

1. Bu brief
2. Ortak görünüm: `app.css` token'ları ve temel parçalar. Bütün ekranlar, gizli olanlar dahil,
   bir anda yeni görünüme geçer.
3. Kabuk: üst bar, konum satırı, menü görünümü, giriş ekranı
4. Ortak parçalar (`core/`) + i18n
5. Ekranlar: tablodaki sırayla, her biri ayrı commit (ayrıntı sayfası ve telefon hali dahil)

Her adım ayrı commit. Her aşama sonunda push yapılır, böylece staging'den bakılabilir.
`?v=` damgaları her aşamada artırılır.

## Doğrulama

- Değişen her JS'de `node --check`, TR/EN anahtar dengesi.
- Her ekran raporunda bir **Mobil** satırı: uygulanan kurallar ve 375 px'te bakılacaklar.
  Sayfa yana kaymaz; dokunma hedefi ≥44 px; tablo kendi kutusunda kayar ya da karta döner.
- Tarayıcıda görsel doğrulama Oytun'da (staging, DevTools 375 px ve gerçek telefon).
