// _stokSonuc.js — Stok Durumu ve Yönetim Raporu'nun ortak "Sonuç" sınıflaması (yeni tasarım).
// HESAP YOK: rakamlar core/stokModel.js'ten (hammaddeSatiri / yariMamulSatiri); burada yalnız
// bugünkü rakamlar beş sonuca ayrılır (docs/yeni-tasarim-brief.md "Hesap farkları").

// Sonuç → [etiket, rozet sınıfı, sıra]
export const SONUC = {
  yetmez: ['stok.rShort', 'danger', 0],
  kalite: ['stok.rQuality', 'warn', 1],
  satin: ['stok.rWait', 'warn', 1],
  yeter: ['stok.rOk', 'success', 2],
  yok: ['stok.rNone', 'neutral', 3],
};

/** Hammadde / satın alınan: Kalan < 0 → yetmez; stok tek başına yetmiyor → satin; gereken yok → yok. */
export function stokSonucu(r) {
  // kalite: stok tek başına yetmiyor ama eksik, girişi yapılmış ve kalite onayı bekleyen malzemeyle
  // kapanıyor (23 Aralık) — "satın alma gelmeden yetmez" yerine "kalite onayı bekliyor".
  return r.kalan < 0 ? 'yetmez' : r.stoklaYetmez ? (r.kaliteyleYeter ? 'kalite' : 'satin') : r.gerekli.toplam > 0 ? 'yeter' : 'yok';
}

/** Yarı mamul: Kalan < 0 → yetmez; gereken yok → yok; diğerleri → yeter. */
export function yariSonucu(r) {
  return r.kalan < 0 ? 'yetmez' : r.gerekli.toplam > 0 ? 'yeter' : 'yok';
}

// İki ISO tarih (YYYY-MM-DD) arası takvim günü: b − a.
export function gunFarki(a, b) {
  const [y, m, d] = String(a).split('-').map(Number);
  const [by, bm, bd] = String(b).split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(y, m - 1, d)) / 86400000);
}

/** Açık satın alma kırılımında (acikSatinalma.detay) yolda miktarı olan ve beklenen tarihi
 *  `gun`den önce kalan isteklerin en büyük gecikmesi (gün); yoksa 0. */
export function gecikmeGunu(detay, gun) {
  return detay.reduce((mx, d) => (d.yolda > 0 && d.beklenen && d.beklenen < gun) ? Math.max(mx, gunFarki(d.beklenen, gun)) : mx, 0);
}
