// Kapasite Analizi hesaplari — referanstaki kapasiteAnalizKayitlari / Grupla / metrik'in
// birebir, saf (closure'suz) halleri. Hem Kapasite Analizi ekrani hem Uretim Projeksiyonu
// kullanir; davranis kapasiteAnalizi.js'teki ozgun kodla aynidir.
import { shiftWorkMinutes, downtimeMinutes } from './capacity.js';

// Not filtresi ifadeleri (referans): uretim notu bunlardan birini icerirse hariç tutulur.
export const NOT_IFADELERI = ['iş emri kapamak', 'giriş yapılmıştır'];

// Aday kayitlar + hariç sayaclari (referans kapasiteAnalizKayitlari).
export function hesaplaKayitlar(production, workOrders, wh, exclusions, { notDisla = false } = {}) {
  const shiftMin = shiftWorkMinutes(wh);
  const gunDk = shiftMin.total;
  const vmin = { 'Sabah': shiftMin['Sabah'], 'Öğleden Sonra': shiftMin['Öğleden Sonra'] };
  const woMap = new Map(workOrders.map(w => [w.id, w]));
  const sonuc = { kayitlar: [], haric: { tarih: {}, not: { n: 0, adet: 0 }, mesai: { n: 0, adet: 0 }, bos: { n: 0 } } };
  if (!gunDk || gunDk <= 0) return sonuc;
  const haricTarih = new Set(exclusions.map(h => h.date));
  const adaylar = [];
  for (const p of production) {
    const w = woMap.get(p.workOrderId);
    if (!w) continue;
    const adet = Number(p.actualQuantity) || 0;
    if (haricTarih.has(p.date)) { const h = sonuc.haric.tarih[p.date] = sonuc.haric.tarih[p.date] || { n: 0, adet: 0 }; h.n++; h.adet += adet; continue; }
    const not = (p.note || '').toLocaleLowerCase('tr');
    if (notDisla && NOT_IFADELERI.some(x => not.includes(x))) { sonuc.haric.not.n++; sonuc.haric.not.adet += adet; continue; }
    if (!Object.prototype.hasOwnProperty.call(vmin, p.shift) || !vmin[p.shift]) { sonuc.haric.mesai.n++; sonuc.haric.mesai.adet += adet; continue; }
    const durus = downtimeMinutes(p.downtimeStart, p.downtimeEnd, wh);
    if (adet <= 0 && durus <= 0) { sonuc.haric.bos.n++; continue; }
    adaylar.push({ p, w, adet, durus, tarih: p.date });
  }
  // Aynı makine+gün+vardiyada birden çok iş emri → vardiya süresi eşit bölünür.
  const grp = {};
  const anahtar = a => a.w.workCenterId + '|' + a.tarih + '|' + a.p.shift;
  adaylar.forEach(a => { (grp[anahtar(a)] = grp[anahtar(a)] || new Set()).add(a.w.id); });
  adaylar.forEach(a => { const n = grp[anahtar(a)].size; a.pay = vmin[a.p.shift] / n; a.paylasimli = n > 1; a.durusDk = Math.min(a.durus, a.pay); });
  sonuc.kayitlar = adaylar;
  return sonuc;
}

// Ürün+operasyon+makine(+dönem) bazında topla (referans kapasiteAnalizGrupla).
export function grupla(kayitlar, donemFn) {
  const m = {};
  for (const a of kayitlar) {
    const donem = donemFn ? donemFn(a.tarih) : '';
    const key = [a.w.productCodeId, a.w.operationId, a.w.workCenterId, donem].join('|');
    const g = m[key] = m[key] || { productCodeId: a.w.productCodeId, operationId: a.w.operationId, workCenterId: a.w.workCenterId, donem, adet: 0, plan: 0, durus: 0, paylasilan: 0, gunler: new Set(), kayit: 0 };
    g.adet += a.adet; g.plan += a.pay; g.durus += a.durusDk; g.gunler.add(a.tarih); g.kayit++;
    if (a.paylasimli) g.paylasilan += a.pay;
  }
  return Object.values(m);
}

// Bir grubun metrikleri (referans metrik). gunDk = günlük çalışma dakikası (shiftWorkMinutes(wh).total).
export function metrik(g, gunDk) {
  const net = g.plan - g.durus;
  return {
    gun: g.gunler.size, kayit: g.kayit, adet: g.adet,
    gercek: g.plan > 0 ? g.adet * gunDk / g.plan : null,
    dsiz: (g.adet > 0 && net > 0) ? g.adet * gunDk / net : null,
    durusYuzde: g.plan > 0 ? g.durus / g.plan * 100 : 0,
    paylasimYuzde: g.plan > 0 ? g.paylasilan / g.plan * 100 : 0,
  };
}
