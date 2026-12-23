// Stok hesabı — Stok ekranı (stok.js) ile Yönetim Raporu'nun (yonetimRaporu.js) ORTAK modeli.
// 17 Aralık: stok.js içinden aynen taşındı (davranış değişmedi; 11-02 ve 12-16 altın değer
// karşılaştırmaları bununla yapıldı). Referans mantığı ve kararlar için stok.js başlığına bakın.

import { resource } from './api.js';
import { loadLookup } from './lookups.js';
import { createBom } from './bom.js';

const mapProductFull = (r) => ({ id: r.id, code: r.code, name: r.name, type: r.type, unit: r.unit });

// Stok hesabının ihtiyaç duyduğu tüm listeler (hepsi listAll).
export async function loadStokData() {
  const d = (n) => resource(n).listAll().then(r => r.data);
  const [products, trees, orders, workOrders, routes, production, requests, receipts, inspections,
    operations, terms, exclusions, adjustments] = await Promise.all([
    loadLookup('product-codes', mapProductFull),
    d('product-trees'), d('orders'), d('work-orders'), d('routes'), d('production'),
    d('purchase-requests'), d('purchase-receipts'), d('incoming-inspections'),
    d('operations'), d('terms'), d('stock-exclusions'), d('stock-adjustments'),
  ]);
  return { products, trees, orders, workOrders, routes, production, requests, receipts, inspections,
    operations, terms, exclusions, adjustments };
}

export function createStokModel(data) {
  const { products, trees, orders, workOrders, routes, production, requests, receipts, inspections,
    operations, terms, exclusions, adjustments } = data;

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
    let toplam = 0, kaliteToplam = 0;
    const detay = [];
    if (matId == null) return { toplam: 0, kalite: 0, detay };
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
      kaliteToplam += cevir(bekleyenKalite, req.unit) || 0;
      const o = req.orderId != null ? orderById.get(req.orderId) : null;
      detay.push({ miktar: r2(v), yolda: r2(cevir(yolda, req.unit)), kalite: r2(cevir(bekleyenKalite, req.unit)),
        tedarikci: req.supplier || '', beklenen: req.expectedDate || '', orderId: o ? o.id : null, siparis: o?.orderNo || '' });
    }
    detay.sort((a, b) => String(a.beklenen || '9999').localeCompare(String(b.beklenen || '9999')));
    // kalite: toplam'ın girişi YAPILMIŞ ama kalite onayı bekleyen kısmı (yolda değil, fabrikada)
    return { toplam: r2(toplam), kalite: r2(kaliteToplam), detay };
  }

  // Hammadde / Satınalınan satırı (Stok tablosu ve Yönetim Raporu aynı rakamı gösterir).
  function hammaddeSatiri(code) {
    const bilgi = stokByCode(code);
    const kgBazli = unitOf(code) === 'kg';
    const mevcut = kgBazli ? bilgi.netKg : bilgi.netAdet;
    const gerekli = gerekliKalan(code);
    const satin = acikSatinalma(code);
    const kalan = Math.round((mevcut + satin.toplam - gerekli.toplam) * 100) / 100;
    const stoklaYetmez = (mevcut - gerekli.toplam) < -0.005;
    // Girişi yapılmış, kalite onayı bekleyen miktarla yetiyor mu (23 Aralık) — öyleyse sorun
    // satın almada değil kalite onayında; "istek gelmeden yetmez" denmez.
    const kaliteyleYeter = stoklaYetmez && (mevcut + satin.kalite - gerekli.toplam) >= -0.005;
    return { code, kgBazli, bilgi, mevcut, gerekli, satin, kalan, stoklaYetmez, kaliteyleYeter };
  }

  // Yarı Mamül satırı — kendi açık siparişlerinin son adımında üretilen − diğer ürünlerin ihtiyacı.
  function yariMamulSatiri(code) {
    const productId = prodByCode.get(code)?.id;
    const seq = productId != null ? seqByProduct.get(productId) : null;
    const sonSira = seq && seq.max !== -Infinity ? seq.max : null;
    let uretilen = 0;
    if (sonSira != null) for (const o of orders) if (o.productCodeId === productId && o.status !== 'Tamamlandı') uretilen += orderStepProduced(o.id, sonSira);
    const gerekli = gerekliKalan(code);
    const kalan = Math.round((uretilen - gerekli.toplam) * 100) / 100;
    return { code, uretilen, gerekli, kalan };
  }

  return {
    prodByCode, codeOf, descOf, unitOf, bom, leafYield, agirlikOf, duzeltmeler,
    stokByCode, gerekliKalan, acikSatinalma, hammaddeSatiri, yariMamulSatiri,
    kategoriler: () => bom.codesByCategory(),
  };
}
