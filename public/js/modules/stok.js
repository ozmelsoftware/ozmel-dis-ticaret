// Stok — v2 modülü (v81 yeniden tasarım). Referans: viewStok + viewStokHammaddeSade +
// viewStokYariMamul + hammaddeStokBilgisiByKod + acikSiparislerIcinGerekliKalan (BİREBİR).
// Eski sipariş-seçmeli WIP zaman çizgisi KALDIRILDI — ekran kategori sekmeli ve sade.
//
// 3 sekme: Hammadde / Satınalınan Malzeme / Yarı Mamül (kategori ağaçtan türetilir — core/bom.js).
//   Hammadde/Satınalınan: Kod | Açıklama | Mevcut Stok | Açık Satınalma | Açık Siparişler İçin
//     Gerekli | Kalan (satır açılınca açık satınalma talepleri + açık sipariş kırılımı).
//     Mevcut = onaylı gelen − tüketilen (malzemenin birimi). Kalan = stok + satınalma − gerekli
//     (24 Kasım referansı, acikSatinalmaBilgisi).
//   Yarı Mamül: Kod | Üretilen (kendi siparişleri, son aşama) | Diğer Ürünlerin İhtiyacı | Kalan.
//
// 9 Aralık referansı (docs/referans-2026-12-14-brief.md) — hesap referansla BİREBİR:
//   - Ağaçtaki birim miktar = ham parça (boru, lama, kapak) adedi; 1 parça = materialWeight kg
//     (birimDonusum). Eski "tüp → parça adedi" dönüşümü kalktı.
//   - Tüketim SİPARİŞ bazında, siparişin kendi ürününün ağacından (siparisMalzemeKullanimi):
//     düğümde Tüketildiği Operasyon varsa o adımın iş emirleri, yoksa rotanın ilk adımı.
//     Operasyon eşleşmesi çeviri-duyarlı ad karşılaştırması (opKey) — "Kaynak" ⇄ "Welding".
//   - Hariç tarihlerin (stock-exclusions) üretimi hammaddeden düşmez ama kalan ihtiyaçtan düşer.
//   - Gelen = kalite onaylı girişler + sayım düzeltmeleri (stock-adjustments). Bir kalite
//     raporu birden çok girişi kapsar (purchaseReceiptIds).
//   - "Sayım" çekmecesi fiili miktarı alır, farkı tarihli düzeltme olarak yazar.
//
// i18n: bindLang render()'ı VERİ ÇEKMEDEN yeniden çağırır; kod/ad'lar sunucudan geldiği gibi.

import { resource, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { loadLookup } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO } from '../core/report.js';
import { createBom } from '../core/bom.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const exclApi = resource('stock-exclusions');
const adjApi = resource('stock-adjustments');

const mapProductFull = (r) => ({ id: r.id, code: r.code, name: r.name, type: r.type, unit: r.unit });

const S = { tab: 'hammadde', openRow: null };   // oturum boyu modül durumu

export async function viewStok(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let products, trees, orders, workOrders, routes, production, requests, receipts, inspections,
    operations, terms, exclusions, adjustments;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [products, trees, orders, workOrders, routes, production, requests, receipts, inspections,
      operations, terms, exclusions, adjustments] = await Promise.all([
      loadLookup('product-codes', mapProductFull),
      d('product-trees'), d('orders'), d('work-orders'), d('routes'), d('production'),
      d('purchase-requests'), d('purchase-receipts'), d('incoming-inspections'),
      d('operations'), d('terms'), d('stock-exclusions'), d('stock-adjustments'),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewStok(container) }));
    return;
  }

  // — Kod ⇄ ürün id eşlemeleri —
  const codeOf = (id) => products.byId.get(id)?.code || ('#' + id);
  const prodByCode = new Map();
  for (const p of products.rows) if (p.code) prodByCode.set(p.code, p);
  const descOf = (code) => prodByCode.get(code)?.name || '';
  const unitOf = (code) => (prodByCode.get(code)?.unit || '').toLowerCase();

  const bom = createBom(trees, (n) => codeOf(n.productCodeId));
  // Referans DB.urunAgaclari.find(...) İLK eşleşmeyi (en eski düğümü) alır; API listesi id DESC
  // gelir. Aynı malzeme ağaçlarda farklı ağırlıkla durabildiği için (ör. 11037) sıra önemli:
  // örnek düğüm / kök seçimi hep artan id sırasıyla yapılır.
  const nodesAsc = [...bom.nodes].sort((a, b) => a.id - b.id);
  const treeById = new Map(trees.map(n => [n.id, n]));   // ham satır (consumedOperation için)

  // — Üretim: iş emri id → kayıtlar —
  const prodByWo = new Map();
  for (const p of production) { if (!prodByWo.has(p.workOrderId)) prodByWo.set(p.workOrderId, []); prodByWo.get(p.workOrderId).push(p); }
  const woProduced = (woId) => (prodByWo.get(woId) || []).reduce((s, p) => s + (Number(p.actualQuantity) || 0), 0);
  const haric = new Set(exclusions.map(e => e.date));

  // — Rota: ürün id → {min, max} sıra (parseFloat: "1.1" gibi ondalık sıralar) —
  const seqByProduct = new Map();
  for (const r of routes) {
    const q = parseFloat(r.sequence);
    if (Number.isNaN(q)) continue;
    const e = seqByProduct.get(r.productCodeId) || { min: Infinity, max: -Infinity };
    e.min = Math.min(e.min, q); e.max = Math.max(e.max, q);
    seqByProduct.set(r.productCodeId, e);
  }
  const wosByOrder = new Map();
  for (const w of workOrders) { if (!wosByOrder.has(w.orderId)) wosByOrder.set(w.orderId, []); wosByOrder.get(w.orderId).push(w); }
  const orderStepProduced = (orderId, seq) => (wosByOrder.get(orderId) || []).reduce((s, w) =>
    (parseFloat(w.sequence) === seq) ? s + woProduced(w.id) : s, 0);

  // — Operasyon anahtarı (referans opAnahtar): Terimler'deki TR karşılığı ya da kendisi, küçük harf.
  //   İş emrindeki "Welding" ile ağaçtaki "Kaynak" (Terimler: Welding → Kaynak) eşleşir.
  const termTr = new Map();
  for (const tm of terms) if (tm.original && tm.translation) termTr.set(tm.original, tm.translation);
  const opKey = (name) => String(termTr.get(name) || name || '').trim().toLocaleLowerCase('tr');
  const opNameById = new Map(operations.map(o => [o.id, o.name]));

  // malzemeTuketimIsEmirleri — düğümün malzemesinin bu siparişte tüketildiği iş emirleri
  function tuketimIsEmirleri(order, node) {
    const wos = wosByOrder.get(order.id) || [];
    if (!wos.length) return [];
    const op = treeById.get(node.id)?.consumedOperation;
    if (op) {
      const hedef = opKey(op);
      const m = wos.filter(w => opKey(opNameById.get(w.operationId)) === hedef);
      if (m.length) return m;
    }
    const seq = seqByProduct.get(order.productCodeId);
    const ilk = seq && seq.min !== Infinity ? seq.min : Math.min(...wos.map(w => parseFloat(w.sequence) || 0));
    return wos.filter(w => (parseFloat(w.sequence) || 0) === ilk);
  }
  // malzemeTuketimUretimi — tümü (stok girişi dahil) / stoktan (hariç tarihler dışında)
  function tuketimUretimi(wos) {
    let tumu = 0, stoktan = 0;
    for (const w of wos) for (const p of (prodByWo.get(w.id) || [])) {
      const a = Number(p.actualQuantity) || 0;
      tumu += a; if (!haric.has(p.date)) stoktan += a;
    }
    return { tumu, stoktan };
  }
  // bomTumDugumler — kökün altındaki TÜM düğümler (ara ürün dahil) + kümülatif birim
  function tumDugumler(nodeId, carpan = 1) {
    return bom.children(nodeId).flatMap(c => {
      const k = carpan * (c.unitQuantity ?? 1);
      return [{ node: c, kum: k }, ...tumDugumler(c.id, k)];
    });
  }
  const rootByCode = new Map();
  for (const n of nodesAsc) if (n.parentId == null && !rootByCode.has(n.code)) rootByCode.set(n.code, n);
  // siparisMalzemeKullanimi — tam ihtiyaç / hammaddeden düşen (tuk) / üretilmiş sayılan (kapsanan)
  function malzemeKullanimi(order, code, yalnizYaprak) {
    const kok = rootByCode.get(codeOf(order.productCodeId));
    if (!kok) return null;
    let tam = 0, tuk = 0, kapsanan = 0, bulundu = false;
    for (const d of tumDugumler(kok.id)) {
      if (d.node.code !== code || (yalnizYaprak && !bom.isLeaf(d.node.id))) continue;
      bulundu = true;
      const u = tuketimUretimi(tuketimIsEmirleri(order, d.node));
      tam += d.kum * (Number(order.targetQuantity) || 0);
      tuk += d.kum * u.stoktan;
      kapsanan += d.kum * u.tumu;
    }
    return bulundu ? { tam, tuk, kapsanan } : null;
  }

  // — Giriş kalite durumu (referans girisKaliteDurumu): girişi kapsayan kalite kaydı yok →
  //   Bekliyor; Kabul → Uygun; Red → Uygun Değil; diğer → Bekliyor. v2'ye özgü 'Şartlı Kabul'
  //   Uygun sayılır (24 Kasım kararı). Bir kayıt birden çok girişi kapsar (purchaseReceiptIds).
  const inspByReceipt = new Map();   // receiptId → ilk kalite kaydı (referans .find)
  for (const i of inspections) {
    const ids = (i.purchaseReceiptIds && i.purchaseReceiptIds.length) ? i.purchaseReceiptIds
      : (i.purchaseReceiptId != null ? [i.purchaseReceiptId] : []);
    for (const rid of ids) if (!inspByReceipt.has(rid)) inspByReceipt.set(rid, i);
  }
  function kaliteDurumu(receiptId) {
    const sonuc = inspByReceipt.get(receiptId)?.overallResult;
    if (sonuc === 'Kabul' || sonuc === 'Şartlı Kabul') return 'Uygun';
    if (sonuc === 'Red') return 'Uygun Değil';
    return 'Bekliyor';
  }

  // — Onaylı gelen: kalite durumu Uygun olan girişler → request —
  const approvedByRequest = new Map();   // requestId → onaylı miktar toplamı
  for (const rc of receipts) {
    if (kaliteDurumu(rc.id) !== 'Uygun' || rc.purchaseRequestId == null) continue;
    approvedByRequest.set(rc.purchaseRequestId, (approvedByRequest.get(rc.purchaseRequestId) || 0) + (Number(rc.quantity) || 0));
  }
  const orderById = new Map(orders.map(o => [o.id, o]));

  // — Bir malzeme kodunun örnek yaprak düğümü → verim (h) —
  function leafYield(code) {
    const leaf = nodesAsc.find(n => n.code === code && bom.isLeaf(n.id));
    return leaf ? bom.nodeYield(leaf) : null;
  }
  const agirlikOf = (h) => (h && h.materialWeight > 0 ? h.materialWeight : null);
  // birimDonusum — referans birebir (9 Aralık): kg girişi → parça = kg / ağırlık; diğer birimler
  // (tüp, boru, adet, pcs, boş) parça adedidir → kg = adet × ağırlık.
  function birimDonusum(miktar, birim, h) {
    const b = String(birim || '').toLowerCase().trim();
    const agirlik = agirlikOf(h);
    if (b.includes('kg')) return { kg: miktar, adet: agirlik ? miktar / agirlik : 0 };
    return { kg: agirlik ? miktar * agirlik : 0, adet: miktar };
  }

  // — Sayım düzeltmeleri (referans stokDuzeltmeler / stokDuzeltmeToplami) —
  const adjByProduct = new Map();
  for (const a of adjustments) { if (!adjByProduct.has(a.productCodeId)) adjByProduct.set(a.productCodeId, []); adjByProduct.get(a.productCodeId).push(a); }
  const duzeltmeler = (code) => [...(adjByProduct.get(prodByCode.get(code)?.id) || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  function duzeltmeToplami(code) {
    const ag = agirlikOf(leafYield(code));
    const top = duzeltmeler(code).reduce((s, d) => s + (Number(d.quantity) || 0), 0);
    return unitOf(code) === 'kg' ? { kg: top, adet: ag ? top / ag : 0 } : { kg: ag ? top * ag : 0, adet: top };
  }

  // — hammaddeStokBilgisiByKod (referans birebir) —
  function stokByCode(code) {
    const matId = prodByCode.get(code)?.id;
    const h = leafYield(code);
    let gelenKg = 0, gelenAdet = 0;
    const bagliSiparisler = new Set();
    for (const req of requests) {
      if (req.materialCodeId !== matId) continue;
      const onaylanan = approvedByRequest.get(req.id) || 0;
      const dd = birimDonusum(onaylanan, req.unit, h);
      gelenKg += dd.kg; gelenAdet += dd.adet;
      if (req.orderId != null) { const o = orderById.get(req.orderId); if (o) bagliSiparisler.add(o.orderNo); }
    }
    const duz = duzeltmeToplami(code);
    gelenKg += duz.kg; gelenAdet += duz.adet;
    // Tüketim her siparişin kendi ürününün ağacından (iş emrindeki ürün kodundan bağımsız).
    let tuketilen = 0;
    for (const o of orders) { const k = malzemeKullanimi(o, code, true); if (k) tuketilen += k.tuk; }
    const agirlik = agirlikOf(h);
    const tuketilenKg = agirlik ? tuketilen * agirlik : (unitOf(code) === 'kg' ? tuketilen : 0);
    const yuv = (n) => Math.round(n * 1000) / 1000;
    return {
      code, gelenKg: yuv(gelenKg), gelenAdet: yuv(gelenAdet),
      tuketilenKg: yuv(tuketilenKg), tuketilenAdet: yuv(tuketilen),
      netKg: yuv(gelenKg - tuketilenKg), netAdet: yuv(gelenAdet - tuketilen),
      bagliSiparisler: [...bagliSiparisler],
    };
  }

  // — acikSiparislerIcinGerekliKalan (referans birebir) — açık siparişlerin henüz üretilmemiş
  //   kalan ihtiyacı (üretilmiş sayılan = hariç tarihler dahil). kg malzemede × ağırlık.
  function gerekliKalan(code) {
    const kgBazli = unitOf(code) === 'kg';
    const ornek = nodesAsc.find(n => n.code === code);
    const agirlik = ornek && ornek.materialWeight > 0 ? ornek.materialWeight : null;
    const yalnizYaprak = bom.category(code) !== 'Yarı Mamül';
    let toplam = 0;
    const detay = [];
    for (const order of orders) {
      if (order.status === 'Tamamlandı') continue;
      const k = malzemeKullanimi(order, code, yalnizYaprak);
      if (!k) continue;
      let kalan = Math.max(0, k.tam - k.kapsanan);
      if (kgBazli && agirlik) kalan *= agirlik;
      if (kalan > 0.0001) { toplam += kalan; detay.push({ orderId: order.id, orderNo: order.orderNo, kalan: Math.round(kalan * 100) / 100 }); }
    }
    return { toplam: Math.round(toplam * 100) / 100, detay };
  }

  // — acikSatinalmaBilgisi (referans birebir, 24 Kasım) — talep edilip henüz stoğa girmemiş miktar:
  //   yolda = talep − gelen (girişi yapılmış) miktar; kalite bekleyen = girişi yapılmış ama kalite
  //   kontrolü Bekliyor (stokta sayılmıyor). Red girişler sayılmaz. Stok birimine (kg / adet) çevrilir.
  const receiptsByRequest = new Map();   // requestId → girişler
  for (const rc of receipts) {
    if (rc.purchaseRequestId == null) continue;
    if (!receiptsByRequest.has(rc.purchaseRequestId)) receiptsByRequest.set(rc.purchaseRequestId, []);
    receiptsByRequest.get(rc.purchaseRequestId).push(rc);
  }
  function acikSatinalma(code) {
    const matId = prodByCode.get(code)?.id;
    const kgBazli = unitOf(code) === 'kg';
    const h = leafYield(code);
    const cevir = (m, birim) => { const d = birimDonusum(m, birim, h); return kgBazli ? d.kg : d.adet; };
    const r2 = (n) => Math.round(n * 100) / 100;
    const qty = (list) => list.reduce((sum, rc) => sum + (Number(rc.quantity) || 0), 0);
    let toplam = 0;
    const detay = [];
    if (matId == null) return { toplam: 0, detay };
    for (const req of requests) {
      if (req.materialCodeId !== matId) continue;
      const rcs = receiptsByRequest.get(req.id) || [];
      const gelen = qty(rcs);
      const bekleyenKalite = qty(rcs.filter(rc => kaliteDurumu(rc.id) === 'Bekliyor'));
      const yolda = Math.max(0, (Number(req.quantity) || 0) - gelen);
      const ham = yolda + bekleyenKalite;
      if (ham <= 0.0005) continue;
      const v = cevir(ham, req.unit);
      if (!(v > 0.0005)) continue;
      toplam += v;
      const o = req.orderId != null ? orderById.get(req.orderId) : null;
      detay.push({ miktar: r2(v), yolda: r2(cevir(yolda, req.unit)), kalite: r2(cevir(bekleyenKalite, req.unit)),
        tedarikci: req.supplier || '', beklenen: req.expectedDate || '', orderId: o ? o.id : null, siparis: o?.orderNo || '' });
    }
    detay.sort((a, b) => String(a.beklenen || '9999').localeCompare(String(b.beklenen || '9999')));
    return { toplam: r2(toplam), detay };
  }

  render();
  bindLang(container, render);

  function render() {
    const kategoriler = bom.codesByCategory();
    if (trees.length === 0) {
      container.innerHTML = headHTML() + emptyBox(t('stok.emptyNoTree'), t('stok.emptyNoTreeHint'));
      return;
    }
    const tabBar = `
      <div class="panel"><div class="panel-body" style="display:flex;gap:8px;flex-wrap:wrap;">
        ${tabBtn('hammadde', t('stok.tabRaw'), kategoriler['Hammadde'].length)}
        ${tabBtn('satinalinan', t('stok.tabBought'), kategoriler['Satınalınan Malzeme'].length)}
        ${tabBtn('yarimamul', t('stok.tabSemi'), kategoriler['Yarı Mamül'].length)}
      </div></div>`;
    const bodyHTML = S.tab === 'yarimamul'
      ? renderYariMamul(kategoriler['Yarı Mamül'])
      : renderHammadde(kategoriler[S.tab === 'hammadde' ? 'Hammadde' : 'Satınalınan Malzeme']) + renderHaric();

    container.innerHTML = headHTML() + tabBar + bodyHTML;
    bindEvents();
  }

  function headHTML() {
    return `
      <div class="module-head"><div>
        <h2>${esc(t('menu.stok'))}</h2>
        <div class="text-muted" style="font-size:13.5px; margin-top:6px;">${esc(t('stok.subtitle'))}</div>
      </div></div>`;
  }

  function tabBtn(id, label, n) {
    return `<button class="btn ${S.tab === id ? 'btn-primary' : 'btn-ghost'}" data-tab="${id}">${esc(label)} (${n})</button>`;
  }

  // Hammadde / Satınalınan (ortak tablo) — viewStokHammaddeSade
  function renderHammadde(codes) {
    if (!codes.length) return `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('stok.emptyCat'))}</div></div>`;
    const rows = codes.map(code => {
      const bilgi = stokByCode(code);
      const kgBazli = unitOf(code) === 'kg';
      const birim = kgBazli ? t('stok.kg') : t('stok.piece');
      const mevcut = kgBazli ? bilgi.netKg : bilgi.netAdet;
      const gerekli = gerekliKalan(code);
      const satin = acikSatinalma(code);
      const kalan = Math.round((mevcut + satin.toplam - gerekli.toplam) * 100) / 100;
      const stoklaYetmez = (mevcut - gerekli.toplam) < -0.005;
      const acik = S.openRow === code;
      const duz = duzeltmeler(code);
      const duzMiktar = Math.round(duz.reduce((s, d) => s + (Number(d.quantity) || 0), 0) * 100) / 100;
      const expandable = gerekli.detay.length > 0 || satin.detay.length > 0 || duz.length > 0;
      // ≈ karşılık (referans): kg malzemede ham parça (tüp) sayısı, adet malzemede kg.
      const agirlik = agirlikOf(leafYield(code));
      const karsilik = (v) => agirlik ? `<div class="stok-sub">${esc(kgBazli
        ? t('stok.approxTubes', { n: fmtTr(Math.round(v / agirlik * 10) / 10) })
        : t('stok.approxKg', { n: fmtTr(Math.round(v * agirlik)) }))}</div>` : '';
      const isaret = (n) => (n > 0 ? '+' : '') + fmtTr(n);
      const kalanColor = kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)';
      const dash = t('common.dash');
      const satinHTML = satin.detay.length ? `<div class="stok-dt-title">${esc(t('stok.dtPurchase'))}</div>`
        + satin.detay.map(d => `<div class="stok-po">
            <span class="mono stok-po-qty">${esc(fmtTr(d.miktar))} ${esc(birim)}</span>
            <span class="stok-po-sup">${esc(d.tedarikci || dash)}</span>
            <span class="mono stok-po-date">${esc(d.beklenen ? t('stok.expected', { date: fmtDateTR(d.beklenen) }) : t('stok.noDate'))}</span>
            <span class="mono stok-po-ord">${d.orderId != null ? `<a class="xlink" href="#orders?id=${d.orderId}">${esc(d.siparis)}</a>` : esc(t('stok.general'))}</span>
            <span class="stok-po-note">${d.kalite > 0 ? esc(t('stok.qcPending', { n: fmtTr(d.kalite), unit: birim })) : ''}</span>
          </div>`).join('')
        + (gerekli.detay.length ? `<div class="stok-dt-title stok-dt-next">${esc(t('stok.dtNeeded'))}</div>` : '') : '';
      const duzHTML = duz.length ? `<div class="stok-dt-title stok-dt-next">${esc(t('stok.dtAdjust'))}</div>`
        + duz.map(d => `<div class="stok-adj">
            <span class="mono">${esc(fmtDateTR(d.date))}</span>
            <span class="mono stok-adj-qty">${esc(isaret(Number(d.quantity) || 0))} ${esc(d.unit === 'kg' ? t('stok.kg') : t('stok.piece'))}</span>
            <span class="stok-adj-note">${esc(d.note || '')}</span>
            ${canWrite ? `<button class="btn btn-ghost btn-sm" data-adj-del="${d.id}">${esc(t('action.delete'))}</button>` : ''}
          </div>`).join('') : '';
      const detayHTML = (acik && expandable) ? `
        <tr><td colspan="${canWrite ? 7 : 6}" style="background:var(--color-surface-2, var(--color-neutral-100)); padding:10px 20px;">
          ${satinHTML}
          ${gerekli.detay.map(dt => `<div style="display:flex;justify-content:space-between;max-width:320px;padding:3px 0;font-size:13px;">
            <a class="xlink mono" href="#orders?id=${dt.orderId}">${esc(dt.orderNo || '')}</a>
            <span class="mono">${esc(fmtTr(dt.kalan))} ${esc(birim)}</span>
          </div>`).join('')}
          ${duzHTML}
        </td></tr>` : '';
      return `
        <tr${expandable ? ` class="stok-expandable" data-row="${esc(code)}" style="cursor:pointer;"` : ''}>
          <td class="mono"><b>${esc(code)}</b></td>
          <td>${esc(descOf(code))}</td>
          <td class="mono" style="text-align:right;"><span style="white-space:nowrap;">${esc(fmtTr(mevcut))} ${esc(birim)}</span>${karsilik(mevcut)}${duz.length ? `<div class="stok-sub">${esc(t('stok.adjustHint', { n: isaret(duzMiktar), unit: birim }))}</div>` : ''}</td>
          <td class="mono" style="text-align:right;">${satin.toplam > 0 ? `${esc(fmtTr(satin.toplam) + ' ' + birim)}${karsilik(satin.toplam)}<div class="stok-sub">${esc(t('stok.requests', { n: satin.detay.length }))}</div>` : '<span class="text-muted">—</span>'}</td>
          <td class="mono" style="text-align:right;">${gerekli.toplam > 0 ? esc(fmtTr(gerekli.toplam) + ' ' + birim) : '<span class="text-muted">—</span>'} ${expandable ? `<span class="text-muted">${acik ? '▾' : '▸'}</span>` : ''}</td>
          <td class="mono" style="text-align:right;"><b style="color:${kalanColor};">${esc(fmtTr(kalan))} ${esc(birim)}</b>${kalan >= 0 && stoklaYetmez && satin.toplam > 0 ? `<div class="stok-sub stok-warn">${esc(t('stok.waitPurchase'))}</div>` : ''}</td>
          ${canWrite ? `<td style="text-align:right;"><button class="btn btn-ghost btn-sm" data-count="${esc(code)}">${esc(t('stok.count'))}</button></td>` : ''}
        </tr>${detayHTML}`;
    }).join('');
    return `
      <div class="panel"><div class="table-wrap" style="overflow-x:auto;"><table class="table">
        <thead><tr>
          <th>${esc(t('stok.colCode'))}</th><th>${esc(t('stok.colDesc'))}</th>
          <th style="text-align:right;">${esc(t('stok.colCurrent'))}</th>
          <th style="text-align:right;">${esc(t('stok.colPurchase'))}</th>
          <th style="text-align:right;">${esc(t('stok.colNeeded'))}</th>
          <th style="text-align:right;">${esc(t('stok.colRemain'))}<div class="stok-th-hint">${esc(t('stok.remainHint'))}</div></th>
          ${canWrite ? '<th></th>' : ''}
        </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  // Stok hesabına dahil edilmeyen tarihler — referans stokHaricPaneli. Kayıt/adet o günün
  // üretiminden canlı sayılır.
  function renderHaric() {
    const liste = [...exclusions].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const ozet = (d) => { const ps = production.filter(p => p.date === d); return { n: ps.length, adet: ps.reduce((s, p) => s + (Number(p.actualQuantity) || 0), 0) }; };
    const tablo = liste.length === 0 ? `<div class="text-muted" style="font-size:13px;">${esc(t('stok.exclEmpty'))}</div>` : `
      <div class="table-wrap" style="overflow-x:auto;"><table class="table">
        <thead><tr><th>${esc(t('field.date'))}</th><th style="text-align:right;">${esc(t('stok.exclRecords'))}</th><th style="text-align:right;">${esc(t('stok.exclQty'))}</th><th>${esc(t('stok.colDesc'))}</th>${canWrite ? '<th></th>' : ''}</tr></thead>
        <tbody>${liste.map(h => { const z = ozet(h.date); return `<tr>
          <td class="mono">${esc(fmtDateTR(h.date))}</td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(z.n))}</td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(Math.round(z.adet)))}</td>
          <td style="font-size:12.5px;white-space:normal;">${esc(h.note || '')}</td>
          ${canWrite ? `<td style="text-align:right;"><button class="btn btn-ghost btn-sm" data-excl-del="${h.id}">${esc(t('stok.exclInclude'))}</button></td>` : ''}
        </tr>`; }).join('')}</tbody></table></div>`;
    const form = canWrite ? `<div class="stok-excl-form">
        <input type="date" class="input" id="stok-excl-date" aria-label="${esc(t('field.date'))}">
        <input type="text" class="input" id="stok-excl-note" placeholder="${esc(t('stok.exclNotePh'))}">
        <button class="btn btn-ghost btn-sm" id="stok-excl-add">${esc(t('stok.exclAdd'))}</button>
      </div>` : '';
    return `<div class="panel" style="margin-top:16px;">
      <div class="panel-body">
        <div style="font-weight:600;">${esc(t('stok.exclTitle'))}</div>
        <div class="text-muted" style="font-size:12.5px;margin:4px 0 10px;">${esc(t('stok.exclHint'))}</div>
        ${tablo}${form}
      </div></div>`;
  }

  // Yarı Mamül — viewStokYariMamul
  function renderYariMamul(codes) {
    if (!codes.length) return `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('stok.emptySemi'))}</div></div>`;
    const rows = codes.map(code => {
      const productId = prodByCode.get(code)?.id;
      const seq = productId != null ? seqByProduct.get(productId) : null;
      const sonSira = seq && seq.max !== -Infinity ? seq.max : null;
      let uretilen = 0;
      if (sonSira != null) for (const o of orders) if (o.productCodeId === productId && o.status !== 'Tamamlandı') uretilen += orderStepProduced(o.id, sonSira);
      const gerekli = gerekliKalan(code);
      const kalan = Math.round((uretilen - gerekli.toplam) * 100) / 100;
      const kalanColor = kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)';
      const piece = t('stok.piece');
      return `
        <tr>
          <td class="mono"><b>${esc(code)}</b></td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(uretilen))} ${esc(piece)}</td>
          <td class="mono" style="text-align:right;">${gerekli.toplam > 0 ? esc(fmtTr(gerekli.toplam) + ' ' + piece) : '<span class="text-muted">—</span>'}</td>
          <td class="mono" style="text-align:right;"><b style="color:${kalanColor};">${esc(fmtTr(kalan))} ${esc(piece)}</b></td>
        </tr>`;
    }).join('');
    return `
      <div class="panel"><div class="panel-body text-muted" style="font-size:12.5px;">${esc(t('stok.semiHint'))}</div>
        <div class="table-wrap" style="overflow-x:auto;"><table class="table">
          <thead><tr>
            <th>${esc(t('stok.colCode'))}</th>
            <th style="text-align:right;">${esc(t('stok.colSemiProduced'))}</th>
            <th style="text-align:right;">${esc(t('stok.colSemiNeeded'))}</th>
            <th style="text-align:right;">${esc(t('stok.colRemain'))}</th>
          </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function emptyBox(title, hint) {
    return `<div class="panel"><div class="panel-body" style="text-align:center;padding:48px 24px;">
      <div style="font-size:18px;font-weight:600;">${esc(title)}</div>
      <div class="text-muted" style="margin-top:8px;font-size:14px;">${esc(hint)}</div></div></div>`;
  }

  function bindEvents() {
    container.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; S.openRow = null; render(); }));
    container.querySelectorAll('.stok-expandable').forEach(tr => tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;   // bağlantı / düğme tıklaması satırı açmasın
      const code = tr.dataset.row; S.openRow = S.openRow === code ? null : code; render();
    }));
    if (!canWrite) return;
    container.querySelectorAll('[data-count]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); openSayim(b.dataset.count); }));
    container.querySelectorAll('[data-adj-del]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); removeAdjustment(Number(b.dataset.adjDel)); }));
    container.querySelectorAll('[data-excl-del]').forEach(b => b.addEventListener('click', () => removeExclusion(Number(b.dataset.exclDel))));
    container.querySelector('#stok-excl-add')?.addEventListener('click', addExclusion);
  }

  // Yazma sonrası: veriyi yeniden çek (hesap tüm listelere bağlı) ve açık sekme/satırı koru.
  async function refresh() { await viewStok(container); }

  async function guarded(fn, okMsg) {
    try { await fn(); toast(okMsg, 'success'); }
    catch (e) {
      const msg = e instanceof ValidationError ? Object.values(e.errors || {})[0] || e.message : e.message;
      toast(msg || t('err.GENERIC'), 'danger'); return;
    }
    await refresh();
  }

  async function addExclusion() {
    const date = container.querySelector('#stok-excl-date')?.value;
    const note = (container.querySelector('#stok-excl-note')?.value || '').trim();
    if (!date) { toast(t('stok.exclPickDate'), 'danger'); return; }
    if (exclusions.some(h => h.date === date)) { toast(t('stok.exclDup'), 'danger'); return; }
    await guarded(() => exclApi.create({ date, note: note || t('stok.exclManual') }), t('stok.exclAdded'));
  }

  async function removeExclusion(id) {
    const ok = await confirmDialog({ title: t('stok.exclInclude'), body: t('stok.exclIncludeBody'), confirmLabel: t('stok.exclInclude') });
    if (!ok) return;
    await guarded(() => exclApi.remove(id), t('stok.exclRemoved'));
  }

  async function removeAdjustment(id) {
    const ok = await confirmDialog({ title: t('stok.adjDelTitle'), body: t('stok.adjDelBody'), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    await guarded(() => adjApi.remove(id), t('stok.adjDeleted'));
  }

  // Sayım (referans openStokSayimModal): fiili miktar girilir, fark (sayılan − sistem net)
  // tarihli düzeltme olarak yazılır. Geçmiş üretim/tüketim kayıtları değişmez.
  function openSayim(code) {
    const kgBazli = unitOf(code) === 'kg';
    const unit = kgBazli ? 'kg' : 'adet';
    const birim = kgBazli ? t('stok.kg') : t('stok.piece');
    const b = stokByCode(code);
    const net = kgBazli ? b.netKg : b.netAdet;
    const gelen = kgBazli ? b.gelenKg : b.gelenAdet;
    const tuk = kgBazli ? b.tuketilenKg : b.tuketilenAdet;
    const head = document.createElement('div');
    head.innerHTML = `<div class="ss-ship-info">${esc(descOf(code))}</div>
      <div class="text-muted" style="font-size:13px;margin-top:4px;">${esc(t('stok.countInfo', { net: fmtTr(net), in: fmtTr(gelen), out: fmtTr(tuk), unit: birim }))}</div>`;
    const preview = document.createElement('div');
    preview.className = 'stok-count-preview';
    const fark = (v) => Math.round((v - net) * 1000) / 1000;
    const fields = [
      { type: 'component', name: '_info', label: '', component: { el: head, getValue: () => undefined } },
      { name: 'counted', label: () => t('stok.countCounted', { unit: birim }), type: 'number', step: 'any', required: true },
      { name: 'date', label: () => t('field.date'), type: 'date', required: true },
      { name: 'note', label: () => t('stok.countNote'), type: 'text', placeholder: () => t('stok.countNotePh') },
      { type: 'component', name: '_preview', label: '', component: { el: preview, getValue: () => undefined } },
    ];
    const dr = openDrawer({
      title: () => t('stok.countTitle', { code }),
      submitLabel: () => t('action.save'),
      values: { counted: '', date: fmtISO(new Date()), note: '' },
      fields,
      onSubmit: async (v) => {
        const sayilan = parseFloat(v.counted);
        if (Number.isNaN(sayilan)) throw new ValidationError('', { counted: t('stok.countRequired') });
        const f = fark(sayilan);
        if (Math.abs(f) < 0.0005) return { same: true };
        return (await adjApi.create({ productCodeId: prodByCode.get(code)?.id, date: v.date, quantity: f, unit,
          systemNet: net, counted: sayilan, note: v.note })).data;
      },
      onSaved: async (saved) => {
        toast(saved && saved.same ? t('stok.countSame') : t('stok.countSaved'), 'success');
        await refresh();
      },
    });
    const inp = dr.el.querySelector('input[type="number"]');   // tek sayı alanı: sayılan
    inp?.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      preview.textContent = Number.isNaN(v) ? '' : t('stok.countPreview', { diff: (fark(v) > 0 ? '+' : '') + fmtTr(fark(v)), net: fmtTr(net), counted: fmtTr(v), unit: birim });
    });
  }
}
