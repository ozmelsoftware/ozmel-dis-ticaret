// Satış Siparişleri — yeni tasarım (Claude Design, ekran 16; docs/yeni-tasarim-brief.md).
// İlk sürüm: Satis-Siparisleri-v2.dc.html, referans v78 viewSatisSiparisleri. Aynı `orders`
// tablosunu source='satis' görünümüyle okur (Üretim Siparişleri ile aynı kayıtlar). Migration yok.
//
// Liste: sayaç = filtre (Açık, İş emri bekliyor, Gecikme riski, Sevke hazır, Sevk edildi),
// "Sıradaki iş" uyarısı, tablo Sipariş · Müşteri · Ürün · Miktar · Teslim · Aşama + Sevk Et.
// Ayrıntı (#satis-siparisleri?id=…): aynı takip no'lu (orderNo) kalemler birlikte — özet
// cümlesi, "Sipariş nerede?" şeridi, kalem tablosu, sipariş bilgileri, Sevk paneli.
//
// Hesaplar DEĞİŞMEDİ: özet/ETA/risk ortak modülden (_orderReport.js orderSummary), "sevke hazır"
// uretimBittiMi (her adım hedefinde), sevk edildi sevkEdildiMi. Aşama çubuğu ve "8 / 10 adım"
// Üretim Siparişleri ile aynı kural (adım bitti = Σhedef > 0 ve Σüretilen ≥ Σhedef).
//
// 24 Kasım referansı (docs/referans-2026-11-24-brief.md): "Sevk Et" sevk tarihi + notu yazar,
// durumu 'Tamamlandı' yapar. "Sevki Geri Al" ikisini temizler, durum 'Üretimde'.
// 9 Aralık referansı (docs/referans-2026-12-14-brief.md): "Sil" onayı birlikte silinecekleri
// sayar; silme BE'de tek transaction (OrderRepository).

import { resource, request, ValidationError, ConflictError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang, tStatus } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { startOfDay, fmtISO, parseISO } from '../core/report.js';
import { createCapacityHelpers } from '../core/bottleneck.js';
import { orderSummary, uretimBittiMi, sevkEdildiMi } from './_orderReport.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, flowStrip, counterFilter, howBox, stageBar, stageOf, rowMenu, mobileCards,
  progressBar, summaryBox, alertRow } from '../core/ui.js';
import { icon } from '../core/icons.js';

const api = resource('orders');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
const SEARCH_FIELDS = ['salesOrderNo', 'orderNo', 'customer', 'note', 'shippingNote'];
// Seçili sayaç (filtre) oturum boyu korunur — modüle dönünce aynı kalır.
const SS = { filter: 'acik' };

export async function viewSatisSiparisleri(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, ops, centers, orders, workOrders, production, routes, caps, wh, plans, statuses;
  // Tüm siparişler (üretim dahil): sıradaki SP numarası bunlardan bulunur — yalnız satış
  // siparişlerine bakılınca üretimdeki SP-…-0005 görülmüyor, aynı numara ikinci kez veriliyordu.
  let allOrders;
  try {
    [products, ops, centers, allOrders, workOrders, production, routes, caps, wh, plans, statuses] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      loadLookup('work-centers', mapNamed),
      api.listAll().then(r => r.data),
      resource('work-orders').listAll().then(r => r.data),
      resource('production').listAll().then(r => r.data),
      resource('routes').listAll().then(r => r.data),
      resource('capacities').listAll().then(r => r.data),   // ETA yedek hızı + kapasite riski
      request('/working-hours').then(r => r.data),
      resource('machine-plans').listAll().then(r => r.data),   // plan-bazlı ETA
      request('/order-statuses').then(r => r.data),   // create için varsayılan durum
    ]);
    orders = allOrders.filter(o => o.source === 'satis');
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewSatisSiparisleri(container) }));
    return;
  }

  const { getCapacity, productBottleneck } = createCapacityHelpers({ caps, routes, wh, products, ops, centers, t });
  const woByOrder = new Map();
  for (const w of workOrders) { if (!woByOrder.has(w.orderId)) woByOrder.set(w.orderId, []); woByOrder.get(w.orderId).push(w); }
  const producedByWo = new Map();
  for (const p of production) producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (Number(p.actualQuantity) || 0));
  const prodCountByWo = new Map();   // silme onayı: iş emri başına üretim kaydı sayısı
  for (const p of production) prodCountByWo.set(p.workOrderId, (prodCountByWo.get(p.workOrderId) || 0) + 1);
  const planCountByWo = new Map();   // silme onayı: iş emri başına makine planı kaydı sayısı
  for (const m of plans) if (m.workOrderId != null) planCountByWo.set(m.workOrderId, (planCountByWo.get(m.workOrderId) || 0) + 1);
  const today = startOfDay(new Date());

  // Ortak rapor modülüne (referans orderStats/orderStatusBadge/siparisRaporIcerigi) geçilen bağlam.
  // İki ayrı kapasite: getCapacity (adım → ETA yedek hızı), productBottleneck (Kapasite Yetersiz).
  const ctx = { woByOrder, producedByWo, production, plans, today, getCapacity, productBottleneck, products, ops, centers };
  const summary = (o) => orderSummary(o, ctx);
  const detailId = params?.id != null ? Number(params.id) : null;
  let search = '';
  let infos = new Map();   // sipariş id → info(); her çizimde baştan (veri reload'da değişir)

  // Arama iki sekmeye de uygulanır; sekme sayıları aramadan sonraki adettir (referans).
  function searched() {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return orders;
    return orders.filter(o => {
      const hay = [...SEARCH_FIELDS.map(k => o[k] || ''), products.byId.get(o.productCodeId)?.code || ''].join(' ').toLocaleLowerCase('tr');
      return hay.includes(q);
    });
  }
  const currentOf = (list) => list.filter(o => !sevkEdildiMi(o));
  const shippedOf = (list) => list.filter(o => sevkEdildiMi(o))
    .sort((a, b) => String(b.shippedAt || '').localeCompare(String(a.shippedAt || '')));

  render();
  bindLang(container, render);

  function render() {
    infos = new Map();
    if (detailId != null) renderDetail(); else renderList();
  }

  // ---------------------------------------------------------------- görünüm yardımcıları
  // Yalnız sunum: hesap orderSummary / uretimBittiMi / sevkEdildiMi'de.

  // Adımlar (sequence grupları): "8 / 10 adım bitti" + şu anki adımın operasyonu.
  function stepCounts(o) {
    const bySeq = new Map();
    for (const w of woByOrder.get(o.id) || []) {
      const s = Number(w.sequence) || 0;
      const c = bySeq.get(s) || { target: 0, done: 0, op: w.operationId };
      c.target += Number(w.targetQuantity) || 0;
      c.done += producedByWo.get(w.id) || 0;
      bySeq.set(s, c);
    }
    const steps = [...bySeq.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]);
    const isDone = (s) => s.target > 0 && s.done >= s.target;
    const cur = steps.find(s => !isDone(s));
    return { n: steps.length, done: steps.filter(isDone).length, curOp: cur ? cur.op : null };
  }

  function info(o) {
    const z = summary(o);
    const shipped = sevkEdildiMi(o);
    const finished = z.isEmriVar && uretimBittiMi(o, ctx);
    const started = z.wos.some(w => (producedByWo.get(w.id) || 0) > 0);
    const stage = stageOf({ shipped, finished, started, hasWorkOrders: z.isEmriVar });
    return { z, st: stepCounts(o), stage, shipped, finished, started, ready: !shipped && finished };
  }
  function infoOf(o) {
    if (!infos.has(o.id)) infos.set(o.id, info(o));
    return infos.get(o.id);
  }
  function byId(id) { return orders.find(x => x.id === Number(id)); }

  function noOf(o) { return o.salesOrderNo || o.orderNo || t('common.dash'); }
  function cellSub(html, cls = '') { return html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : ''; }
  function noHtml(o) {
    return `<a class="ss-no mono" href="#satis-siparisleri?id=${o.id}">${esc(noOf(o))}</a>` +
      (o.salesOrderNo && o.orderNo ? cellSub(`<span class="mono">${esc(o.orderNo)}</span>`) : '');
  }
  function subOf(o) { return [o.salesOrderNo && o.orderNo ? o.orderNo : '', o.customer || ''].filter(Boolean).join(' · '); }
  function productHtml(o, strong = false) {
    const p = products.byId.get(o.productCodeId) || {};
    return `<span class="mono${strong ? ' ss-b' : ''}">${esc(p.code || ('#' + o.productCodeId))}</span>${cellSub(esc(p.name || ''))}`;
  }
  // Bu yılsa "22.12", değilse "04.01.2027".
  function shortDate(d) {
    const s = fmtDateTR(fmtISO(d));
    return d.getFullYear() === today.getFullYear() ? s.slice(0, 5) : s;
  }

  // Teslim: istenen tarih (geçtiyse kırmızı) + tahmini bitiş ve gecikme; sevk edilende sevk tarihi.
  function dueHtml(o, x) {
    const z = x.z;
    const date = o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : t('common.dash');
    let line = '', cls = '', red = false;
    if (x.shipped) {
      if (o.shippedAt) {
        const late = z.due ? daysBetween(z.due, parseISO(o.shippedAt)) : null;
        line = [t('ss.shipOn', { date: fmtDateTR(o.shippedAt) }),
          late == null ? '' : late > 0 ? t('wo.lateDays', { n: late }) : t('wo.onTime')].filter(Boolean).join(' · ');
        cls = late == null ? '' : late > 0 ? 'r-da' : 'r-ok';
      }
    } else if (o.status === 'İptal') {
      line = '';
    } else if (x.finished) {
      line = o.startDate ? t('ss.orderedOn', { date: fmtDateTR(o.startDate) }) : '';
    } else {
      red = !z.doneByProduction && !!(z.due && z.due < today);
      const parts = [];
      if (red) parts.push(t('ss.duePassed'));
      if (z.eta) {
        parts.push(t('uo.etaShort', { date: shortDate(z.eta) }));
        if (z.due) { const n = daysBetween(z.due, z.eta); parts.push(n > 0 ? t('wo.lateDays', { n }) : t('wo.onTime')); }
      } else if (!z.isEmriVar && o.startDate) parts.push(t('ss.orderedOn', { date: fmtDateTR(o.startDate) }));
      if (z.kapasiteYetersiz) parts.push(t('uo.capShort'));
      line = parts.join(' · ');
      cls = red || z.riskli || z.kapasiteYetersiz ? 'r-da' : '';
    }
    return `<span class="mono${red ? ' r-da' : ''}">${esc(date)}</span>${cellSub(esc(line), cls)}`;
  }

  // Aşama (5 parça, veriden). İptal: yalnız rozet. Sevk edilende sevk notu altta.
  function stageHtml(o, x) {
    if (!x.shipped && o.status === 'İptal') return `<span class="status-badge neutral">${esc(tStatus(o.status))}</span>`;
    const sub = x.stage === 3 ? t('wo.stepsDone', { d: x.st.done, n: x.st.n })
      : x.stage === 2 ? t('uo.notStarted')
      : x.stage === 4 ? t('uo.waitShip') : '';
    return stageBar(x.stage, { sub }).outerHTML + (x.shipped && o.shippingNote ? cellSub(esc(o.shippingNote)) : '');
  }

  // Kalem ilerlemesi: son adım yüzdesi (bugünkü hesap, orderLastStepPct) + adım sayısı + şu anki adım.
  function progHtml(o, x) {
    const z = x.z;
    if (!z.isEmriVar) return `<span class="text-muted">${esc(t('ss.noWoShort'))}</span>`;
    const now = x.finished ? t('uo.dueDone') : !x.started ? t('ss.queued')
      : x.st.curOp != null ? t('ss.nowAt', { op: ops.label(x.st.curOp) }) : '';
    return `<div class="ss-pg"${hk('orderLastStepPct', { uretilen: z.uretilen, hedef: z.hedef, pct: z.pct, n: z.lastWos.length, orderNo: o.orderNo || '' })}>` +
      progressBar(z.pct, { tone: x.finished ? 'ok' : '' }) +
      `<span class="ss-pg-l"><span><span class="mono">%${z.pct}</span> · ${esc(t('ss.stepsOf', { d: x.st.done, n: x.st.n }))}</span>` +
      `<span>${esc(now)}</span></span></div>`;
  }

  function shipBtn(o) {
    return canWrite && infoOf(o).ready
      ? `<button type="button" class="btn btn-primary btn-sm" data-ship="${o.id}">${esc(t('ss.ship'))}</button>` : '';
  }
  function woLink(o) {
    return infoOf(o).z.isEmriVar
      ? `<a class="ss-wol" href="#work-orders?order=${o.id}">${esc(t('ss.woLink'))}</a>`
      : `<a class="ss-wol" href="#orders?id=${o.id}">${esc(t('ss.woOpenLink'))}</a>`;
  }
  function openDetail(o) { location.hash = `#satis-siparisleri?id=${o.id}`; }

  function menuItems(o, inDetail = false) {
    const x = infoOf(o);
    return [
      inDetail ? null : { label: t('ss.openDetail'), onClick: () => openDetail(o) },
      { label: t('ss.goProd'), onClick: () => { location.hash = `#orders?id=${o.id}`; } },
      canWrite && !x.shipped ? { label: t('action.edit'), onClick: () => openForm(o) } : null,
      canWrite && !x.shipped && !x.ready ? { label: t('ss.ship'), onClick: () => openShip(o) } : null,
      canWrite && x.shipped ? { label: t('ss.unship'), onClick: () => unship(o) } : null,
      canWrite ? { label: t('action.delete'), danger: true, onClick: () => removeOrder(o) } : null,
    ].filter(Boolean);
  }

  // Sevk Et düğmeleri (tablo, kart, Sevk paneli) — tek dinleyici.
  function bindShip(box) {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ship]');
      if (!b || !canWrite) return;
      e.stopPropagation();
      const o = byId(b.dataset.ship);
      if (o) openShip(o);
    });
  }

  // ---------------------------------------------------------------- liste
  function renderList() {
    const cur = currentOf(orders);
    const shippedN = orders.length - cur.length;
    const waiting = cur.filter(o => !infoOf(o).z.isEmriVar).length;
    const risk = cur.filter(o => { const x = infoOf(o); return x.z.isEmriVar && x.z.riskli; }).length;
    const ready = cur.filter(o => infoOf(o).ready).length;

    container.innerHTML = '';
    const newBtn = el('button', 'btn btn-primary', esc(t('ss.new')));
    newBtn.type = 'button';
    newBtn.id = 'ss-new';
    if (!canWrite) { newBtn.disabled = true; newBtn.title = t('common.readonlyHint'); }
    newBtn.addEventListener('click', () => { if (canWrite) openForm(null); });
    container.appendChild(pageHead({ title: t('menu.satis-siparisleri'), desc: t('ss.desc'), actions: [newBtn] }));
    container.appendChild(flowStrip('production', { current: [1, 6], hint: esc(t('ss.flowHint')) }));
    container.appendChild(counterFilter({
      items: [
        { id: 'acik', n: cur.length, label: t('ss.cOpen'), desc: t('ss.cOpenD') },
        { id: 'bekleyen', n: waiting, label: t('ss.cWait'), desc: t('ss.cWaitD'), tone: waiting ? 'wa' : '' },
        { id: 'geride', n: risk, label: t('ss.cRisk'), desc: t('ss.cRiskD'), tone: risk ? 'da' : '' },
        { id: 'hazir', n: ready, label: t('ss.cReady'), desc: t('ss.cReadyD'), tone: ready ? 'ok' : '' },
        { id: 'sevk', n: shippedN, label: t('ss.cShipped'), desc: t('ss.cShippedD') },
      ],
      active: SS.filter,
      onChange: (id) => { SS.filter = id; renderList(); },
    }));
    if (canWrite && ready && SS.filter !== 'sevk') {
      container.appendChild(alertRow({
        tone: 'ac',
        html: `<b>${esc(t('ss.nextT'))}</b> ${esc(t('ss.nextBody', { n: fmtTr(ready) }))}`,
        action: SS.filter !== 'hazir' ? { label: t('ss.nextShow'), onClick: () => { SS.filter = 'hazir'; renderList(); } } : null,
      }));
    }
    const tools = el('div', 'toolbar ss-tools');
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="ss-search" placeholder="${esc(t('ss.searchPlaceholder'))}" aria-label="${esc(t('ss.searchPlaceholder'))}" value="${esc(search)}"></div>
      <span class="ur-sp"></span><span class="ss-sum" id="ss-sum"></span>`;
    container.appendChild(tools);
    const host = el('div', 'ss-list');
    host.id = 'ss-list';
    container.appendChild(host);
    container.appendChild(howBox([
      `<b>${esc(t('ss.how1T'))}</b> ${esc(t('ss.how1'))}`,
      `<b>${esc(t('ss.how2T'))}</b> ${esc(t('ss.how2'))}`,
      `<b>${esc(t('ss.how3T'))}</b> ${esc(t('ss.how3'))}`,
    ]));
    const inp = tools.querySelector('#ss-search');
    inp.addEventListener('input', () => { search = inp.value; paintList(); });
    paintList();
  }

  function listRows() {
    if (SS.filter === 'sevk') return shippedOf(searched());
    return currentOf(searched()).filter(o => {
      const x = infoOf(o);
      if (SS.filter === 'bekleyen') return !x.z.isEmriVar;
      if (SS.filter === 'geride') return x.z.isEmriVar && x.z.riskli;
      if (SS.filter === 'hazir') return x.ready;
      return true;
    }).sort((a, b) => String(a.requestedDeliveryDate || '~').localeCompare(String(b.requestedDeliveryDate || '~')));
  }

  function paintList() {
    const list = listRows();
    container.querySelector('#ss-sum').textContent =
      t('ss.sumN', { n: fmtTr(list.length) }) + ' · ' + t(SS.filter === 'sevk' ? 'ss.sortShip' : 'ss.sortDue');
    const host = container.querySelector('#ss-list');
    host.innerHTML = '';
    if (!list.length) {
      const title = search.trim() ? t('ss.empty')
        : SS.filter === 'sevk' ? t('ss.emptyShipped') : SS.filter === 'acik' ? t('ss.emptyCurrent') : t('ss.empty');
      host.appendChild(emptyState({ title }));
      return;
    }
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table ss-t">
      <thead><tr>
        <th scope="col">${esc(t('ss.cNo'))}</th><th scope="col">${esc(t('ss.customer'))}</th>
        <th scope="col">${esc(t('ss.product'))}</th><th scope="col" class="num">${esc(t('ss.cQty'))}</th>
        <th scope="col">${esc(t('ss.cDue'))}</th><th scope="col">${esc(t('ss.cStage'))}</th>
        <th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>
      </tr></thead>
      <tbody>${list.map(o => {
        const x = infoOf(o);
        return `<tr data-id="${o.id}" class="row-click">
          <td>${noHtml(o)}</td><td>${esc(o.customer || t('common.dash'))}</td><td>${productHtml(o)}</td>
          <td class="num mono">${esc(fmtTr(o.targetQuantity))}</td><td>${dueHtml(o, x)}</td><td>${stageHtml(o, x)}</td>
          <td class="actions"><div class="ss-act">${shipBtn(o)}</div></td></tr>`;
      }).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const o = byId(tr.dataset.id);
      tr.querySelector('.ss-act').appendChild(rowMenu(menuItems(o), { label: t('ss.menuAria', { no: noOf(o) }) }));
      tr.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, [data-hk], .actions')) return;
        if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
        openDetail(o);
      });
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(list, {
      rowId: (o) => o.id,
      title: (o) => `<span class="mono">${esc(noOf(o))}</span>`,
      sub: (o) => esc(subOf(o)),
      aside: (o) => shipBtn(o),
      fields: [
        { label: () => t('ss.product'), html: (o) => productHtml(o), wide: true },
        { label: () => t('ss.cQty'), html: (o) => `<span class="mono">${esc(fmtTr(o.targetQuantity))}</span>` },
        { label: () => t('ss.cDue'), html: (o) => dueHtml(o, infoOf(o)), wide: true },
        { label: () => t('ss.cStage'), html: (o) => stageHtml(o, infoOf(o)), wide: true },
      ],
      menu: (o) => menuItems(o),
      onOpen: (o) => openDetail(o),
    }));
    bindShip(box);
    host.appendChild(box);
  }

  // ---------------------------------------------------------------- ayrıntı
  // Aynı takip no'lu (orderNo) satış siparişleri = bir siparişin kalemleri.
  function renderDetail() {
    container.innerHTML = '';
    const back = el('a', 'dt-back', `${icon('prev', 14)}<span>${esc(t('menu.satis-siparisleri'))}</span>`);
    back.href = '#satis-siparisleri';
    container.appendChild(back);
    const o0 = orders.find(x => x.id === detailId);
    if (!o0) { container.appendChild(emptyState({ title: t('ss.dNotFound') })); return; }
    const items = (o0.orderNo ? orders.filter(x => x.orderNo === o0.orderNo) : [o0])
      .sort((a, b) => String(a.requestedDeliveryDate || '~').localeCompare(String(b.requestedDeliveryDate || '~')) || a.id - b.id);
    const xs = items.map(infoOf);
    const n = items.length;
    const totalQty = items.reduce((s, o) => s + (Number(o.targetQuantity) || 0), 0);
    const openIdx = items.map((o, i) => i).filter(i => !xs[i].shipped && items[i].status !== 'İptal');
    const overdue = openIdx.filter(i => !xs[i].z.doneByProduction && xs[i].z.due && xs[i].z.due < today);
    const risky = openIdx.filter(i => xs[i].z.isEmriVar && xs[i].z.riskli);

    // Başlık: aşama + uyarı rozeti, "Sipariş SP-…", müşteri · kalem · toplam
    const head = el('div', 'module-head page-head dt-head');
    const left = el('div', 'page-head-text');
    const live = xs.filter(x => !x.shipped);
    const topStage = live.length ? Math.max(...live.map(x => x.stage)) : 5;
    left.appendChild(el('div', 'dt-chips',
      `<span class="status-badge ${topStage === 5 ? 'success' : 'accent'}">${esc(t('stage.' + topStage))}</span>` +
      (overdue.length ? `<span class="status-badge danger">${esc(t('ss.dOverdue'))}</span>`
        : risky.length ? `<span class="status-badge danger">${esc(t('ss.cRisk'))}</span>` : '')));
    left.appendChild(el('h2', 'dt-h', `${esc(t('ss.dTitle'))} <span class="mono">${esc(o0.orderNo || noOf(o0))}</span>`));
    const customers = [...new Set(items.map(o => o.customer).filter(Boolean))].join(', ');
    left.appendChild(el('p', 'page-desc', esc([customers, t('ss.dItems', { n }), t('ss.dTotal', { qty: fmtTr(totalQty) })].filter(Boolean).join(' · '))));
    head.appendChild(left);
    if (canWrite && n === 1 && !xs[0].shipped) {
      const acts = el('div', 'page-acts');
      const ed = el('button', 'btn btn-secondary', esc(t('action.edit')));
      ed.type = 'button';
      ed.addEventListener('click', () => openForm(o0));
      acts.appendChild(ed);
      head.appendChild(acts);
    }
    container.appendChild(head);

    container.appendChild(summaryBox(detailSummary(items, xs, overdue), { label: t('ss.dSumLbl') }));
    container.appendChild(stepsPanel(items, xs));
    container.appendChild(itemsTable(items, totalQty));
    const two = el('div', 'dt-two');
    two.append(infoPanel(items, totalQty), shipPanel(items, xs));
    container.appendChild(two);
    container.appendChild(howBox([esc(t('ss.dHow1')), esc(t('ss.dHow2'))]));
  }

  // Özet cümlesi — bugünkü veriden; sayılar ekrandaki satırlarla aynı.
  function detailSummary(items, xs, overdue) {
    const n = items.length;
    const lc = (s) => s.toLocaleLowerCase('tr');
    const parts = [];
    if (n === 1) parts.push(t('ss.ds1', { stage: `<b>${esc(lc(t('stage.' + xs[0].stage)))}</b>` }));
    else {
      const cnt = new Map();
      for (const x of xs) cnt.set(x.stage, (cnt.get(x.stage) || 0) + 1);
      const dist = [3, 4, 2, 1, 5].filter(s => cnt.get(s)).map(s => `${cnt.get(s)} ${esc(lc(t('stage.' + s)))}`).join(', ');
      parts.push(t('ss.dsN', { n: `<b>${n}</b>`, list: dist }));
    }
    if (overdue.length) {
      const dates = [...new Set(overdue.map(i => items[i].requestedDeliveryDate))].map(d => fmtDateTR(d)).join(', ');
      parts.push(t('ss.dsOverdue', { n: overdue.length, date: esc(dates) }));
    }
    let lastEta = null, maxLate = null;
    xs.forEach((x, i) => {
      if (x.shipped || items[i].status === 'İptal' || !x.z.eta) return;
      if (!lastEta || x.z.eta > lastEta) lastEta = x.z.eta;
      if (x.z.due) { const d = daysBetween(x.z.due, x.z.eta); if (maxLate == null || d > maxLate) maxLate = d; }
    });
    if (lastEta) {
      parts.push(maxLate != null && maxLate > 0
        ? t('ss.dsEtaLate', { date: `<b>${esc(fmtDateTR(fmtISO(lastEta)))}</b>`, late: `<b class="r-da">${esc(t('wo.lateDays', { n: maxLate }))}</b>` })
        : t('ss.dsEtaOk', { date: `<b>${esc(fmtDateTR(fmtISO(lastEta)))}</b>` }));
    }
    const noWo = xs.filter((x, i) => !x.shipped && items[i].status !== 'İptal' && !x.z.isEmriVar).length;
    if (noWo) parts.push(t('ss.dsNoWo', { n: noWo }));
    const ready = xs.filter(x => x.ready).length;
    if (ready) parts.push(t('ss.dsReady', { n: ready }));
    if (xs.every(x => x.shipped)) {
      const last = items.map(o => o.shippedAt).filter(Boolean).sort().pop();
      parts.push(last ? t('ss.dsShippedOn', { date: esc(fmtDateTR(last)) }) : t('ss.dShipAll'));
    }
    return parts.join(' ');
  }

  // "Sipariş nerede?" — 6 adım; her adımın altında bu siparişte kaç kalemin o adımı geçtiği.
  function stepsPanel(items, xs) {
    const n = items.length;
    const planned = (o) => (woByOrder.get(o.id) || []).some(w => (planCountByWo.get(w.id) || 0) > 0);
    const nWo = xs.filter(x => x.z.isEmriVar).length;
    const nPlan = items.filter(planned).length;
    const nProd = xs.filter(x => x.stage === 3).length;
    const nShip = xs.filter(x => x.shipped).length;
    const sTot = xs.reduce((s, x) => s + x.st.n, 0), sDone = xs.reduce((s, x) => s + x.st.done, 0);
    const prodDesc = [nProd ? `<b>${esc(t('ss.wInProd', { n: nProd }))}</b>` : '',
      sTot ? esc(t('wo.stepsDone', { d: sDone, n: sTot })) : ''].filter(Boolean).join(' · ') || esc(t('common.dash'));
    const steps = [
      { label: t('flow.salesOrder'), desc: esc(t('ss.wSaved')), done: true },
      { label: t('flow.prodOrder'), href: `#orders?id=${items[0].id}`, desc: esc(t('ss.wProdOrders', { n })), done: true },
      { label: t('flow.workOrder'), href: `#work-orders?order=${items[0].id}`, desc: esc(t('ss.wWo', { d: nWo, n })), done: nWo === n },
      { label: t('flow.plan'), href: '#machine-plans', desc: esc(t('ss.wPlan', { n: nPlan })),
        done: items.every((o, i) => planned(o) || xs[i].stage >= 3) },   // planda ya da üretimi başlamış
      { label: t('ss.wProdStep'), href: '#production', desc: prodDesc, done: xs.every(x => x.stage >= 4) },
      { label: t('flow.ship'), desc: esc(t('ss.wShip', { d: nShip, n })), done: nShip === n },
    ];
    const cur = steps.findIndex(s => !s.done);
    const pn = el('section', 'dt-pn');
    pn.setAttribute('aria-label', t('ss.wTitle'));
    pn.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('ss.wTitle'))}</h3><span class="text-muted">${esc(t('ss.wSub'))}</span></div>
      <div class="dt-pn-b"><ol class="dt-steps">${steps.map((s, i) => {
        const cls = s.done ? 'dn' : i === cur ? 'cu' : '';
        const name = s.href ? `<a href="${s.href}">${esc(s.label)}</a>` : esc(s.label);
        return `<li class="${cls}"${i === cur ? ' aria-current="step"' : ''}><span class="ln" aria-hidden="true"></span>` +
          `<span class="hd"><span class="k" aria-hidden="true">${s.done ? icon('check', 13) : i + 1}</span>${name}</span>` +
          `<span class="ds">${s.desc}</span></li>`;
      }).join('')}</ol></div>`;
    return pn;
  }

  function itemsTable(items, totalQty) {
    const box = el('div', 'has-cards ss-items');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table ss-kt">
      <thead><tr>
        <th scope="col">${esc(t('ss.cItem'))}</th><th scope="col" class="num">${esc(t('ss.cQty'))}</th>
        <th scope="col">${esc(t('ss.cDue'))}</th><th scope="col">${esc(t('ss.cStage'))}</th>
        <th scope="col">${esc(t('ss.cProgress'))}</th><th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>
      </tr></thead>
      <tbody>${items.map(o => {
        const x = infoOf(o);
        return `<tr data-id="${o.id}"><td>${productHtml(o, true)}</td><td class="num mono">${esc(fmtTr(o.targetQuantity))}</td>
          <td>${dueHtml(o, x)}</td><td>${stageHtml(o, x)}</td><td class="ss-c-pg">${progHtml(o, x)}</td>
          <td class="actions"><div class="ss-act">${shipBtn(o)}${woLink(o)}</div></td></tr>`;
      }).join('')}</tbody>
      ${items.length > 1 ? `<tfoot><tr><th scope="row">${esc(t('ss.total'))}</th><td class="num mono"><b>${esc(fmtTr(totalQty))}</b></td><td colspan="4"></td></tr></tfoot>` : ''}
    </table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const o = byId(tr.dataset.id);
      const it = menuItems(o, true);
      if (it.length) tr.querySelector('.ss-act').appendChild(rowMenu(it, { label: t('ss.menuAria', { no: (products.byId.get(o.productCodeId) || {}).code || '' }) }));
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(items, {
      rowId: (o) => o.id,
      title: (o) => productHtml(o, true),
      aside: (o) => shipBtn(o) + woLink(o),
      fields: [
        { label: () => t('ss.cQty'), html: (o) => `<span class="mono">${esc(fmtTr(o.targetQuantity))}</span>` },
        { label: () => t('ss.cDue'), html: (o) => dueHtml(o, infoOf(o)), wide: true },
        { label: () => t('ss.cStage'), html: (o) => stageHtml(o, infoOf(o)), wide: true },
        { label: () => t('ss.cProgress'), html: (o) => progHtml(o, infoOf(o)), wide: true },
      ],
      menu: (o) => menuItems(o, true),
    }));
    bindShip(box);
    return box;
  }

  function infoPanel(items, totalQty) {
    const dash = t('common.dash');
    const uniq = (arr) => [...new Set(arr.filter(Boolean))];
    const n = items.length;
    const dueN = new Map();
    for (const o of items) dueN.set(o.requestedDeliveryDate || '', (dueN.get(o.requestedDeliveryDate || '') || 0) + 1);
    const dueTxt = [...dueN.entries()].sort((a, b) => String(a[0] || '~').localeCompare(String(b[0] || '~')))
      .map(([d, c]) => `<span class="mono">${esc(d ? fmtDateTR(d) : dash)}</span>${n > 1 ? ' ' + esc(t('ss.dueGroupN', { n: c })) : ''}`).join(' · ');
    const rows = [
      [t('ss.customer'), esc(uniq(items.map(o => o.customer)).join(', ') || dash)],
      [t('ss.dOrderNo'), `<span class="mono">${esc(items[0].orderNo || dash)}</span>`],
      [t('ss.salesNo'), `<span class="mono">${esc(uniq(items.map(o => o.salesOrderNo)).join(', ') || dash)}</span>`],
      [t('ss.dItemsLbl'), esc(t('ss.dItemsVal', { n, qty: fmtTr(totalQty) }))],
      [t('ss.orderDate'), `<span class="mono">${esc(uniq(items.map(o => o.startDate)).sort().map(d => fmtDateTR(d)).join(', ') || dash)}</span>`],
      [t('ss.cDue'), dueTxt],
    ];
    const notes = uniq(items.map(o => o.note)).join(' · ');
    if (notes) rows.push([t('field.note'), esc(notes)]);
    const pn = el('section', 'dt-pn');
    pn.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('ss.dInfo'))}</h3></div>
      <div class="dt-pn-b"><dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
    return pn;
  }

  function shipPanel(items, xs) {
    const n = items.length;
    const nShip = xs.filter(x => x.shipped).length;
    const code = (o) => (products.byId.get(o.productCodeId) || {}).code || ('#' + o.productCodeId);
    const ready = items.filter((o, i) => xs[i].ready);
    const shipped = items.filter((o, i) => xs[i].shipped);
    let body = '';
    if (ready.length) body += `<p class="ss-sh-p">${esc(t('ss.dShipReady', { n: ready.length }))}</p>` + ready.map(o =>
      `<div class="ss-sh-row"><span><span class="mono">${esc(code(o))}</span> · <span class="mono">${esc(fmtTr(o.targetQuantity))}</span></span>${shipBtn(o)}</div>`).join('');
    else if (nShip < n) body += `<p class="ss-sh-p">${esc(t('ss.dShipNone'))}</p>`;
    if (shipped.length) body += shipped.map(o =>
      `<div class="ss-sh-row ok"><span>${icon('check', 13)} <span class="mono">${esc(code(o))}</span> · ${esc(o.shippedAt ? t('ss.shipOn', { date: fmtDateTR(o.shippedAt) }) : t('stage.5'))}</span>` +
      `${o.shippingNote ? `<span class="text-muted">${esc(o.shippingNote)}</span>` : ''}</div>`).join('');
    if (nShip === n) body += `<p class="ss-sh-p">${esc(t('ss.dShipAll'))}</p>`;
    const pn = el('section', 'dt-pn');
    pn.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('flow.ship'))}</h3><span class="text-muted">${esc(t('ss.dShipN', { d: nShip, n }))}</span></div>
      <div class="dt-pn-b">${body}</div>`;
    bindShip(pn);
    return pn;
  }

  async function reload() {
    allOrders = (await api.listAll()).data;
    orders = allOrders.filter(o => o.source === 'satis');
    render();
  }

  // --- Sevk Et (referans openSevkModal) — drawer ---
  function openShip(o) {
    const z = summary(o);
    const bitti = z.isEmriVar && uretimBittiMi(o, ctx);
    const p = products.byId.get(o.productCodeId) || {};
    const dash = t('common.dash');
    const info = () => [o.customer || dash, p.code || ('#' + o.productCodeId), t('sr.metaQty', { n: fmtTr(o.targetQuantity) }),
      t('ss.shipInfoDue', { date: o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : dash })].join(' · ');
    // Bilgi satırı (veri içerir — section başlığı büyük harf yapar, kullanılmaz) + üretim
    // sistemde bitmemiş görünüyorsa uyarı; yine de işaretlenebilir (referans).
    const head = document.createElement('div');
    head.innerHTML = `<div class="ss-ship-info">${esc(info())}</div>`
      + (bitti ? '' : `<div class="ss-r-warn">${esc(t('ss.shipNotDone'))}</div>`);
    const fields = [
      { type: 'component', name: '_info', label: '', component: { el: head, getValue: () => undefined } },
      { name: 'shippedAt', label: () => t('ss.shipDate'), type: 'date', required: true },
      { name: 'shippingNote', label: () => t('ss.shipNote'), type: 'text', placeholder: () => t('ss.shipNotePh') },
    ];
    openDrawer({
      title: () => t('ss.shipTitle', { no: o.salesOrderNo || o.orderNo || '' }),
      submitLabel: () => t('ss.ship'),
      values: { shippedAt: fmtISO(new Date()), shippingNote: '', updatedAt: o.updatedAt },
      fields,
      onSubmit: async (v) => {
        if (!v.shippedAt) throw new ValidationError('', { shippedAt: t('ss.shipDateRequired') });
        return (await api.update(o.id, { shippedAt: v.shippedAt, shippingNote: v.shippingNote, status: 'Tamamlandı', updatedAt: v.updatedAt })).data;
      },
      onSaved: async () => { toast(t('ss.shipped'), 'success'); await reload(); },
    });
  }

  // --- Sevki Geri Al (referans sevkGeriAl) --- durum 'Üretimde' (bkz. dosya başı).
  async function unship(o) {
    const ok = await confirmDialog({ title: t('ss.unship'), body: t('ss.unshipBody', { no: o.salesOrderNo || o.orderNo || '' }), confirmLabel: t('ss.unship') });
    if (!ok) return;
    try {
      await api.update(o.id, { shippedAt: null, shippingNote: null, status: 'Üretimde', updatedAt: o.updatedAt });
      toast(t('ss.unshipped'), 'success');
    } catch (e) {
      toast(e instanceof ConflictError ? t('err.STALE') : (e.message || t('err.GENERIC')), 'danger');
    }
    await reload();
  }

  // --- Sil (referans deleteOrderCascade, 9 Aralık) ---
  // Sayılar: iş emri / üretim / plan ekrandaki veriden; kalite ölçümü ve satınalma isteği o an
  // çekilir (bu ekran onları yüklemiyor). BE silmesi tek transaction (OrderRepository::delete).
  async function removeOrder(o, btn) {
    if (btn) btn.disabled = true;
    let olcum = 0, satin = 0;
    try {
      const [qm, pr] = await Promise.all([
        resource('quality-measurements').listAll().then(r => r.data),
        resource('purchase-requests').listAll().then(r => r.data),
      ]);
      olcum = qm.filter(x => x.orderId === o.id).length;
      satin = pr.filter(x => x.orderId === o.id).length;
    } catch (e) {
      if (btn) btn.disabled = false;
      toast(e.message || t('err.GENERIC'), 'danger'); return;
    }
    const wos = woByOrder.get(o.id) || [];
    const uretim = wos.reduce((s, w) => s + (prodCountByWo.get(w.id) || 0), 0);
    const plan = wos.reduce((s, w) => s + (planCountByWo.get(w.id) || 0), 0);
    const p = products.byId.get(o.productCodeId) || {};
    const kim = [o.salesOrderNo ? t('ss.delSalesNo', { no: o.salesOrderNo }) : '', o.orderNo || ''].filter(Boolean).join(' / ');
    const parca = [t('ss.delWo', { n: fmtTr(wos.length) })];
    if (uretim) parca.push(t('ss.delProd', { n: fmtTr(uretim) }));
    if (olcum) parca.push(t('ss.delQm', { n: fmtTr(olcum) }));
    const body = [
      t('ss.delBody', { who: kim, product: p.code || ('#' + o.productCodeId), qty: fmtTr(o.targetQuantity), customer: o.customer ? ', ' + o.customer : '' }),
      t('ss.delWith', { list: parca.join(', ') }),
      plan ? t('ss.delPlans', { n: fmtTr(plan) }) : '',
      satin ? t('ss.delPurchase', { n: fmtTr(satin) }) : '',
      uretim ? t('ss.delProdWarn') : '',
      t('ss.delIrreversible'),
    ].filter(Boolean).join(' ');
    const ok = await confirmDialog({ title: t('ss.delTitle'), body, confirmLabel: t('action.delete'), danger: true });
    if (btn) btn.disabled = false;
    if (!ok) return;
    try {
      await api.remove(o.id);
      toast(t('ss.deleted'), 'success');
    } catch (e) {
      toast(e.message || t('err.GENERIC'), 'danger');
    }
    await reload();
  }

  // --- Yeni / düzenle formu (drawer) ---
  function openForm(row) {
    const editing = !!row;
    const productFk = new FkSelect({ source: products.source, rows: products.rows, value: row?.productCodeId ?? null, placeholder: t('ord.selectProduct') });
    openDrawer({
      title: () => t(editing ? 'ss.editTitle' : 'ss.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : {},
      fields: [
        { name: 'salesOrderNo', label: () => t('ss.salesNo'), type: 'text' },
        { name: 'customer', label: () => t('ss.customer'), type: 'text' },
        { name: 'productCodeId', label: () => t('ss.product'), type: 'fk', fk: productFk, required: true },
        { name: 'targetQuantity', label: () => t('ss.qty'), type: 'number', step: 'any', required: true },
        { name: 'startDate', label: () => t('ss.orderDate'), type: 'date' },
        { name: 'requestedDeliveryDate', label: () => t('ss.due'), type: 'date' },
        { name: 'note', label: () => t('field.note'), type: 'textarea' },
      ],
      onSubmit: async (v) => {
        if (editing) {
          // orderNo / source / status'a dokunma (bu ekranda gösterilmez).
          return (await api.update(row.id, v)).data;
        }
        // Yeni satış siparişi: source='satis', takip no üret, başlangıç durumu.
        const payload = { ...v, source: 'satis', status: statuses[0] || 'Hammadde Bekleniyor', orderNo: makeOrderNo(v.salesOrderNo) };
        return (await api.create(payload)).data;
      },
      onSaved: async () => { toast(t('ss.saved'), 'success'); await reload(); },
    });
  }

  // Takip no (order_no): mevcut veri deseni SP-<yıl>-<müşteri PO no> (ör. SP-2026-50500).
  // Son kısım satisSiparisNo (müşterinin PO'su), sıra değil. PO boşsa sıra numarasına düşer.
  // Çakışırsa BE 409 döner; kullanıcı yeniden dener.
  function makeOrderNo(salesNo) {
    const year = new Date().getFullYear();
    const po = String(salesNo || '').trim();
    if (po) return `SP-${year}-${po}`;
    let max = 0;
    for (const o of allOrders) {
      const m = String(o.orderNo || '').match(new RegExp('^SP-' + year + '-(\\d+)$'));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return `SP-${year}-${String(max + 1).padStart(4, '0')}`;
  }
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
