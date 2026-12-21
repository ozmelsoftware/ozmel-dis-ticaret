// Satış Raporları — yeni tasarım (docs/yeni-tasarim-brief.md ekran 17). SALT OKUNUR.
// Liste: 3 sayaç-filtre (Açık siparişler, Zamanında, Geç kalacak), arama, katlanır sipariş
// satırları (ilerleme · şu anki adım · rozet + tahmini bitiş ve gecikme); satır açılınca adım
// çubukları. Pano (TV görünümü) aynı kaldı. Sevk edilen siparişler listede yok (Satış
// Siparişleri → "Sevk edildi"). Hesaplar değişmedi:
//   ilerleme  = biten iş emri ÷ iş emri sayısı (Pano'daki genelYuzde, hesapKatalog: orderStepsPct)
//   adım çubuğu = üretilen ÷ hedef, %100'de kesilir (woProgress)
//   rozet + tahmini bitiş = _orderReport.orderSummary (son adım ETA, darboğaz kapasitesi)
// Katlama durumu collapsible.js anahtarlarıyla (sr.order.{id}) localStorage'da kalır.
// Migration/yeni BE yok — Satış Siparişleri ile aynı listAll çağrıları.

import { resource, request } from '../core/api.js';
import { errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang, tStatus } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { startOfDay, fmtISO } from '../core/report.js';
import { createCapacityHelpers } from '../core/bottleneck.js';
import { isCollapsed, setCollapsed } from '../core/collapsible.js';
import { orderSummary, uretimBittiMi, sevkEdildiMi } from './_orderReport.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, counterFilter, howBox, progressBar } from '../core/ui.js';
import { icon } from '../core/icons.js';

// Görünüm, sayaç ve açık pano satırları oturum boyu korunur (modüle dönünce aynı kalır).
const SR = { view: 'liste', panoOpen: new Set(), filter: 'acik' };
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);

// Rozet türü → [i18n anahtarı, status-badge sınıfı]. 'cancel' metni sipariş durumundan gelir.
const BADGE = {
  wait: ['ss.stWaiting', 'warn'],
  cancel: [null, 'neutral'],
  late: ['sr.bLate', 'danger'],
  cap: ['ss.stCapacity', 'warn'],
  ok: ['ss.stOnTime', 'success'],
};

export async function viewSalesReports(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, ops, centers, orders, workOrders, production, routes, caps, wh, plans;
  try {
    let allOrders;
    [products, ops, centers, allOrders, workOrders, production, routes, caps, wh, plans] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      loadLookup('work-centers', mapNamed),
      resource('orders').listAll().then(r => r.data),
      resource('work-orders').listAll().then(r => r.data),
      resource('production').listAll().then(r => r.data),
      resource('routes').listAll().then(r => r.data),
      resource('capacities').listAll().then(r => r.data),
      request('/working-hours').then(r => r.data),
      resource('machine-plans').listAll().then(r => r.data),
    ]);
    orders = allOrders.filter(o => o.source === 'satis');
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewSalesReports(container) }));
    return;
  }

  // İki ayrı kapasite (ETA adım kapasitesi / Kapasite Yetersiz darboğazı) — Satış Siparişleri ile aynı bağlam.
  const { getCapacity, productBottleneck } = createCapacityHelpers({ caps, routes, wh, products, ops, centers, t });
  const woByOrder = new Map();
  for (const w of workOrders) { if (!woByOrder.has(w.orderId)) woByOrder.set(w.orderId, []); woByOrder.get(w.orderId).push(w); }
  const producedByWo = new Map();
  for (const p of production) producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (Number(p.actualQuantity) || 0));
  const today = startOfDay(new Date());
  const ctx = { woByOrder, producedByWo, production, plans, today, getCapacity, productBottleneck, products, ops, centers };

  // — Pano yardımcıları (referans siparisGenelYuzde / siparisTamamlandiMi / workOrderStats.pct) —
  const todayISO = fmtISO(today);
  const stepsOf = (o) => (woByOrder.get(o.id) || []).slice().sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  const woDone = (w) => producedByWo.get(w.id) || 0;
  // hesapKatalog: woProgress (woPct), orderStepsPct (genelYuzde)
  const woPct = (w) => { const tgt = w.targetQuantity || 0; return tgt > 0 ? Math.min(100, Math.round(woDone(w) / tgt * 100)) : 0; };
  const genelYuzde = (o) => { const s = stepsOf(o); if (!s.length) return 0; const done = s.filter(w => (w.targetQuantity || 0) > 0 && woDone(w) >= w.targetQuantity).length; return Math.round(done / s.length * 100); };
  const tamamMi = (o) => uretimBittiMi(o, ctx);
  const dash = t('common.dash');

  // Sevk edilmemiş (açık) siparişlerin bilgisi; sevk edilenler listede yok.
  const open = orders.filter(o => !sevkEdildiMi(o));
  let search = '';
  const infos = new Map();

  render();
  bindLang(container, render);

  // Rozet türü — _orderReport.orderStatus ile aynı öncelik: iş emri yok → İptal →
  // Gecikme riski (tahmini bitiş > teslim) → Kapasite yetersiz → Zamanında.
  function kindOf(o, z) {
    if (!z.isEmriVar) return 'wait';
    if (o.status === 'İptal') return 'cancel';
    if (z.riskli) return 'late';
    if (z.kapasiteYetersiz) return 'cap';
    return 'ok';
  }
  function infoOf(o) {
    if (infos.has(o.id)) return infos.get(o.id);
    const z = orderSummary(o, ctx);
    const steps = stepsOf(o);
    const isDone = (w) => (w.targetQuantity || 0) > 0 && woDone(w) >= w.targetQuantity;
    const done = steps.filter(isDone).length;
    const x = { z, kind: kindOf(o, z), steps, done, n: steps.length, pct: genelYuzde(o),
      cur: steps.find(w => !isDone(w)) || null, started: steps.some(w => woDone(w) > 0) };
    infos.set(o.id, x);
    return x;
  }

  // Bu yılsa "22.12", değilse "04.01.2027".
  function shortDate(d) {
    const s = fmtDateTR(fmtISO(d));
    return d.getFullYear() === today.getFullYear() ? s.slice(0, 5) : s;
  }
  function sub(text, cls = '') { return text ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${esc(text)}</span>` : ''; }

  function visible() {
    const q = search.trim().toLocaleLowerCase('tr');
    let list = open;
    if (SR.filter !== 'acik') list = list.filter(o => infoOf(o).kind === SR.filter);
    if (q) list = list.filter(o => {
      const p = products.byId.get(o.productCodeId) || {};
      const hay = [o.customer || '', o.salesOrderNo || '', o.orderNo || '', p.code || '', p.name || '']
        .join(' ').toLocaleLowerCase('tr');
      return hay.includes(q);
    });
    // Geç kalacaklar üstte, sonra teslim tarihi (boş en sonda).
    return list.slice().sort((a, b) =>
      (infoOf(a).kind === 'late' ? 0 : 1) - (infoOf(b).kind === 'late' ? 0 : 1)
      || (a.requestedDeliveryDate || '9999-99-99').localeCompare(b.requestedDeliveryDate || '9999-99-99')
      || a.id - b.id);
  }

  function render() {
    container.innerHTML = '';
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('sr.viewAria'));
    seg.innerHTML = [['liste', 'sr.viewList'], ['pano', 'sr.viewPano']].map(([v, k]) =>
      `<label class="seg-opt"><input type="radio" name="sr-view" value="${v}"${SR.view === v ? ' checked' : ''}>${esc(t(k))}</label>`).join('');
    seg.addEventListener('change', (e) => { SR.view = e.target.value; render(); });
    container.appendChild(pageHead({ title: t('menu.sales'), desc: t('sr.desc'), actions: [seg] }));

    if (SR.view === 'pano') {
      const host = document.createElement('div');
      host.id = 'sr-pano';
      container.appendChild(host);
      paintPano();
      return;
    }
    if (orders.length === 0) {
      container.appendChild(emptyState({ title: t('sr.emptyTitle'), message: t('sr.emptyBody') }));
      return;
    }

    const count = (k) => open.filter(o => infoOf(o).kind === k).length;
    container.appendChild(counterFilter({
      items: [
        { id: 'acik', n: open.length, label: t('ss.cOpen') },
        { id: 'ok', n: count('ok'), label: t('ss.stOnTime'), desc: t('sr.cOkD'), tone: 'ok' },
        { id: 'late', n: count('late'), label: t('sr.bLate'), desc: t('sr.cLateD'), tone: 'da' },
      ],
      active: SR.filter,
      onChange: (id) => { SR.filter = id; render(); },
    }));

    const tools = document.createElement('div');
    tools.className = 'toolbar ss-tools';
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="sr-search" placeholder="${esc(t('sr.searchPh'))}" aria-label="${esc(t('sr.searchPh'))}" value="${esc(search)}"></div>
      <span class="ur-sp"></span><span class="ss-sum" id="sr-sum"></span>`;
    container.appendChild(tools);
    const host = document.createElement('div');
    host.id = 'sr-list';
    container.appendChild(host);
    container.appendChild(howBox([
      `<b>${esc(t('sr.how1T'))}</b> ${esc(t('sr.how1'))}`,
      `<b>${esc(t('sr.how2T'))}</b> ${esc(t('sr.how2'))}`,
      `<b>${esc(t('sr.how3T'))}</b> ${esc(t('sr.how3'))}`,
    ], { title: t('sr.howTitle') }));

    const inp = tools.querySelector('#sr-search');
    inp.addEventListener('input', () => { search = inp.value; paint(); });
    paint();
  }

  function paint() {
    const list = visible();
    container.querySelector('#sr-sum').textContent = [t('ss.sumN', { n: list.length }), t('sr.sortLate')].join(' · ');
    const host = container.querySelector('#sr-list');
    host.innerHTML = '';
    if (list.length === 0) {
      host.appendChild(emptyState({ title: t('ss.empty') }));
      return;
    }
    const box = document.createElement('div');
    box.className = 'sr-list';
    for (const o of list) box.appendChild(rowEl(o));
    host.appendChild(box);
  }

  function badgeHtml(o, x) {
    const [key, cls] = BADGE[x.kind];
    return `<span class="status-badge ${cls}">${esc(key ? t(key) : tStatus(o.status))}</span>`;
  }

  // İlerleme: biten iş emri ÷ iş emri sayısı (Pano ile aynı) + şu anki adım.
  function progHtml(o, x) {
    if (!x.n) return `<span class="sr-pg-l">${esc(t('ss.noWoShort'))}</span>`;
    const all = x.done === x.n;
    const tail = all ? '' : !x.started ? '' : x.cur ? t('ss.nowAt', { op: ops.label(x.cur.operationId) }) : '';
    const text = !x.started && !all ? t('sr.notStarted') : [t('wo.stepsDone', { d: x.done, n: x.n }), tail].filter(Boolean).join(' · ');
    return `<span class="sr-pgw"${hk('orderStepsPct', { done: x.done, n: x.n, pct: x.pct, orderNo: o.orderNo || o.salesOrderNo || '' })}>` +
      progressBar(x.pct, { tone: all ? 'ok' : '' }) +
      `<span class="sr-pg-l"><span class="mono">%${x.pct}</span> · ${esc(text)}</span></span>`;
  }

  // Tahmini bitiş (son adım) ve teslimden kaç gün geç; üretimi biten "Tamamlandı".
  function etaHtml(o, x) {
    const z = x.z;
    if (x.kind === 'cancel' || !z.isEmriVar) return '';
    if (z.doneByProduction) return sub(t('ss.stDone'), 'r-ok');
    if (!z.eta) return '';
    const parts = [t('uo.etaShort', { date: shortDate(z.eta) })];
    if (z.due) { const n = daysBetween(z.due, z.eta); if (n > 0) parts.push(t('wo.lateDays', { n })); }
    return sub(parts.join(' · '), z.riskli ? 'r-da' : '');
  }

  function rowEl(o) {
    const x = infoOf(o);
    const p = products.byId.get(o.productCodeId) || {};
    const key = `sr.order.${o.id}`;
    const meta = [o.customer || '', t('sr.metaQty', { n: fmtTr(o.targetQuantity) }),
      o.requestedDeliveryDate ? t('sr.metaDue', { date: fmtDateTR(o.requestedDeliveryDate) }) : ''].filter(Boolean).join(' · ');
    const d = document.createElement('details');
    d.className = 'sr-row';
    d.dataset.id = o.id;
    d.innerHTML = `<summary>
      <span class="sr-car" aria-hidden="true">${icon('next', 14)}</span>
      <span class="sr-id"><span class="mono sr-no">${esc(o.orderNo || o.salesOrderNo || dash)}</span><span class="sr-pr"> · ${esc([p.code || ('#' + o.productCodeId), p.name || ''].filter(Boolean).join(' '))}</span>${sub(meta)}</span>
      <span class="sr-pg">${progHtml(o, x)}</span>
      <span class="sr-st">${badgeHtml(o, x)}${etaHtml(o, x)}</span>
    </summary><div class="sr-ops"></div>`;
    if (!isCollapsed(key, true)) { d.open = true; fillOps(d, o, x); }
    d.addEventListener('toggle', () => {
      setCollapsed(key, !d.open);
      if (d.open && !d.dataset.filled) fillOps(d, o, x);
    });
    return d;
  }

  // Açılan satır: her iş emri (adım) çubuğu; şu anki adım kalın. Altta son adım özeti + ayrıntı bağlantısı.
  function fillOps(d, o, x) {
    d.dataset.filled = '1';
    const host = d.querySelector('.sr-ops');
    const z = x.z;
    const steps = x.steps.map(w => {
      const pct = woPct(w);
      const lbl = `${w.sequence ?? ''}${w.splitLabel ? '/' + w.splitLabel : ''} · ${ops.label(w.operationId)}`;
      return `<div class="sr-op${w === x.cur && x.started ? ' cu' : ''}"${hk('woProgress', {
        done: woDone(w), target: w.targetQuantity || 0, pct, left: Math.max(0, (w.targetQuantity || 0) - woDone(w)), label: ops.label(w.operationId) })}>` +
        `<span class="sr-op-n">${esc(lbl)}</span>${progressBar(pct, { tone: pct >= 100 ? 'ok' : '' })}<span class="mono sr-op-p">%${pct}</span></div>`;
    }).join('');
    const foot = z.isEmriVar ? t('sr.lastStep', { u: fmtTr(z.uretilen), h: fmtTr(z.hedef), k: fmtTr(z.kalan) }) : t('ss.noWo');
    host.innerHTML = (steps ? `<div class="sr-opl">${steps}</div>` : '') +
      `<div class="sr-ops-f"><span>${esc(foot)}</span><a href="#satis-siparisleri?id=${o.id}">${esc(t('ss.openDetail'))} →</a></div>`;
  }

  function paintPano() {
    const host = container.querySelector('#sr-pano');
    const dash = t('common.dash');
    // Üretimi biten ya da sevk edilen sipariş panoda yok (24 Kasım referansı).
    const list = orders.filter(o => !tamamMi(o) && !sevkEdildiMi(o))
      .sort((a, b) => (a.requestedDeliveryDate || '9999-99-99').localeCompare(b.requestedDeliveryDate || '9999-99-99'));

    const body = list.length === 0
      ? `<div style="color:#8b949e; text-align:center; padding:60px 0; font-size:16px;">${esc(t('sr.panoEmpty'))}</div>`
      : `<div style="display:flex; flex-direction:column; gap:10px;">${list.map(o => {
        const steps = stepsOf(o);
        const gecikmis = o.requestedDeliveryDate && o.requestedDeliveryDate < todayISO;
        const acik = SR.panoOpen.has(o.id);
        const gy = genelYuzde(o);
        const renk = gy >= 100 ? '#3fb950' : gy > 0 ? '#58a6ff' : '#30363d';
        const p = products.byId.get(o.productCodeId) || {};
        return `<div>
          <div class="sr-pano-bar" data-oid="${o.id}" style="position:relative; height:52px; background:#21262d; border-radius:8px; overflow:hidden; cursor:var(--imlec-el); border:1px solid #30363d;">
            <div style="position:absolute; inset:0; width:${gy}%; background:${renk}; transition:width .2s;"></div>
            <div style="position:relative; z-index:1; height:100%; display:flex; align-items:center; justify-content:space-between; padding:0 18px;">
              <div style="display:flex; align-items:center; gap:12px; min-width:0; overflow:hidden;">
                <span style="font-family:var(--font-mono); font-size:11px; color:#e6edf3; opacity:.85;">${acik ? '▼' : '▶'}</span>
                <span style="font-family:var(--font-mono); font-weight:700; font-size:19px; color:#e6edf3; text-shadow:0 1px 2px rgba(0,0,0,.4);">${esc(o.orderNo || o.salesOrderNo || '')}</span>
                ${steps.length === 0 ? `<span style="font-size:13px; color:#f0883e;">${esc(t('sr.panoWaiting'))}</span>` : ''}
                ${gecikmis ? `<span style="font-size:12px; color:#f85149; font-weight:600;">${esc(t('sr.panoLate'))}</span>` : ''}
                <span class="sr-pano-meta">${esc(o.customer || dash)} · <b>${esc(p.code || ('#' + o.productCodeId))}</b> · ${esc(t('sr.metaQty', { n: fmtTr(o.targetQuantity) }))} · ${esc(t('sr.metaDue', { date: o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : dash }))}</span>
              </div>
              <span style="font-family:var(--font-mono); font-weight:700; font-size:19px; color:#e6edf3; text-shadow:0 1px 2px rgba(0,0,0,.4);"${hk('orderStepsPct', {
                done: steps.filter(w => (w.targetQuantity || 0) > 0 && woDone(w) >= w.targetQuantity).length, n: steps.length, pct: gy, orderNo: o.orderNo || o.salesOrderNo || '' })}>%${gy}</span>
            </div>
          </div>
          ${acik ? `<div style="background:#161b22; border:1px solid #30363d; border-top:none; border-radius:0 0 8px 8px; padding:16px 20px;">
            ${steps.length === 0 ? '' : `<div style="display:flex; flex-direction:column; gap:9px;">${steps.map(w => {
              const pct = woPct(w);
              const barRenk = pct >= 100 ? '#3fb950' : pct > 0 ? '#58a6ff' : '#30363d';
              return `<div style="display:grid; grid-template-columns:140px 1fr 42px; align-items:center; gap:10px;"${hk('woProgress', {
                done: woDone(w), target: w.targetQuantity || 0, pct, left: Math.max(0, (w.targetQuantity || 0) - woDone(w)), label: ops.label(w.operationId) })}>
                <span style="font-size:14px; color:${pct > 0 ? '#e6edf3' : '#6e7681'};">${esc(ops.label(w.operationId))}</span>
                <div style="height:10px; background:#21262d; border-radius:5px; overflow:hidden;"><div style="height:100%; width:${pct}%; background:${barRenk};"></div></div>
                <span style="font-size:14px; font-family:var(--font-mono); color:#8b949e; text-align:right;">${pct}</span>
              </div>`;
            }).join('')}</div>`}
          </div>` : ''}
        </div>`;
      }).join('')}</div>`;

    host.innerHTML = `
      <div id="satis-pano-root" style="background:#0d1117; border-radius:8px; padding:24px; overflow:auto; box-sizing:border-box;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">
          <div style="color:#e6edf3; font-family:var(--font-heading); font-size:22px; font-weight:600;">${esc(t('sr.panoTitle'))}</div>
          <button class="btn btn-sm btn-ghost sr-pano-fs" style="color:#e6edf3; border-color:#30363d;">⛶ ${esc(t('pano.fullscreen'))}</button>
        </div>
        ${body}
      </div>`;

    host.querySelectorAll('.sr-pano-bar').forEach(el => el.addEventListener('click', () => {
      const id = Number(el.dataset.oid);
      if (SR.panoOpen.has(id)) SR.panoOpen.delete(id); else SR.panoOpen.add(id);
      paintPano();
    }));
    const fs = host.querySelector('.sr-pano-fs');
    if (fs) fs.addEventListener('click', () => {
      const root = host.querySelector('#satis-pano-root');
      if (document.fullscreenElement) document.exitFullscreen();
      else if (root && root.requestFullscreen) root.requestFullscreen().catch(() => {});
    });
  }
}
