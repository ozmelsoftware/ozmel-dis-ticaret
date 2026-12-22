// Üretim Siparişleri — yeni tasarım (Claude Design, ekran 5; docs/yeni-tasarim-brief.md).
// Planlamacının ekranı: her kaynaktan (satış, üretim, stok) sipariş; asıl iş "İş emri aç".
// İlk sürüm: Uretim-Siparisleri-v2.dc.html, referans v78 viewOrders.
//
// Durum modeli: orders.status 9 aşamalı akış KORUNUR (Order::STATUSES; karar: 9-aşamayı koru).
//   Listede 5 parçalı aşama çubuğu (veriden: sevk / üretim bitti / üretimde / iş emri açıldı /
//   sipariş alındı) ve altında saklanan durum ("Durum: …") birlikte görünür.
//   "Açık" = status ∉ {Tamamlandı, İptal}. Sayaçlar: Tümü = Üretimde (açık, iş emri var) +
//   İş emri bekliyor (açık, iş emri yok) + Tamamlandı + İptal; Termin riski açıkların alt kümesi.
// İlerleme SON rota adımından (hesap değişmedi).
//
// Ortak core: eta.js (estimateCompletion), bottleneck.js (getCapacity/productBottleneck).
// i18n: uo.* (brief 'us.*' diyor ama o önek Kullanıcılar'da — çakışmayı önlemek için uo.*).
// İş emri açımı tek BE işlemi: POST work-orders/batch (hepsi ya da hiçbiri).

import { resource, request } from '../core/api.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, tStatus, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO, parseISO, startOfDay } from '../core/report.js';
import { estimateCompletion } from '../core/eta.js';
import { createCapacityHelpers } from '../core/bottleneck.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, flowStrip, counterFilter, howBox, stageBar, stageOf, rowMenu, mobileCards, progressBar } from '../core/ui.js';
import { icon } from '../core/icons.js';

const api = resource('orders');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
const isOpen = (o) => o.status !== 'Tamamlandı' && o.status !== 'İptal';
const SEARCH_FIELDS = ['orderNo', 'customer', 'salesOrderNo', 'note'];

export async function viewOrders(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, ops, centers, orders, workOrders, production, routes, caps, wh, statuses;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [products, ops, centers, orders, workOrders, production, routes, caps, wh, statuses] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      loadLookup('work-centers', mapNamed),
      d('orders'), d('work-orders'), d('production'), d('routes'), d('capacities'),
      request('/working-hours').then(r => r.data),
      request('/order-statuses').then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewOrders(container, params) }));
    return;
  }

  const { getCapacity, productBottleneck } = createCapacityHelpers({ caps, routes, wh, products, ops, centers, t });
  const woByOrder = new Map();
  for (const w of workOrders) { if (!woByOrder.has(w.orderId)) woByOrder.set(w.orderId, []); woByOrder.get(w.orderId).push(w); }
  const producedByWo = new Map();
  for (const p of production) producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (Number(p.actualQuantity) || 0));
  const routeMaxSeq = new Map();
  for (const r of routes) { const c = routeMaxSeq.get(r.productCodeId); if (c == null || Number(r.sequence) > c) routeMaxSeq.set(r.productCodeId, Number(r.sequence)); }
  const today = startOfDay(new Date());

  let search = '';
  let filter = 'hepsi';

  // Rota adımları (sequence grupları) — İş Emri Aç modalı + form önizlemesi.
  function routeSteps(productId) {
    const steps = new Map();
    for (const r of routes.filter(x => x.productCodeId === productId)) {
      if (!steps.has(r.sequence)) steps.set(r.sequence, []);
      steps.get(r.sequence).push(r);
    }
    return [...steps.entries()].sort((a, b) => a[0] - b[0]).map(([sequence, group]) => {
      const rep = group.find(g => g.isActive) || group[0];
      return {
        sequence, operationId: rep.operationId, variantLabel: rep.variantLabel, variants: rep.variants || [],
        options: [...new Set(group.map(g => g.workCenterId))],
        activeWc: (group.find(g => g.isActive) || group[0]).workCenterId,
      };
    });
  }

  // Sipariş özeti: son rota adımından ilerleme + ETA + kapasite/termin riski.
  function summary(o) {
    const wos = woByOrder.get(o.id) || [];
    let lastSeq = routeMaxSeq.get(o.productCodeId);
    if (lastSeq == null) lastSeq = wos.reduce((m, w) => Math.max(m, Number(w.sequence) || 0), -Infinity);
    const lastWos = wos.filter(w => Number(w.sequence) === lastSeq);
    const hedef = Number(o.targetQuantity) || 0;
    const uretilen = lastWos.reduce((s, w) => s + (producedByWo.get(w.id) || 0), 0);
    const kalan = Math.max(0, hedef - uretilen);
    const pct = hedef > 0 ? Math.round(uretilen / hedef * 100) : 0;   // hesapKatalog: orderRouteLastStepPct
    const tamamMi = o.status === 'Tamamlandı' || (hedef > 0 && uretilen >= hedef);
    const due = o.requestedDeliveryDate ? parseISO(o.requestedDeliveryDate) : null;
    // ETA — son adım iş emirlerinin en geç bitişi.
    let eta = null;
    if (wos.length && !tamamMi) for (const w of lastWos) { const e = estimateCompletion(w, production, { today }); if (e.etaDate && (!eta || e.etaDate > eta)) eta = e.etaDate; }
    const riskli = !!(eta && due && eta > due);
    // Kapasite yetersiz: kalan / darboğaz günlük kapasite > teslime kalan gün.
    const cap = productBottleneck(o.productCodeId).bottleneck?.capacity ?? null;
    const remDays = due ? daysBetween(today, due) : null;
    const kapasiteYetersiz = !!(isOpen(o) && cap > 0 && kalan > 0 && remDays != null && remDays >= 0 && (kalan / cap > remDays));
    return { wos, lastWos, lastSeq, hedef, uretilen, kalan, pct, tamamMi, due, eta, riskli, kapasiteYetersiz, isEmriVar: wos.length > 0 };
  }
  // Sipariş adımları (sequence grupları): "8 / 10 adım bitti" — İş Emirleri ile aynı kural:
  // adım bitti = Σhedef > 0 ve Σüretilen ≥ Σhedef.
  function stepCounts(o) {
    const bySeq = new Map();
    for (const w of woByOrder.get(o.id) || []) {
      const s = w.sequence ?? 0;
      const c = bySeq.get(s) || { target: 0, done: 0 };
      c.target += Number(w.targetQuantity) || 0;
      c.done += producedByWo.get(w.id) || 0;
      bySeq.set(s, c);
    }
    const steps = [...bySeq.values()];
    return { n: steps.length, done: steps.filter(s => s.target > 0 && s.done >= s.target).length };
  }
  function hasWo(o) { return (woByOrder.get(o.id) || []).length > 0; }

  function visible() {
    const q = search.trim().toLocaleLowerCase('tr');
    const rows = orders.filter(o => {
      if (q) {
        const hay = [...SEARCH_FIELDS.map(k => o[k] || ''), products.byId.get(o.productCodeId)?.code || '', products.byId.get(o.productCodeId)?.name || ''].join(' ').toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      if (filter === 'uretimde') return isOpen(o) && hasWo(o);
      if (filter === 'bekleyen') return isOpen(o) && !(woByOrder.get(o.id) || []).length;
      if (filter === 'geride') { const z = summary(o); return isOpen(o) && (z.kapasiteYetersiz || z.riskli); }
      if (filter === 'tamam') return o.status === 'Tamamlandı';
      return true;
    });
    // Açık → İptal → Tamamlandı; grup içinde teslime göre.
    const rank = (o) => o.status === 'Tamamlandı' ? 2 : o.status === 'İptal' ? 1 : 0;
    return rows.sort((a, b) => rank(a) - rank(b) || String(a.requestedDeliveryDate || '~').localeCompare(String(b.requestedDeliveryDate || '~')));
  }

  render();
  if (params?.id != null) setTimeout(() => focusRow(Number(params.id)), 0);
  // Dil değişince sayfa yeniden çizilir (eskiden abonelik yoktu, ekran Türkçe kalıyordu).
  // Form / iş emri aç penceresi sayfa alanının içinde: çizim alanı sileceği için açık pencere
  // (girilmiş değerleriyle) geri eklenir.
  bindLang(container, () => {
    const acik = [...container.querySelectorAll(':scope > .uo-modal-backdrop')];
    render();
    for (const m of acik) container.appendChild(m);
  });

  function render() {
    const open = orders.filter(isOpen);
    const waiting = open.filter(o => !(woByOrder.get(o.id) || []).length).length;
    const risk = open.filter(o => { const z = summary(o); return z.kapasiteYetersiz || z.riskli; }).length;
    const done = orders.filter(o => o.status === 'Tamamlandı').length;

    container.innerHTML = '';
    const newBtn = el('button', 'btn btn-primary', esc(t('uo.new')));
    newBtn.type = 'button';
    newBtn.id = 'uo-new';
    if (!canWrite) { newBtn.disabled = true; newBtn.title = t('common.readonlyHint'); }
    newBtn.addEventListener('click', () => { if (canWrite) openForm(null); });
    container.appendChild(pageHead({ title: t('menu.orders'), desc: t('uo.desc'), actions: [newBtn] }));
    container.appendChild(flowStrip('production', { current: 2, hint: esc(t('uo.flowHint')) }));
    container.appendChild(counterFilter({
      items: [
        { id: 'hepsi', n: orders.length, label: t('uo.cAll'), desc: t('uo.cAllD') },
        { id: 'uretimde', n: open.length - waiting, label: t('uo.cProd'), desc: t('uo.cProdD') },
        { id: 'bekleyen', n: waiting, label: t('uo.cWait'), desc: t('uo.cWaitD') },
        { id: 'geride', n: risk, label: t('uo.cRisk'), desc: t('uo.cRiskD'), tone: risk ? 'da' : '' },
        { id: 'tamam', n: done, label: t('uo.cDone'), desc: t('uo.cDoneD') },
      ],
      active: filter,
      onChange: (id) => { filter = id; paint(); },
    }));

    const tools = el('div', 'toolbar uo-tools');
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="uo-search" placeholder="${esc(t('uo.searchPlaceholder'))}" aria-label="${esc(t('uo.searchAria'))}" value="${esc(search)}"></div>
      <span class="uo-sum" id="uo-sum"></span>`;
    container.appendChild(tools);
    const host = el('div', 'uo-list');
    host.id = 'uo-table';
    container.appendChild(host);
    container.appendChild(howBox([
      `<b>${esc(t('uo.howStageT'))}</b> ${esc(t('uo.howStage'))}`,
      `<b>${esc(t('uo.howQtyT'))}</b> ${esc(t('uo.howQty'))}`,
      `<b>${esc(t('uo.howEtaT'))}</b> ${esc(t('uo.howEta'))}`,
    ]));

    const inp = tools.querySelector('#uo-search');
    inp.addEventListener('input', () => { search = inp.value; paint(); });
    paint();
  }

  function paint() {
    const list = visible();
    const openWo = orders.filter(isOpen).reduce((s, o) => s + (woByOrder.get(o.id) || []).length, 0);
    const n = list.length === orders.length
      ? t('uo.sumN', { n: fmtTr(orders.length) })
      : t('uo.sumOf', { shown: fmtTr(list.length), total: fmtTr(orders.length) });
    container.querySelector('#uo-sum').innerHTML = `<b>${esc(n)}</b> · ${esc(t('uo.sumWo', { n: fmtTr(openWo) }))}`;

    const host = container.querySelector('#uo-table');
    host.innerHTML = '';
    if (!list.length) { host.appendChild(emptyState({ title: t('uo.empty') })); return; }

    const infos = new Map(list.map(o => [o.id, info(o)]));
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table uo-t">
      <thead><tr>
        <th scope="col">${esc(t('uo.colOrder'))}</th><th scope="col">${esc(t('uo.colProduct'))}</th>
        <th scope="col">${esc(t('uo.colQty'))}</th><th scope="col">${esc(t('uo.colDue'))}</th>
        <th scope="col">${esc(t('uo.colStage'))}</th><th scope="col" class="actions" aria-label="${esc(t('uo.colActions'))}"></th>
      </tr></thead>
      <tbody>${list.map(o => rowHtml(o, infos.get(o.id))).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const o = orders.find(x => x.id === Number(tr.dataset.id));
      const items = menuItems(o);
      if (items.length) tr.querySelector('.uo-act').appendChild(rowMenu(items, { label: t('uo.menuAria', { no: o.orderNo || '' }) }));
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(list, {
      rowId: (o) => o.id,
      title: (o) => `<span class="mono">${esc(o.orderNo || t('common.dash'))}</span>`,
      sub: (o) => esc(subOf(o)),
      fields: [
        { label: () => t('uo.colProduct'), html: (o) => productHtml(o), wide: true },
        { label: () => t('uo.colQty'), html: (o) => qtyHtml(o, infos.get(o.id)), wide: true },
        { label: () => t('uo.colDue'), html: (o) => dueHtml(o, infos.get(o.id)), wide: true },
        { label: () => t('uo.colStage'), html: (o) => stageHtml(o, infos.get(o.id)), wide: true },
      ],
      menu: (o) => menuItems(o),
    }));
    // Bekleyen siparişte Aşama'nın altındaki "İş emri aç" (tablo satırı ve telefon kartı)
    box.querySelectorAll('[data-openwo]').forEach(b => b.addEventListener('click', () => {
      const o = orders.find(x => x.id === Number(b.closest('[data-id]')?.dataset.id));
      if (o) openWoModal(o);
    }));
    host.appendChild(box);
  }

  // Satır için hazır özet + aşama (hesap summary()'de; burada yalnız sunum).
  function info(o) {
    const z = summary(o);
    const started = z.wos.some(w => (producedByWo.get(w.id) || 0) > 0);
    const stage = stageOf({ shipped: o.status === 'Sevk Edildi', finished: z.tamamMi, started, hasWorkOrders: z.isEmriVar });
    return { z, st: stepCounts(o), stage };
  }

  function rowHtml(o, x) {
    return `<tr data-id="${o.id}">
      <td class="uo-c-o"><b class="mono">${esc(o.orderNo || t('common.dash'))}</b>${cellSub(esc(subOf(o)))}</td>
      <td class="uo-c-p">${productHtml(o)}</td>
      <td class="uo-c-q">${qtyHtml(o, x)}</td>
      <td class="uo-c-d">${dueHtml(o, x)}</td>
      <td class="uo-c-s">${stageHtml(o, x)}</td>
      <td class="actions"><div class="uo-act"></div></td>
    </tr>`;
  }

  function subOf(o) { return [o.source ? t('src.' + o.source) : '', o.customer || ''].filter(Boolean).join(' · '); }
  function cellSub(html, cls = '') { return html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : ''; }

  function productHtml(o) {
    const p = products.byId.get(o.productCodeId) || {};
    return `<span class="mono">${esc(p.code || ('#' + o.productCodeId))}</span>${cellSub(esc(p.name || ''))}`;
  }

  // Üretilen / hedef: son rota adımı (summary). İş emri yoksa yalnız hedef.
  function qtyHtml(o, x) {
    const z = x.z;
    if (!z.isEmriVar) return `<span class="uo-qt"><span class="mono">${esc(t('uo.qtyOf', { done: t('common.dash'), target: fmtTr(z.hedef) }))}</span></span>`;
    return `<div class="uo-pg"${hk('orderRouteLastStepPct', { uretilen: z.uretilen, hedef: z.hedef, pct: z.pct, seq: z.lastSeq, orderNo: o.orderNo || '' })}>` +
      progressBar(z.pct, { tone: z.tamamMi ? 'ok' : '' }) +
      `<span class="uo-qt"><span class="mono">${esc(t('uo.qtyOf', { done: fmtTr(z.uretilen), target: fmtTr(z.hedef) }))}</span>` +
      `<span class="mono">%${z.pct}</span></span></div>`;
  }

  // Teslim: istenen tarih (geçtiyse kırmızı) + tahmini bitiş ve gecikme / kapasite uyarısı.
  function dueHtml(o, x) {
    const z = x.z;
    const overdue = !z.tamamMi && z.due && z.due < today;
    const date = o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : t('common.dash');
    let line = '';
    let cls = '';
    if (o.status === 'İptal') line = '';
    else if (z.tamamMi) { line = t('uo.dueDone'); cls = 'r-ok'; }
    else {
      const parts = [];
      if (z.eta) {
        parts.push(t('uo.etaShort', { date: shortDate(z.eta) }));
        if (z.due) { const n = daysBetween(z.due, z.eta); parts.push(n > 0 ? t('wo.lateDays', { n }) : t('wo.onTime')); }
      }
      if (z.kapasiteYetersiz) parts.push(t('uo.capShort'));
      line = parts.join(' · ');
      cls = z.riskli || z.kapasiteYetersiz ? 'r-da' : '';
    }
    return `<span class="mono${overdue ? ' r-da' : ''}">${esc(date)}</span>${cellSub(esc(line), cls)}`;
  }
  // Bu yılsa "22.12", değilse "04.01.2027".
  function shortDate(d) {
    const s = fmtDateTR(fmtISO(d));
    return d.getFullYear() === today.getFullYear() ? s.slice(0, 5) : s;
  }

  // Aşama (5 parça, veriden) + saklanan 9 aşamalı durum. İptal: yalnız rozet.
  function stageHtml(o, x) {
    if (o.status === 'İptal') return `<span class="status-badge neutral">${esc(tStatus(o.status))}</span>`;
    const sub = x.stage === 3 ? t('wo.stepsDone', { d: x.st.done, n: x.st.n })
      : x.stage === 2 ? t('uo.notStarted')
      : x.stage === 4 && o.source === 'satis' ? t('uo.waitShip') : '';
    const openBtn = canWrite && isOpen(o) && !x.z.isEmriVar
      ? `<button type="button" class="btn btn-sm btn-primary uo-openwo" data-openwo>${esc(t('uo.openWo'))}</button>` : '';
    return stageBar(x.stage, { sub }).outerHTML + cellSub(esc(t('uo.statusLine', { s: tStatus(o.status) }))) + openBtn;
  }

  function menuItems(o) {
    return [
      { label: t('uo.viewWo'), onClick: () => { location.hash = `#work-orders?order=${o.id}`; } },
      canWrite ? { label: t('uo.openWo'), onClick: () => openWoModal(o) } : null,
      canWrite ? { label: t('action.edit'), onClick: () => openForm(o) } : null,
      canWrite ? { label: t('action.delete'), danger: true, onClick: () => remove(o) } : null,
    ].filter(Boolean);
  }

  // Tablo satırı ve telefon kartı (hangisi görünüyorsa) — #orders?id= ve iş emri açımı sonrası.
  function focusRow(id) {
    container.querySelectorAll(`#uo-table [data-id="${id}"]`).forEach(n => {
      n.scrollIntoView({ block: 'center' });
      n.classList.add('row-flash');
      setTimeout(() => n.classList.remove('row-flash'), 1600);
    });
  }

  async function reload() {
    orders = (await api.listAll()).data;
    workOrders = (await resource('work-orders').listAll()).data;
    woByOrder.clear();
    for (const w of workOrders) { if (!woByOrder.has(w.orderId)) woByOrder.set(w.orderId, []); woByOrder.get(w.orderId).push(w); }
    render();
  }

  // ---- İş Emri Aç modalı ----
  async function openWoModal(order) {
    const steps = routeSteps(order.productCodeId);
    if (!steps.length) { toast(t('uo.noRoute'), 'danger'); return; }
    const existing = (woByOrder.get(order.id) || []).length;
    if (existing > 0) {
      const ok = await confirmDialog({ title: t('uo.reopenTitle'), body: t('uo.reopenBody', { n: existing }), confirmLabel: t('uo.openWo'), danger: false });
      if (!ok) return;
    }
    // Model: her adım için seçili makineler + varyant.
    const mo = steps.map(s => ({ ...s, picks: [s.activeWc], variantValue: '' }));

    const bd = el('div', 'uo-modal-backdrop');
    bd.innerHTML = `<div class="uo-modal uo-modal-lg" role="dialog" aria-modal="true" aria-labelledby="uo-wo-title">
      <div class="uo-modal-head"><span class="uo-modal-title" id="uo-wo-title">${esc(t('uo.openTitle', { no: order.orderNo || '' }))}</span>${closeBtn()}</div>
      <div class="uo-modal-body">
        <p class="uo-help">${esc(t('uo.openHelp'))}</p>
        <div id="uo-steps"></div>
      </div>
      <div class="uo-modal-foot">
        <span class="mono text-muted uo-wo-count" id="uo-wo-count"></span>
        <button class="btn btn-secondary" data-x>${esc(t('action.cancel'))}</button>
        <button class="btn btn-primary" id="uo-wo-save">${esc(t('uo.openConfirm'))}</button>
      </div>
    </div>`;
    container.appendChild(bd);
    const close = () => bd.remove();
    bd.querySelectorAll('[data-x]').forEach(x => x.addEventListener('click', close));
    bd.addEventListener('click', (e) => { if (e.target === bd) close(); });

    const stepsEl = bd.querySelector('#uo-steps');
    const target = Number(order.targetQuantity) || 0;

    function shareFor(step) {
      const capsArr = step.picks.map(wc => getCapacity(order.productCodeId, wc, step.operationId)?.capacity);
      const known = capsArr.every(c => c != null && c > 0);
      const weights = known ? capsArr : step.picks.map(() => 1);
      const sum = weights.reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      const targets = weights.map((w, i) => { if (i === weights.length - 1) return Math.max(0, target - acc); const v = Math.round(target * w / sum); acc += v; return v; });
      const pct = weights.map(w => Math.round(w / sum * 100));
      return { targets, pct, equalSplit: !known && step.picks.length > 1 };
    }

    function paintSteps() {
      let totalWo = 0;
      stepsEl.innerHTML = mo.map((step, si) => {
        totalWo += step.picks.length;
        const sh = shareFor(step);
        const single = step.options.length < 2;
        const rows = step.picks.map((wc, pi) => {
          const opts = step.options.filter(o => o === wc || !step.picks.includes(o))
            .map(o => `<option value="${o}"${o === wc ? ' selected' : ''}>${esc(centers.label(o))}</option>`).join('');
          return `<div class="uo-mrow">
            <select class="input uo-msel" data-step="${si}" data-pick="${pi}">${opts}</select>
            <span class="mono uo-mpct">%${sh.pct[pi]}</span>
            <span class="mono text-muted uo-mtgt">${esc(fmtTr(sh.targets[pi]))}</span>
            ${step.picks.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm" data-rm="${si}:${pi}">${esc(t('uo.remove'))}</button>` : ''}
          </div>`;
        }).join('');
        const canAdd = step.picks.length < step.options.length;
        const variant = step.variantLabel ? `
          <div class="uo-variant">
            <span class="text-muted">${esc(step.variantLabel)}:</span>
            <select class="input uo-vsel" data-step="${si}">
              <option value="">${esc(t('fk.select'))}</option>
              ${step.variants.map(v => `<option value="${esc(v)}"${v === step.variantValue ? ' selected' : ''}>${esc(v)}</option>`).join('')}
            </select>
          </div>` : '';
        return `<div class="uo-step">
          <div class="uo-step-head"><span class="uo-step-title">${esc(String(step.sequence) + '. ' + ops.label(step.operationId))}</span>
            <span class="text-muted uo-step-meta">${esc(single ? t('uo.singleWc') : t('uo.wcOptions', { n: step.options.length }))}</span></div>
          ${rows}
          ${sh.equalSplit ? `<div class="uo-warn">${esc(t('uo.equalSplit'))}</div>` : ''}
          ${canAdd ? `<button type="button" class="btn btn-ghost btn-sm uo-addm" data-add="${si}">${esc(t('uo.addMachine'))}</button>` : ''}
          ${variant}
        </div>`;
      }).join('');
      bd.querySelector('#uo-wo-count').textContent = t('uo.willOpen', { n: totalWo });
      bindSteps();
    }

    function bindSteps() {
      stepsEl.querySelectorAll('.uo-msel').forEach(sel => sel.addEventListener('change', () => {
        mo[Number(sel.dataset.step)].picks[Number(sel.dataset.pick)] = Number(sel.value); paintSteps();
      }));
      stepsEl.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => {
        const [si, pi] = b.dataset.rm.split(':').map(Number); mo[si].picks.splice(pi, 1); paintSteps();
      }));
      stepsEl.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
        const si = Number(b.dataset.add); const step = mo[si];
        const next = step.options.find(o => !step.picks.includes(o)); if (next != null) step.picks.push(next); paintSteps();
      }));
      stepsEl.querySelectorAll('.uo-vsel').forEach(sel => sel.addEventListener('change', () => { mo[Number(sel.dataset.step)].variantValue = sel.value; }));
    }

    paintSteps();

    bd.querySelector('#uo-wo-save').addEventListener('click', async () => {
      const saveBtn = bd.querySelector('#uo-wo-save'); saveBtn.disabled = true;
      // Plan: her (adım, makine) çifti bir iş emri.
      const plan = [];
      for (const step of mo) {
        const sh = shareFor(step);
        const split = step.picks.length > 1;
        step.picks.forEach((wc, i) => {
          const letter = split ? String.fromCharCode(65 + i) : '';
          const variantSuffix = step.variantValue ? ` (${step.variantValue})` : '';
          const splitLabel = (letter + variantSuffix).trim();
          plan.push({
            woNo: `${order.orderNo}-${step.sequence}`, operationId: step.operationId, workCenterId: wc,
            sequence: step.sequence, targetQuantity: sh.targets[i], splitLabel: splitLabel || null,
          });
        });
      }
      // Tek transaction (POST work-orders/batch) — hepsi ya da hiçbiri (BE Db::transaction).
      const items = plan.map(w => ({
        orderId: order.id, productCodeId: order.productCodeId, woNo: w.woNo, operationId: w.operationId,
        workCenterId: w.workCenterId, sequence: w.sequence, targetQuantity: w.targetQuantity, status: 'Aktif', splitLabel: w.splitLabel,
      }));
      try {
        await request('/work-orders/batch', { method: 'POST', body: { items } });
        toast(t('uo.opened', { n: plan.length }), 'success');
        close();
        await reload();
        focusRow(order.id);
      } catch (err) {
        saveBtn.disabled = false;
        toast((err && err.message) || t('err.GENERIC'), 'danger');
      }
    });
  }

  // ---- Yeni / düzenle formu (modal + canlı rota önizlemesi) ----
  function openForm(row) {
    const editing = !!row;
    // Kayıttaki durum akış listesinde yoksa (ETL'den 'Aktif') seçenek olarak eklenir: yoksa
    // ilk seçenek seçili kalır ve kaydet durumu sessizce değiştirirdi.
    const statusOpts = row?.status && !statuses.includes(row.status) ? [row.status, ...statuses] : statuses;
    const bd = el('div', 'uo-modal-backdrop');
    bd.innerHTML = `<div class="uo-modal uo-modal-md" role="dialog" aria-modal="true" aria-labelledby="uo-f-title">
      <div class="uo-modal-head"><span class="uo-modal-title" id="uo-f-title">${esc(t(editing ? 'uo.editTitle' : 'uo.newTitle'))}</span>${closeBtn()}</div>
      <div class="uo-modal-body">
        <div class="field"><label id="uo-f-product-l">${esc(t('field.product'))} <span class="req">*</span></label><div id="uo-f-product"></div></div>
        <div id="uo-f-preview" class="uo-preview"></div>
        <div class="field"><label for="uo-f-qty">${esc(t('field.targetQuantity'))} <span class="req">*</span></label>
          <input type="number" step="any" class="input mono" id="uo-f-qty" value="${esc(row?.targetQuantity ?? '')}"></div>
        <div class="uo-frow">
          <div class="field"><label for="uo-f-start">${esc(t('field.startDate'))}</label><input type="date" class="input mono" id="uo-f-start" value="${esc(row?.startDate || '')}"></div>
          <div class="field"><label for="uo-f-due">${esc(t('field.requestedShipDate'))}</label><input type="date" class="input mono" id="uo-f-due" value="${esc(row?.requestedDeliveryDate || '')}"></div>
        </div>
        <div class="uo-frow">
          <div class="field"><label for="uo-f-source">${esc(t('field.source'))}</label>
            <select class="input" id="uo-f-source">
              <option value="uretim"${(row?.source || 'uretim') === 'uretim' ? ' selected' : ''}>${esc(t('src.uretim'))}</option>
              <option value="stok"${row?.source === 'stok' ? ' selected' : ''}>${esc(t('src.stok'))}</option>
              ${row?.source === 'satis' ? `<option value="satis" selected>${esc(t('src.satis'))}</option>` : ''}
            </select></div>
          <div class="field"><label for="uo-f-status">${esc(t('field.status'))}</label>
            <select class="input" id="uo-f-status">${statusOpts.map(s => `<option value="${esc(s)}"${(row?.status || statuses[0]) === s ? ' selected' : ''}>${esc(tStatus(s))}</option>`).join('')}</select></div>
        </div>
        <div class="field"><label for="uo-f-note">${esc(t('field.note'))}</label><input type="text" class="input" id="uo-f-note" value="${esc(row?.note || '')}"></div>
        <div class="uo-form-err" id="uo-f-err" role="alert" hidden></div>
      </div>
      <div class="uo-modal-foot">
        <button class="btn btn-secondary" data-x>${esc(t('action.cancel'))}</button>
        <button class="btn btn-primary" id="uo-f-save">${esc(t(editing ? 'action.update' : 'action.add'))}</button>
      </div>
    </div>`;
    container.appendChild(bd);
    const close = () => bd.remove();
    bd.querySelectorAll('[data-x]').forEach(x => x.addEventListener('click', close));

    const productFk = new FkSelect({ source: products.source, rows: products.rows, value: row?.productCodeId ?? null, placeholder: t('ord.selectProduct') });
    bd.querySelector('#uo-f-product').appendChild(productFk.el);
    // Ürün etiketi FK kutusuna bağlı (ekran okuyucu adı okur; etikete tıklayınca kutu odaklanır).
    productFk.control.setAttribute('aria-labelledby', 'uo-f-product-l');
    bd.querySelector('#uo-f-product-l').addEventListener('click', () => productFk.focus());
    const preview = bd.querySelector('#uo-f-preview');
    const paintPreview = () => {
      const pid = productFk.getValue();
      if (pid == null) { preview.innerHTML = ''; return; }
      const steps = routeSteps(pid);
      preview.innerHTML = steps.length
        ? `<span class="text-muted">${esc(t('uo.routePreview'))}:</span> ${steps.map(s => esc(ops.label(s.operationId))).join(' → ')}`
        : `<span class="uo-warn">${esc(t('uo.noRoutePreview'))}</span>`;
    };
    productFk.onChange(paintPreview);
    paintPreview();

    bd.querySelector('#uo-f-save').addEventListener('click', async () => {
      const pid = productFk.getValue();
      const qty = bd.querySelector('#uo-f-qty').value.trim();
      const err = bd.querySelector('#uo-f-err');
      if (pid == null) return showErr(err, t('uo.errProduct'));
      if (!(parseFloat(qty) > 0)) return showErr(err, t('uo.errQty'));
      const payload = {
        productCodeId: pid, targetQuantity: parseFloat(qty),
        startDate: bd.querySelector('#uo-f-start').value || null,
        requestedDeliveryDate: bd.querySelector('#uo-f-due').value || null,
        source: bd.querySelector('#uo-f-source').value,
        status: bd.querySelector('#uo-f-status').value,
        note: bd.querySelector('#uo-f-note').value || null,
      };
      // Durum değişmediyse gönderilmez: listede olmayan eski değer (ETL'den 'Aktif') korunur,
      // sunucu doğrulaması da onu reddetmez.
      if (editing && payload.status === row.status) delete payload.status;
      const save = bd.querySelector('#uo-f-save'); save.disabled = true;
      try {
        if (editing) await api.update(row.id, { ...payload, orderNo: row.orderNo, updatedAt: row.updatedAt });
        else await api.create({ ...payload, orderNo: nextOrderNo() });
        toast(t('toast.saved'), 'success');
        close();
        await reload();
      } catch (e) { save.disabled = false; showErr(err, (e && e.message) || t('err.GENERIC')); }
    });
  }

  function showErr(el2, msg) { el2.textContent = msg; el2.hidden = false; }
  // Pencere kapatma: ortalanmış SVG ×
  function closeBtn() {
    return `<button type="button" class="btn btn-ghost btn-ico" data-x aria-label="${esc(t('action.close'))}">${icon('close', 18)}</button>`;
  }

  // Üretim/stok siparişi için takip no: SP-<yıl>-<sıra>.
  function nextOrderNo() {
    const year = new Date().getFullYear();
    let max = 0;
    for (const o of orders) { const m = String(o.orderNo || '').match(new RegExp('^SP-' + year + '-(\\d+)$')); if (m) max = Math.max(max, parseInt(m[1], 10)); }
    return `SP-${year}-${String(max + 1).padStart(4, '0')}`;
  }

  async function remove(order) {
    const wos = woByOrder.get(order.id) || [];
    if (wos.length) { toast(t('uo.delBlocked', { n: wos.length }), 'danger'); return; }
    const ok = await confirmDialog({ title: t('uo.delTitle'), body: t('uo.delBody', { no: order.orderNo || '' }), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await api.remove(order.id); toast(t('toast.deleted'), 'success'); await reload(); }
    catch (err) { toast(err.message, 'danger'); }
  }
}

function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
