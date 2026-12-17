# Claude Code brief — 24 Kasım referansı: sevk takibi, açık satınalma

Doğrudan `krc-port`. Kaynaklar:
- **Spesifikasyon:** `docs/referans/2026-11-24.html` (Melih'in 24 Kasım index.html'i; gitignore'da).
  Önceki port edilen referans `docs/referans/2026-10-22.html`.
- **Veri:** `data/qfw_konsol_yedek_2026-11-24.json` (gitignore'da).

---

## Fark (10-22 → 11-24)

CSS, seed verisi ve HTML iskeleti aynı. 12 fonksiyon eklenmiş, 10 değişmiş, silinen yok.

**Özellikler — port edilecek:**

| Referans | Ne değişti | v2 karşılığı |
|---|---|---|
| `viewSatisSiparisleri`, `openSevkModal`, `sevkGeriAl`, `siparisSevkEdildiMi`, `SATIS_SIP_SEKME` | Güncel / Sevk Edilenler sekmeleri; "Sevk Et" (`sevkTarihi`, `sevkNotu`, durum → Tamamlandı); "Sevki Geri Al"; "Üretim bitti — sevke hazır" rozeti; varsayılan sıra istenen teslim ↑ | `satisSiparisleri.js` |
| `viewSatisRaporPano` | Sevk edilen sipariş panoda yok; müşteri · ürün · adet · teslim satırı başlık satırına taşındı | `salesReports.js` (pano) |
| `viewStokHammaddeSade`, `acikSatinalmaBilgisi` | "Açık Satınalma" kolonu (yolda + kalite bekleyen, stok biriminde); Kalan = stok + satınalma − gerekli; "satınalma gelmeden yetmez" ipucu; açılan satırda açık talepler | `stok.js` (Hammadde / Satınalınan) |

**Veri düzeltmeleri (`ensure*`) — kod gerekmez:** yedekte zaten uygulanmış; ETL ile gelir.
- `ensureMarkalamaMakineleriAyir`: "Mekanik Markalama Makinesi" → "… 1" (aynı id,
  `msrh08lbow5zn`); 221081 "… 2"ye. `MAKINE_ESLESTIR` buna göre güncellendi.
- `ensureYeniUrunler202611` + `KAYNAK_URUN_ESLESME`: 221144, 221165, 221177, 221139, 221157,
  221163 (ağaç, rota, kod tanımı; kapasite ve First Off kaynak üründen).
- `ensureDelikKenarEsitligiDuzelt`: "Delik ortasının kenarlara eşitliği" nominali = taban
  ürünün palm genişliği / 2.

**Yedek farkı (10-13 → 11-24):** sipariş 34→55 (12 sevk edilmiş, `sevkTarihi`/`sevkNotu`),
üretim 765→1298, rota 364→466, kapasite 232→479, iş emri 256→358, makine planı 422→684.

---

## Kararlar

- **Sevki Geri Al → `Üretimde`.** Referans `Aktif` yazıyor; `Order::STATUSES`'ta `Aktif` yok
  (migration 030 aynı eşlemeyi yaptı). Sevk Et → `Tamamlandı` (listede var; projeksiyon, stok
  ve panolar zaten bunu kapalı sayıyor).
- **Sevk edildi mi:** `shippedAt` dolu ya da durum `Tamamlandı` (referansla aynı).
- **Giriş kalite durumu** (referans `girisKaliteDurumu`): kayıt yok → Bekliyor; `Kabul` →
  Uygun; `Red` → Uygun Değil; diğer → Bekliyor. v2'ye özgü **`Şartlı Kabul` → Uygun** (stoğa
  girer).
- **Mevcut hata düzeltmesi:** `stok.js` onaylı girişi `overallResult === 'Uygun'` ile arıyordu;
  veride `Kabul`/`Red` saklanıyor → gelen malzeme Mevcut Stok'a hiç eklenmiyordu. Yukarıdaki
  durum kuralına bağlanır. Mevcut Stok değerleri artar.
- `Güncel` sekmesinde `tamam` filtresi kalkar (içeriği artık "Sevk Edilenler" sekmesi).

## Adımlar

| # | İş | Risk |
|---|---|---|
| 1 | Migration `050_order_shipping.sql`: `orders.shipped_at DATE NULL`, `shipping_note VARCHAR(255) NULL` | yüksek — dur |
| 2 | BE: `Order` DTO, `OrderRepository::columns()`, `OrderValidator` | yüksek — dur |
| 3 | ETL: `sevkTarihi` → `shipped_at`, `sevkNotu` → `shipping_note` | yüksek — dur |
| 4 | `_orderReport.js`: `uretimBittiMi`, `sevkEdildiMi` | düşük |
| 5 | Satış Siparişleri: sekmeler, Sevk Et çekmecesi, Sevki Geri Al | düşük |
| 6 | Satış Raporları panosu | düşük |
| 7 | Stok: kalite durumu düzeltmesi (ayrı commit) + Açık Satınalma kolonu | düşük |

Her iş ayrı commit; i18n TR + EN + `docs/ceviri-sozlugu.md`; `?v=` artır; mobil kuralları
(`docs/CLAUDE.md`).

## Kapsam dışı / bilinen sapmalar

- **Çoklu giriş bağlantısı.** Referansta bir giriş kalite kaydı birden çok satınalma girişini
  kapsayabilir (`satinalmaGirisIdleri`); v2 tek `purchaseReceiptId` tutuyor, ETL ilkini bağlıyor.
  11-24 yedeğinde 8 kayıt / 12 giriş. Bu girişler v2'de "kalite bekliyor" görünür (Mevcut Stok
  yerine Açık Satınalma'da; Kalan toplamı doğru). Ayrı iş (migration + ETL + Giriş Kalite formu).
- **Yedekte silinmiş eski iş merkezleri** (Cleaning Workplace, Countersink Machine 1, Mechanical
  Marking Machine): ETL iş merkezlerini silmiyor; ayrı karar (bkz. `etl-duzeltme-3-brief.md`).
- **`stokHaricTarihler`, `stokDuzeltmeleri`:** 10-22'den beri referansta; v2'de yok. Ayrı iş.
- **ETL üzerine yazar:** v2'de girilen sevk bilgisi, aynı sipariş sonraki yedekte farklıysa
  ETL upsert'ünde ezilir (tek yönlü ETL'nin bilinen davranışı).
