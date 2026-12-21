// _orderReport.js — sipariş özeti (ortak): ilerleme, tahmini bitiş, gecikme/kapasite riski.
// Satış Siparişleri (liste + ayrıntı) ve Satış Raporları paylaşır.
// Referans (docs/referans/2026-09-30.html): orderStats, workOrderStats, productDailyTarget,
// siparisTamamlandiMi, siparisSevkEdildiMi. Yeni tasarımda (21.12.2026) Rapor modalı ve
// açılır rapor gövdesi kalktı (orderReportBody/orderStatus/woLabel silindi); rozet önceliği
// Satış Raporları'nda (kindOf) aynı sırayla duruyor.
//
// ctx: ortak veri + yardımcılar — çağıran bir kez kurar, her sipariş için geçer:
//   { woByOrder:Map, producedByWo:Map, production:[], plans:[], today:Date,
//     getCapacity:fn, productBottleneck:fn, products, ops, centers }   // lookups: .byId / .label
//
// İlerleme/hedef YALNIZ SON rota adımından (müşteriye giden bitmiş ürün son adımdan çıkar).
// İKİ AYRI kapasite: (a) ETA yedek hızı = O ADIMIN kapasitesi (getCapacity); (b) Kapasite
// Yetersiz rozeti = ürünün DARBOĞAZ kapasitesi (productBottleneck). Karıştırma.

import { parseISO, addDays } from '../core/report.js';
import { estimateCompletion } from '../core/eta.js';

// Bir iş emrinin (adımın) kendi kapasitesi — ETA yedek hızı (referans capForStep).
function stepCapOf(order, w, ctx) {
  return ctx.getCapacity(order.productCodeId, w.workCenterId, w.operationId)?.capacity ?? null;
}

// Referans orderStats: son adım iş emirlerinden ilerleme + ETA + kapasite/gecikme riski.
export function orderSummary(order, ctx) {
  const wos = ctx.woByOrder.get(order.id) || [];
  // SAPMA 1 (düzeltildi): son adım = iş emirlerinin EN BÜYÜK sequence'i (referans maxSira),
  // ürünün rotasındaki en büyük sequence DEĞİL. Şu an sonuç aynı; rotaya adım eklenirse ayrışır.
  const lastSeq = wos.length ? wos.reduce((m, w) => Math.max(m, Number(w.sequence) || 0), -Infinity) : null;
  const lastWos = lastSeq == null ? [] : wos.filter(w => Number(w.sequence) === lastSeq);
  const hedef = lastWos.reduce((s, w) => s + (Number(w.targetQuantity) || 0), 0);
  const uretilen = lastWos.reduce((s, w) => s + (ctx.producedByWo.get(w.id) || 0), 0);
  const kalan = Math.max(0, hedef - uretilen);
  const pct = hedef > 0 ? Math.round(uretilen / hedef * 100) : 0;   // hesapKatalog: orderLastStepPct
  // Hesaplanan tamamlanma — YALNIZ ETA etiketi/eta atlaması için (rozet DEĞİL; rozet
  // Tamamlandı'yı yalnız sipariş durumundan alır). 20.000/20.000 ama durumu Aktif olan
  // sipariş "Zamanında" rozeti alır, bitiş kutusunda "Tamamlandı" yazar — referans böyle.
  const doneByProduction = hedef > 0 && uretilen >= hedef;

  // SAPMA 2 (düzeltildi): ETA yedek hızı = O ADIMIN kapasitesi (referans capForStep/
  // getCapacity(ürün, iş merkezi, operasyon)), ürün darboğazı DEĞİL. Makine planı varsa
  // plan-bazlı ETA önceliklidir (estimateCompletion opts.plans). Üretimi/planı olmayan adımda
  // adım kapasitesine düşer, böylece başlamamış siparişte de ETA dolu.
  let eta = null;
  if (wos.length && !doneByProduction) {
    for (const w of lastWos) {
      const est = estimateCompletion(w, ctx.production, { today: ctx.today, fallbackRate: stepCapOf(order, w, ctx), plans: ctx.plans });
      if (est.etaDate && (!eta || est.etaDate > eta)) eta = est.etaDate;
    }
  }
  const due = order.requestedDeliveryDate ? parseISO(order.requestedDeliveryDate) : null;
  // Gecikme Riski: son adımın en geç ETA'sı > siparişin istenen teslim tarihi. Referansın
  // geçerli workOrderStats'ı (2. tanım) da siparişin teslim tarihine bakar — hesap doğru.
  const riskli = !!(eta && due && eta > due);
  // Kapasite Yetersiz (AYRI kapasite): başlangıç + ⌈hedef / DARBOĞAZ kapasitesi⌉ gün > istenen
  // teslim (referans feasible === false). Sipariş hedefi kullanılır (son adım toplamı değil).
  const bottleneckCap = ctx.productBottleneck(order.productCodeId).bottleneck?.capacity ?? null;
  const orderTarget = Number(order.targetQuantity) || 0;
  const start = order.startDate ? parseISO(order.startDate) : ctx.today;
  let gerekliGun = null, planFinish = null, kapasiteYetersiz = false;
  if (bottleneckCap > 0 && orderTarget > 0) {
    gerekliGun = Math.ceil(orderTarget / bottleneckCap);
    planFinish = addDays(start, gerekliGun);
    if (due) kapasiteYetersiz = planFinish > due;
  }
  return { wos, lastWos, hedef, uretilen, kalan, pct, doneByProduction, bottleneckCap, eta, due,
    riskli, gerekliGun, planFinish, kapasiteYetersiz, isEmriVar: wos.length > 0 };
}

// Referans siparisTamamlandiMi: siparişin HER adımı (iş emri) hedefine ulaştı mı — üretimden
// hesaplanır, sipariş durumuna bakmaz. İş emri yoksa false. (Satış Siparişleri "sevke hazır"
// rozeti + Satış Raporları panosu.)
export function uretimBittiMi(order, ctx) {
  const wos = ctx.woByOrder.get(order.id) || [];
  return wos.length > 0 && wos.every(w => {
    const tgt = Number(w.targetQuantity) || 0;
    return tgt > 0 && (ctx.producedByWo.get(w.id) || 0) >= tgt;
  });
}

// Referans siparisSevkEdildiMi (24 Kasım): sevk tarihi var ya da durum Tamamlandı.
export function sevkEdildiMi(order) {
  return !!order.shippedAt || order.status === 'Tamamlandı';
}
