// Uretim Projeksiyonu hesabi — referans index.html (22 Ekim) karsiliklarinin BIREBIR
// cevirisi. Saf fonksiyonlar: DOM/DB/API yok, girdiler parametreyle verilir. Makine
// anahtari = is merkezi id'si (referanstaki pMakineAnahtari/terimCevir ad eslestirmesi
// v2'de gereksiz). Gercek hiz core/capacityAnalysis.js'ten (notDisla: true).
import { shiftWorkMinutes, resolveCapacity } from './capacity.js';
import { hesaplaKayitlar, grupla, metrik } from './capacityAnalysis.js';

export const PROJ_MAKS_GUN = 700;
export const PROJ_ESIK_GUN = 2;   // bir sonraki adimin kac gunluk ihtiyaci kadar stok gerekir
export const KAP_AN_MIN_GUN = 3;

// --- tarih yardimcilari (referans pTarih/pGunEkle/pFarkGun/pIsGunuMu/...) ---
function pad2(n) { return String(n).padStart(2, '0'); }
export function pTarih(iso) { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); }
export function toISO(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
export function pGunEkle(iso, n) { const d = pTarih(iso); d.setDate(d.getDate() + n); return toISO(d); }
export function pFarkGun(a, b) { return Math.round((pTarih(a) - pTarih(b)) / 86400000); }
export function pIsGunuMu(iso, tatilSet) {
  const g = pTarih(iso).getDay();
  if (g === 0 || g === 6) return false;
  return !tatilSet.has(iso);
}
export function pSonrakiIsGunu(iso, tatilSet) { let d = iso; while (!pIsGunuMu(d, tatilSet)) d = pGunEkle(d, 1); return d; }
export function pVarsayilanBaslangic(tatilSet, bugunISO) { return pSonrakiIsGunu(pGunEkle(bugunISO, 1), tatilSet); }

// --- makine dagilimi ---
export function projeksiyonDagilimKaydi(decisions, orderId, sira) {
  return (decisions || []).find(k => k.orderId === orderId && String(k.sequence) === String(sira));
}
export function projeksiyonVarsayilanDagilim(a) {
  const ag = {}; const adaylar = a.aday;
  if (a.kaynak === 'wo') {
    adaylar.forEach(c => { ag[c.key] = a.woMakineKalan[c.key] || 0; });
    const top = Object.values(ag).reduce((s, x) => s + x, 0);
    if (top > 0) { Object.keys(ag).forEach(k => { ag[k] = ag[k] / top * 100; }); return ag; }
  }
  Object.keys(ag).forEach(k => { ag[k] = 0; });
  const secilen = adaylar.find(c => c.key === a.varsayilanMakine) || adaylar[0];
  if (secilen) ag[secilen.key] = 100;
  return ag;
}
export function projeksiyonEtkinDagilim(decisions, orderId, a) {
  const kayit = projeksiyonDagilimKaydi(decisions, orderId, a.sira);
  const ag = {}; let top = 0;
  a.aday.forEach(c => { const v = kayit && kayit.distribution ? parseFloat(kayit.distribution[c.key]) : NaN; ag[c.key] = isFinite(v) && v > 0 ? v : 0; top += ag[c.key]; });
  if (!kayit || top <= 0) return projeksiyonVarsayilanDagilim(a);
  Object.keys(ag).forEach(k => { ag[k] = ag[k] / top * 100; });
  return ag;
}

// --- veri hazirligi: siparis -> asamalar (sira bazli) -> aday makineler ve kapasiteler ---
// data: { orders, workOrders, routes, production, caps, wh, exclusions, decisions }
export function projeksiyonVeriHazirla(data) {
  const { orders, workOrders, routes, production, caps, wh, exclusions, decisions } = data;
  const gunDk = shiftWorkMinutes(wh).total;
  const A = hesaplaKayitlar(production, workOrders, wh, exclusions, { notDisla: true });
  const gercekHarita = {};   // urun|op|makine(id) -> {gercek, gun}
  grupla(A.kayitlar, null).forEach(g => {
    const m = metrik(g, gunDk);
    gercekHarita[[g.productCodeId, g.operationId, g.workCenterId].join('|')] = { gercek: m.gercek, gun: m.gun };
  });
  const producedByWo = {};   // workOrderId -> toplam actualQuantity
  for (const p of production) producedByWo[p.workOrderId] = (producedByWo[p.workOrderId] || 0) + (Number(p.actualQuantity) || 0);

  const siparisler = [];
  [...orders].sort((a, b) => a.id - b.id).forEach(o => {   // referans dizi sirasi (API id DESC donduruyor)
    if (o.status === 'Tamamlandı') return;
    const wos = workOrders.filter(w => w.orderId === o.id);
    const asamaMap = {};
    wos.forEach(w => { (asamaMap[String(w.sequence)] = asamaMap[String(w.sequence)] || { wos: [] }).wos.push(w); });
    const rota = routes.filter(r => r.productCodeId === o.productCodeId);
    [...new Set(rota.map(r => String(r.sequence)))].forEach(s => { if (!asamaMap[s]) asamaMap[s] = { wos: [], rota: true }; });
    const asamalar = Object.keys(asamaMap).sort((a, b) => parseFloat(a) - parseFloat(b)).map(sira => {
      const g = asamaMap[sira];
      let op, urun, hedef, uretilen; const woMakineKalan = {};
      if (g.wos.length) {
        op = g.wos[0].operationId; urun = g.wos[0].productCodeId;
        hedef = g.wos.reduce((s, w) => s + (w.targetQuantity || 0), 0);
        uretilen = g.wos.reduce((s, w) => s + (producedByWo[w.id] || 0), 0);
        g.wos.forEach(w => { const k = String(w.workCenterId); woMakineKalan[k] = (woMakineKalan[k] || 0) + Math.max(0, (w.targetQuantity || 0) - (producedByWo[w.id] || 0)); });
      } else {
        const rs0 = rota.filter(r => String(r.sequence) === sira);
        op = rs0[0].operationId; urun = o.productCodeId; hedef = o.targetQuantity || 0; uretilen = 0;
      }
      // aday makineler: is emri makineleri + rotadaki ayni operasyonun alternatifleri (kapasitesi tanimli)
      const rs = routes.filter(r => r.productCodeId === urun && r.operationId === op && String(r.sequence) === sira);
      const rsHepsi = rs.length ? rs : routes.filter(r => r.productCodeId === urun && r.operationId === op);
      const adaySet = new Map();
      [...g.wos.map(w => w.workCenterId), ...rsHepsi.map(r => r.workCenterId)].forEach(wc => { const key = String(wc); if (!adaySet.has(key)) adaySet.set(key, wc); });
      const aday = [];
      adaySet.forEach((wcId, key) => {
        const capT = resolveCapacity(caps, urun, wcId, op, gunDk) || 0;
        if (capT <= 0) return;
        const gh = gercekHarita[[urun, op, wcId].join('|')];
        aday.push({ key, makine: wcId, capT, capG: (gh && gh.gun >= KAP_AN_MIN_GUN && gh.gercek > 0) ? gh.gercek : capT, gecmis: !!(gh && gh.gun >= 1) });
      });
      const aktif = rsHepsi.find(r => r.isActive) || rsHepsi[0];
      return { sira, siraN: parseFloat(sira), op, urun, hedef, uretilen, kalan: Math.max(0, hedef - uretilen), woMakineKalan, kaynak: g.wos.length ? 'wo' : 'rota',
               aday, varsayilanMakine: aktif ? String(aktif.workCenterId) : null, kapasitesiz: aday.length === 0 };
    });
    const acik = asamalar.filter(a => a.kalan > 0);
    if (acik.length === 0) return;
    asamalar.forEach(a => { a.dagilim = a.kapasitesiz ? {} : projeksiyonEtkinDagilim(decisions, o.id, a); });
    const eksik = acik.filter(a => a.kapasitesiz);
    siparisler.push({ order: o, id: o.id, no: o.orderNo, urun: o.productCodeId, hedef: o.targetQuantity, teslim: o.requestedDeliveryDate || null,
      asamalar, hesaplanamaz: eksik.length > 0, eksikKapasite: eksik.map(a => ({ sira: a.sira, op: a.op })) });
  });
  siparisler.sort((a, b) => (a.teslim || '9999').localeCompare(b.teslim || '9999') || String(a.no).localeCompare(String(b.no), 'tr'));
  return { siparisler };
}

// --- simulasyon: gun gun, makine bazinda; senaryo 'tanimli' | 'gercek' ---
export function projeksiyonSimule(veri, senaryo, baslangic, tatilSet) {
  const stages = []; const makineListe = new Map();   // sayisal anahtarli nesne ekleme sirasini korumaz
  const sorted = veri.siparisler.filter(s => !s.hesaplanamaz);
  sorted.forEach(s => {
    s.stg = s.asamalar.map((a, ai) => {
      const subs = a.aday.filter(c => (a.dagilim[c.key] || 0) > 0).map(c => ({ key: c.key, makine: c.makine, cap: senaryo === 'gercek' ? c.capG : c.capT, rem: a.kalan * a.dagilim[c.key] / 100 }));
      const st = { s, a, ai, subs, cum: a.uretilen, kalan: a.kalan, capSum: subs.reduce((x, y) => x + y.cap, 0), basladi: a.uretilen > 0, bas: null, bit: a.kalan <= 1e-9 ? '' : null };
      subs.forEach(sb => { sb.st = st; if (!makineListe.has(sb.key)) makineListe.set(sb.key, { makine: sb.makine, subs: [] }); makineListe.get(sb.key).subs.push(sb); });
      return st;
    });
    s.stg.forEach(st => stages.push(st));
  });
  let bekleyen = stages.filter(st => st.kalan > 1e-9).length;
  const yuk = {};
  let gun = pSonrakiIsGunu(baslangic, tatilSet), sayac = 0;
  while (bekleyen > 0 && sayac < PROJ_MAKS_GUN) {
    const cumBas = new Map(), tamamBas = new Map();
    stages.forEach(st => { cumBas.set(st, st.cum); tamamBas.set(st, st.kalan <= 1e-9); });
    makineListe.forEach((L, mk) => {
      let kalanGun = 1.0;
      const adaylar = L.subs.filter(sb => sb.rem > 1e-9);
      adaylar.sort((x, y) => {
        const bx = x.st.basladi ? 0 : 1, by = y.st.basladi ? 0 : 1; if (bx !== by) return bx - by;   // baslayan is once (kesintisiz)
        const t = (x.st.s.teslim || '9999').localeCompare(y.st.s.teslim || '9999'); if (t) return t;
        const n = String(x.st.s.no).localeCompare(String(y.st.s.no), 'tr'); if (n) return n;
        return y.st.ai - x.st.ai;
      });
      for (const sb of adaylar) {
        if (kalanGun <= 1e-9) break;
        const st = sb.st;
        let avail = Infinity;
        if (st.ai > 0) {
          const prev = st.s.stg[st.ai - 1];
          avail = Math.max(0, cumBas.get(prev) - st.cum);
          if (!st.basladi) {
            const esik = Math.min(PROJ_ESIK_GUN * st.capSum, st.kalan);
            if (!(avail >= esik - 1e-9 || (tamamBas.get(prev) && avail > 1e-9))) continue;
          }
        }
        const units = Math.min(sb.rem, avail, kalanGun * sb.cap);
        if (units <= 1e-9) continue;
        sb.rem -= units; st.cum += units; st.kalan -= units; kalanGun -= units / sb.cap;
        (yuk[mk] = yuk[mk] || { makine: L.makine, gunler: {} }).gunler[gun] = (yuk[mk].gunler[gun] || 0) + units / sb.cap;
        if (!st.basladi) { st.basladi = true; }
        if (st.bas === null) st.bas = gun;
        if (st.kalan <= 1e-6 && st.bit === null) { st.bit = gun; st.kalan = 0; bekleyen--; }
      }
    });
    gun = pSonrakiIsGunu(pGunEkle(gun, 1), tatilSet); sayac++;
  }
  const sonuc = {};
  sorted.forEach(s => {
    const son = s.stg.filter(st => st.a.kalan > 0).slice(-1)[0] || s.stg[s.stg.length - 1];
    const hepsi = s.stg.filter(st => st.a.kalan > 0).every(st => st.bit !== null);
    sonuc[s.id] = { bitis: hepsi ? (son.bit || null) : null, tamamlandi: hepsi,
      asamalar: s.stg.map(st => ({ sira: st.a.sira, bas: st.bas, bit: st.bit || null })) };
  });
  return { sonuc, yuk };
}

// --- siniflandirma (referans viewProjeksiyon ici): id -> 'gec' | 'riskli' | 'yeter' | 'hesaplanamaz' ---
export function siniflandir(veri, sT, sG) {
  const durum = {};
  veri.siparisler.forEach(s => {
    if (s.hesaplanamaz) { durum[s.id] = 'hesaplanamaz'; return; }
    const t = sT.sonuc[s.id], g = sG.sonuc[s.id];
    const gecT = !t.bitis || (s.teslim && pFarkGun(t.bitis, s.teslim) > 0);
    const gecG = !g.bitis || (s.teslim && pFarkGun(g.bitis, s.teslim) > 0);
    durum[s.id] = gecT ? 'gec' : gecG ? 'riskli' : 'yeter';
  });
  return durum;
}
