// İş Emirleri — yeni tasarım (21 Aralık, docs/yeni-tasarim-brief.md ekran 3; tasarım: Claude
// Design "İş Emirleri"). Referans: v78 viewWorkOrders / viewWorkOrdersSiparisBazli /
// viewWorkOrdersListe / viewDurusKayitlari. Spec: docs/is-emirleri-brief.md.
//
// Üç görünüm (başlıktaki sekme, seçim localStorage'da):
//   Siparişe göre   solda sipariş listesi, sağda seçili siparişin adım tablosu; satıra
//                   tıklayınca iş emri no, plan günleri ve üretim kayıtları açılır.
//   Tüm iş emirleri planlı / plansız iki grup.
//   Duruş kayıtları nedeni eksik duruşları tamamlama aracı.
// HESAPLAR DEĞİŞMEDİ (kullanıcı kararı: önce yalnız tasarım): eta.js (estimateCompletion),
// capacity.js (downtimeMinutes, shiftTarget), sipariş/adım/iş emri yüzdeleri aynı formülle.
//
// i18n: makine/ürün/operasyon adları sunucudan geldiği gibi basılır (çevrilmez), etiketler
// t() ile. focusId (#work-orders?id=<işEmriId>) korunur: gelen id bir iş emriyse siparişi
// seçilir, o adımın ayrıntısı açılır. Siparişten gelen bağlantı #work-orders?order=<siparişId>.

import { resource, request, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed, withCurrent } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR, fmtDuration } from '../core/format.js';
import { startOfDay, parseISO } from '../core/report.js';
import { estimateCompletion } from '../core/eta.js';
import { downtimeMinutes, shiftTarget } from '../core/capacity.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, flowStrip, howBox, stageBar, stageOf, rowMenu, alertRow, splitLayout, mobileCards, progressBar } from '../core/ui.js';
import { icon } from '../core/icons.js';

const TAB_LS = 'ozmel.wo.tab';
// Sabitler MODÜL SEVİYESİNDE — render() ilk çağrıda bunları kullanır; fonksiyon içinde
// sonradan tanımlanırsa TDZ hatası verir (node --check yakalamaz).
const TABS = [['siparis', 'wo.tabOrder'], ['liste', 'wo.tabList'], ['durus', 'wo.tabDowntime']];
const O_FILTERS = [['devam', 'wo.ofActive'], ['biten', 'wo.ofDone'], ['hepsi', 'wo.ofAll']];
const LIST_FILTERS = [['hepsi', 'wo.fAll'], ['aktif', 'wo.fActive'], ['tamam', 'wo.fDone']];
const PLAN_DAYS_SHOWN = 6;
const DAY_MS = 86400000;
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

export async function viewWorkOrders(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let products, ops, centers, operators, reasons, orders, workOrders, production, routes, plans, wh;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [products, ops, centers, operators, reasons, orders, workOrders, production, routes, plans, wh] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      loadLookup('work-centers', mapNamed),
      loadLookup('operators', (o) => ({ id: o.id, code: o.badgeNo, name: o.fullName })),
      loadLookup('downtime-reasons', (r) => ({ id: r.id, name: r.name, isActive: r.isActive })),
      d('orders'), d('work-orders'), d('production'), d('routes'), d('machine-plans'),
      request('/working-hours').then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewWorkOrders(container, params) }));
    return;
  }

  const today = startOfDay(new Date());
  const todayIso = fmtISOLocal(today);

  // --- türetmeler (bakım araçları veriyi değiştirince computeDerived ile yeniden kurulur) ---
  const woByOrder = new Map();        // orderId -> [wo]
  const producedByWo = new Map();     // woId -> toplam üretilen
  const prodByWo = new Map();         // woId -> [üretim kaydı]
  const planDatesByWo = new Map();    // woId -> Set(tarih) (machine_plans)
  const woById = new Map();           // woId -> wo
  const summaries = new Map();        // orderId -> özet
  const orderById = new Map(orders.map(o => [o.id, o]));   // siparişler değişmez
  const reasonName = (id) => { const r = reasons.byId.get(id); return r ? r.name : ''; };
  const produced = (w) => producedByWo.get(w.id) || 0;

  function computeDerived() {
    for (const m of [woByOrder, producedByWo, prodByWo, planDatesByWo, woById, summaries]) m.clear();
    for (const w of workOrders) {
      if (!woByOrder.has(w.orderId)) woByOrder.set(w.orderId, []);
      woByOrder.get(w.orderId).push(w);
      woById.set(w.id, w);
    }
    for (const p of production) {
      producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (p.actualQuantity || 0));
      if (!prodByWo.has(p.workOrderId)) prodByWo.set(p.workOrderId, []);
      prodByWo.get(p.workOrderId).push(p);
    }
    for (const pl of plans) {
      if (pl.workOrderId == null || !pl.date) continue;
      if (!planDatesByWo.has(pl.workOrderId)) planDatesByWo.set(pl.workOrderId, new Set());
      planDatesByWo.get(pl.workOrderId).add(pl.date);
    }
    for (const o of orders) summaries.set(o.id, summaryOf(o));
  }
  computeDerived();

  // İş emri/üretim değişince (bakım araçları) taze çek + türetmeleri kur + yeniden çiz.
  async function reloadAll() {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [workOrders, production, plans] = await Promise.all([d('work-orders'), d('production'), d('machine-plans')]);
    computeDerived();
    render();
  }

  // Bir siparişin iş emirlerini sıraya (sequence) göre adımlara böler; aynı sırada birden
  // çok iş emri (farklı makine) → bölünmüş adım (A/B).
  function stepsOf(o) {
    const wos = (woByOrder.get(o.id) || []).slice()
      .sort((a, b) => (a.sequence ?? 1e9) - (b.sequence ?? 1e9) || String(a.woNo).localeCompare(String(b.woNo), 'tr'));
    const bySeq = new Map();
    for (const w of wos) { const s = w.sequence ?? 0; if (!bySeq.has(s)) bySeq.set(s, []); bySeq.get(s).push(w); }
    return [...bySeq.entries()].sort((a, b) => a[0] - b[0]).map(([sequence, group]) => {
      const target = group.reduce((s, w) => s + (Number(w.targetQuantity) || 0), 0);
      const done = group.reduce((s, w) => s + produced(w), 0);
      return { sequence, group, target, done, split: group.length > 1 };
    });
  }

  // Sipariş özeti: ilerleme (zincir min(üretilen,hedef)/hedef), hesaplanan durum, termin riski.
  function summaryOf(o) {
    const wos = woByOrder.get(o.id) || [];
    const hedef = wos.reduce((s, w) => s + (Number(w.targetQuantity) || 0), 0);
    const uretilen = wos.reduce((s, w) => s + Math.min(produced(w), Number(w.targetQuantity) || 0), 0);
    const pct = hedef > 0 ? Math.min(100, Math.round(uretilen / hedef * 100)) : 0;   // hesapKatalog: orderQtyPct
    const tamamMi = o.status === 'Tamamlandı' || (hedef > 0 && uretilen >= hedef);
    const due = o.requestedDeliveryDate ? parseISO(o.requestedDeliveryDate) : null;
    let eta = null;
    if (wos.length && !tamamMi) {
      const lastSeq = wos.reduce((m, w) => Math.max(m, w.sequence ?? 0), 0);
      for (const w of wos.filter(w => (w.sequence ?? 0) === lastSeq)) {
        const e = estimateCompletion(w, production, { today });
        if (e.etaDate && (!eta || e.etaDate > eta)) eta = e.etaDate;
      }
    }
    const riskli = !!(eta && due && eta > due);
    const status = !wos.length ? 'waiting'
      : o.status === 'İptal' ? 'stopped'
      : tamamMi ? 'done'
      : riskli ? 'risk' : 'active';
    return { wos, hedef, uretilen, pct, tamamMi, due, eta, riskli, status };
  }

  // --- görünüm durumu (ilk render()'dan ÖNCE tanımlı olmalı) ---
  let tab = readTab();
  let secili = null;                  // seçili sipariş id
  let arama = '';
  let oFiltre = 'devam';              // devam | biten | hepsi (sol liste)
  let planTarihi = '';                // sol kolon plan tarihi filtresi
  const acikAdim = new Map();         // 'orderId|sequence' -> ayrıntı açık mı
  const eksikEkleniyor = new Set();   // orderId: "Eksikleri ekle" isteği sürüyor (çift tıklama)
  let orderUI = null;                 // { list, detail, split, steps } — Siparişe göre görünümü
  // Tüm iş emirleri
  let listeArama = '';
  let listeFiltre = 'hepsi';          // hepsi | aktif | tamam
  let listeTarihi = '';
  // Duruş kayıtları
  let durusTarihi = '';

  // focusId: gelen id bir iş emriyse → siparişini seç, görünümü Siparişe göre yap, adımı aç.
  if (params?.id != null) {
    const w = workOrders.find(x => String(x.id) === String(params.id));
    if (w && w.orderId != null) {
      tab = 'siparis'; secili = w.orderId;
      acikAdim.set(w.orderId + '|' + (w.sequence ?? 0), true);
      const st = summaries.get(w.orderId)?.status;
      if (st === 'done' || st === 'stopped') oFiltre = 'hepsi';
    }
  } else if (params?.order != null && orderById.has(Number(params.order))) {
    // #work-orders?order=<siparişId>: siparişten gelen bağlantı (Üretim/Satış Siparişleri). Eskiden
    // sipariş id'si ?id= ile gelip iş emri id'si sanılıyordu: başka siparişin iş emriyle çakışırsa
    // yanlış sipariş, çakışmazsa hiçbiri seçiliyordu.
    const oid = Number(params.order);
    tab = 'siparis'; secili = oid;
    const st = summaries.get(oid)?.status;
    if (st === 'done' || st === 'stopped') oFiltre = 'hepsi';
  }

  render();
  bindLang(container, () => render());

  // ---------- kabuk ----------
  // focusSel: yeniden çizimden sonra odağın döneceği öğe (klavyeyle gezen kaybolmasın).
  function render(focusSel) {
    closeOrderUI();
    container.innerHTML = '';
    const root = el('div', 'wo-root');
    root.appendChild(pageHead({ title: t('menu.work-orders'), desc: t('wo.desc'), actions: [tabSeg()] }));
    root.appendChild(flowStrip('production', { current: 3, hint: esc(t('wo.flowHint')) }));
    const body = el('div', 'wo-body');
    root.appendChild(body);
    container.appendChild(root);
    if (tab === 'siparis') renderOrderTab(body);
    else if (tab === 'liste') renderListTab(body);
    else renderDowntimeTab(body);
    if (focusSel) container.querySelector(focusSel)?.focus({ preventScroll: true });
  }

  function tabSeg() {
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('wo.viewAria'));
    seg.innerHTML = TABS.map(([id, key]) =>
      `<label class="seg-opt"><input type="radio" name="wo-tab" value="${id}"${id === tab ? ' checked' : ''}>${esc(t(key))}</label>`).join('');
    seg.addEventListener('change', (e) => {
      if (e.target.name !== 'wo-tab') return;
      tab = e.target.value; writeTab(tab); render('input[name="wo-tab"]:checked');
    });
    return seg;
  }

  // Ortak süzgeç satırı parçaları
  function segHtml(name, aria, items, active) {
    return `<div class="seg" role="radiogroup" aria-label="${esc(aria)}">${items.map(([id, label]) =>
      `<label class="seg-opt"><input type="radio" name="${name}" value="${id}"${id === active ? ' checked' : ''}>${label}</label>`).join('')}</div>`;
  }
  function dateHtml(id, value) {
    return `<div class="wo-pdate"><label for="${id}">${esc(t('wo.planDateLabel'))}</label>
      <input type="date" class="input" id="${id}" value="${esc(value)}">
      ${value ? `<button type="button" class="btn btn-ghost btn-sm" data-clear="${id}">${esc(t('wo.allBtn'))}</button>` : ''}</div>`;
  }

  // ---------- SEKME 3: Duruş kayıtları ----------
  // Duruşu olan üretim kayıtları (downtime_start + downtime_end dolu). Bir veri temizleme
  // aracı: nedeni girilmemiş duruşları bulup Düzenle ile tamamlamak için.
  function downtimeRows() {
    const rows = production
      .filter(r => r.downtimeStart && r.downtimeEnd)
      .filter(r => !durusTarihi || r.date === durusTarihi);
    rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))
      || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return rows;
  }

  function renderDowntimeTab(host) {
    const tools = el('div', 'wo-tools');
    tools.innerHTML = `
      <div class="wo-pdate"><label for="wo-dtdate">${esc(t('field.date'))}</label>
        <input type="date" class="input" id="wo-dtdate" value="${esc(durusTarihi)}">
        ${durusTarihi ? `<button type="button" class="btn btn-ghost btn-sm" data-clear="wo-dtdate">${esc(t('wo.allBtn'))}</button>` : ''}</div>
      <span class="status-badge neutral" id="wo-dtcount"></span>
      <span class="status-badge danger" id="wo-dtmissing" hidden></span>`;
    host.appendChild(tools);
    host.appendChild(el('p', 'wo-note', esc(t('wo.dtDesc'))));
    const body = el('div', 'wo-dtbody');
    body.id = 'wo-dtbody';
    host.appendChild(body);
    tools.querySelector('#wo-dtdate').addEventListener('change', (e) => { durusTarihi = e.target.value; render('#wo-dtdate'); });
    tools.querySelector('[data-clear]')?.addEventListener('click', () => { durusTarihi = ''; render('#wo-dtdate'); });
    renderDowntimeBody();
  }

  function renderDowntimeBody() {
    const rows = downtimeRows();
    const missing = rows.filter(r => !r.downtimeReasonId).length;
    const countEl = container.querySelector('#wo-dtcount');
    if (countEl) countEl.textContent = t('wo.recordCount', { n: rows.length });
    const missEl = container.querySelector('#wo-dtmissing');
    if (missEl) { missEl.hidden = !missing; missEl.textContent = t('wo.dtMissing', { n: missing }); }

    const body = container.querySelector('#wo-dtbody');
    body.innerHTML = '';
    if (rows.length === 0) {
      body.appendChild(emptyState({ title: durusTarihi ? t('wo.dtEmptyDate') : t('wo.dtEmpty') }));
      return;
    }
    const info = (r) => {
      const w = woById.get(r.workOrderId);
      return {
        w, code: w ? (products.byId.get(w.productCodeId)?.code || '—') : '—',
        op: w && w.operationId ? ops.label(w.operationId) : '—',
        shift: r.shift ? t('shift.' + r.shift) : '—',
        dt: downtimeMinutes(r.downtimeStart, r.downtimeEnd, wh),
      };
    };
    const reasonHtml = (r) => r.downtimeReasonId
      ? esc(reasonName(r.downtimeReasonId))
      : `<span class="status-badge danger">${esc(t('wo.reasonMissing'))}</span>`;
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table wo-dtt">
      <thead><tr>
        <th scope="col">${esc(t('wo.colDate'))}</th><th scope="col">${esc(t('wo.colWo'))}</th>
        <th scope="col">${esc(t('wo.colOperation'))}</th><th scope="col" class="num">${esc(t('wo.colDuration'))}</th>
        <th scope="col">${esc(t('wo.colReason'))}</th>${canWrite ? '<th scope="col" class="actions"></th>' : ''}
      </tr></thead>
      <tbody>${rows.map(r => {
        const x = info(r);
        return `<tr class="${r.downtimeReasonId ? '' : 'wo-miss'}">
          <td class="mono">${esc(fmtDateTR(r.date) || '—')}</td>
          <td><span class="mono">${esc(x.w ? woLabelFull(x.w) : '#' + r.workOrderId)}</span><span class="cell-sub mono">${esc(x.code)}</span></td>
          <td>${esc(x.op)}<span class="cell-sub">${esc(x.shift)}</span></td>
          <td class="num mono">${x.dt > 0 ? esc(fmtDuration(x.dt)) : '—'}</td>
          <td>${reasonHtml(r)}</td>
          ${canWrite ? `<td class="actions"><button type="button" class="btn btn-sm" data-dt="${esc(String(r.id))}">${esc(t('wo.edit'))}</button></td>` : ''}
        </tr>`;
      }).join('')}</tbody></table>`;
    box.appendChild(wrap);
    box.appendChild(mobileCards(rows, {
      title: (r) => `<span class="mono">${esc(fmtDateTR(r.date) || '—')}</span> · ${esc(info(r).op)}`,
      sub: (r) => { const x = info(r); return esc([x.w ? woLabelFull(x.w) : '#' + r.workOrderId, x.code, x.shift].join(' · ')); },
      aside: (r) => { const x = info(r); return `<span class="mono">${x.dt > 0 ? esc(fmtDuration(x.dt)) : '—'}</span>`; },
      fields: [{ label: () => t('wo.colReason'), html: reasonHtml, wide: true }],
      menu: canWrite ? (r) => [{ label: t('wo.edit'), onClick: () => openDowntimeEdit(r) }] : null,
      onOpen: canWrite ? (r) => openDowntimeEdit(r) : null,
    }));
    body.appendChild(box);
    body.querySelectorAll('[data-dt]').forEach(b => b.addEventListener('click', () => {
      const r = production.find(x => String(x.id) === b.dataset.dt);
      if (r) openDowntimeEdit(r);
    }));
  }

  // Yerinde düzenleme: nedeni (ve gerekirse saatleri/notu) tamamla, üretim kaydını güncelle.
  function openDowntimeEdit(r) {
    const reasonOpts = withCurrent(
      [{ value: '', label: t('wo.reasonNone') }, ...reasons.rows.filter(x => x.isActive).map(x => ({ value: String(x.id), label: x.name }))],
      r.downtimeReasonId != null ? String(r.downtimeReasonId) : null
    );
    openDrawer({
      title: () => t('wo.dtEditTitle'),
      submitLabel: () => t('action.update'),
      values: {
        downtimeStart: r.downtimeStart || '', downtimeEnd: r.downtimeEnd || '',
        downtimeReasonId: r.downtimeReasonId != null ? String(r.downtimeReasonId) : '',
        note: r.note || '', updatedAt: r.updatedAt,
      },
      fields: [
        { name: 'downtimeStart', label: () => t('ug.dtStart'), type: 'time' },
        { name: 'downtimeEnd', label: () => t('ug.dtEnd'), type: 'time' },
        { name: 'downtimeReasonId', label: () => t('ug.downtimeReason'), type: 'select', options: reasonOpts },
        { name: 'note', label: () => t('field.note'), type: 'text' },
      ],
      onSubmit: async (v) => {
        // Üretim Girişi ile aynı kural: saatler birlikte girilir, bitiş başlangıçtan sonradır.
        // (Ters aralık kaydediliyor, süre hesaplanamadığı için duruş raporlardan düşüyordu.)
        const dk = (x) => { const [h, m] = String(x).split(':').map(Number); return h * 60 + m; };
        const s = v.downtimeStart, e = v.downtimeEnd;
        if (Boolean(s) !== Boolean(e)) throw new ValidationError(t('ug.errDtHalfTitle'), { [s ? 'downtimeEnd' : 'downtimeStart']: t('ug.errDtHalfSol') });
        if (s && e && dk(e) <= dk(s)) throw new ValidationError(t('ug.errDtOrderTitle'), { downtimeEnd: t('ug.errDtOrderTitle') });
        const body = {
          workOrderId: r.workOrderId, date: r.date, shift: r.shift,
          actualQuantity: r.actualQuantity, scrapQuantity: r.scrapQuantity, operatorId: r.operatorId,
          downtimeStart: v.downtimeStart || null, downtimeEnd: v.downtimeEnd || null,
          downtimeReasonId: v.downtimeReasonId ? Number(v.downtimeReasonId) : null,
          note: (v.note || '').trim(), updatedAt: v.updatedAt,
        };
        const { data } = await resource('production').update(r.id, body);
        // Yerel veriyi tazele: production dizisi + prodByWo'daki kaydı değiştir (miktar değişmez).
        const i = production.findIndex(x => x.id === data.id);
        if (i >= 0) production[i] = data;
        const arr = prodByWo.get(data.workOrderId);
        if (arr) { const j = arr.findIndex(x => x.id === data.id); if (j >= 0) arr[j] = data; }
        return data;
      },
      onSaved: () => { toast(t('toast.saved'), 'success'); renderDowntimeBody(); },
    });
  }

  // ---------- SEKME 1: Siparişe göre ----------
  function closeOrderUI() { orderUI = null; }

  function renderOrderTab(host) {
    const nDevam = orders.filter(o => !['done', 'stopped'].includes(summaries.get(o.id).status)).length;
    const tools = el('div', 'wo-otools');
    tools.innerHTML = `
      <input type="search" class="input" id="wo-search" value="${esc(arama)}" placeholder="${esc(t('wo.searchOrders'))}" aria-label="${esc(t('wo.searchOrdersAria'))}">
      ${segHtml('wo-of', t('wo.oFilterAria'), O_FILTERS.map(([id, key]) =>
        [id, esc(t(key)) + (id === 'devam' ? ` <span class="seg-n">(${nDevam})</span>` : '')]), oFiltre)}
      ${dateHtml('wo-plandate', planTarihi)}`;
    const list = el('div', 'wo-olist');
    const detail = el('div', 'wo-det');
    const split = splitLayout({ list, detail, aside: tools });
    host.appendChild(split.root);
    orderUI = { list, detail, split };

    const search = tools.querySelector('#wo-search');
    search.addEventListener('input', () => { arama = search.value; renderOrderList(); });
    tools.querySelector('.seg').addEventListener('change', (e) => { oFiltre = e.target.value; renderOrderList(); });
    tools.querySelector('#wo-plandate').addEventListener('change', (e) => { planTarihi = e.target.value; render('#wo-plandate'); });
    tools.querySelector('[data-clear]')?.addEventListener('click', () => { planTarihi = ''; render('#wo-plandate'); });
    renderOrderList();
  }

  function filteredOrders() {
    const q = arama.trim().toLocaleLowerCase('tr');
    const rows = orders.filter(o => {
      const p = products.byId.get(o.productCodeId);
      if (q && ![o.orderNo, p?.code, p?.name].some(v => v && String(v).toLocaleLowerCase('tr').includes(q))) return false;
      if (planTarihi) {
        const wos = woByOrder.get(o.id) || [];
        if (!wos.some(w => planDatesByWo.get(w.id)?.has(planTarihi))) return false;
      }
      const st = summaries.get(o.id).status;
      if (oFiltre === 'devam' && (st === 'done' || st === 'stopped')) return false;
      if (oFiltre === 'biten' && st !== 'done') return false;
      return true;
    });
    const rank = (o) => { const s = summaries.get(o.id).status; return s === 'done' ? 2 : s === 'stopped' ? 1 : 0; };
    return rows.sort((a, b) => rank(a) - rank(b)
      || String(a.requestedDeliveryDate || '~').localeCompare(String(b.requestedDeliveryDate || '~')));
  }

  function renderOrderList() {
    if (!orderUI) return;
    const { list: host, split } = orderUI;
    const rows = filteredOrders();
    // seçili sipariş süzgeçle uyumlu değilse ilk satıra düş
    if (!secili || !rows.some(o => o.id === secili)) secili = rows[0]?.id ?? null;
    host.innerHTML = rows.length ? rows.map(orderItemHtml).join('') : `<div class="wo-oempty">${esc(t('wo.searchEmpty'))}</div>`;
    host.querySelectorAll('.wo-oitem').forEach(b => b.addEventListener('click', () => {
      const id = Number(b.dataset.id);
      split.close();
      if (id === secili) return;
      secili = id;
      host.querySelectorAll('.wo-oitem').forEach(x => {
        const on = Number(x.dataset.id) === secili;
        x.classList.toggle('on', on);
        x.setAttribute('aria-current', on ? 'true' : 'false');
      });
      setPicker(rows.length);
      renderRightPanel();
    }));
    setPicker(rows.length);
    renderRightPanel();
  }
  function setPicker(total) {
    const o = secili != null ? orderById.get(secili) : null;
    const p = o ? products.byId.get(o.productCodeId) : null;
    orderUI.split.setPicker(o ? [p?.code, o.orderNo].filter(Boolean).join(' · ') : '', total);
  }

  function orderItemHtml(o) {
    const z = summaries.get(o.id);
    const p = products.byId.get(o.productCodeId);
    const steps = stepsOf(o);
    const doneN = steps.filter(stepDone).length;
    const on = o.id === secili;
    const stepTxt = !steps.length ? t('wo.noWoShort')
      : (doneN || z.uretilen > 0) ? t('wo.stepsDone', { d: doneN, n: steps.length }) : t('wo.stNotStarted');
    const late = lateInfo(z);
    return `<button type="button" class="wo-oitem${on ? ' on' : ''}" data-id="${o.id}" aria-current="${on}">
      <span class="wo-oi-t"><b class="mono">${esc(p?.code || '—')}</b> <span>${esc(p?.name || '')}</span></span>
      <span class="wo-oi-m">${esc(o.orderNo + ' · ' + t('wo.orderMeta', { qty: fmtTr(o.targetQuantity), date: fmtDateTR(o.requestedDeliveryDate) || '—' }))}</span>
      ${progressBar(z.pct, { tone: z.tamamMi ? 'ok' : '',
        attrs: hk('orderQtyPct', { uretilen: z.uretilen, hedef: z.hedef, pct: z.pct, n: z.wos.length, orderNo: o.orderNo }, { odak: false }) })}
      <span class="wo-oi-f"><span>${esc(stepTxt)}</span>${late ? `<span class="${late.cls}">${esc(late.text)}</span>` : ''}</span>
    </button>`;
  }

  // Termin durumu (bugünkü özetten: son adımın tahmini bitişi vs teslim)
  function lateInfo(z) {
    if (z.status === 'done') return { cls: 'r-ok', text: t('wo.lateDone') };
    if (z.status === 'stopped') return { cls: 'text-muted', text: t('wo.stStopped') };
    if (!z.wos.length || !z.eta || !z.due) return null;
    const n = daysBetween(z.due, z.eta);
    return n > 0 ? { cls: 'r-da', text: t('wo.lateDays', { n }) } : { cls: '', text: t('wo.onTime') };
  }

  function renderRightPanel() {
    if (!orderUI) return;
    const host = orderUI.detail;
    host.innerHTML = '';
    const o = secili != null ? orderById.get(secili) : null;
    if (!o) { host.appendChild(emptyState({ title: t('wo.noOrderSel') })); return; }
    const p = products.byId.get(o.productCodeId);
    const z = summaries.get(o.id);
    const steps = stepsOf(o);

    const card = el('section', 'wo-card');
    card.setAttribute('aria-label', [p?.code, o.orderNo].filter(Boolean).join(' · '));
    const head = el('div', 'wo-card-h');
    head.innerHTML = `<div class="wo-card-tt">
        <h3><span class="mono">${esc(p?.code || '—')}</span>${p?.name ? ' — ' + esc(p.name) : ''}</h3>
        <span class="wo-card-m mono">${esc([o.orderNo, o.customer, t('wo.qtyN', { n: fmtTr(o.targetQuantity) }),
          o.requestedDeliveryDate ? t('wo.dueOn', { date: fmtDateTR(o.requestedDeliveryDate) }) : null].filter(Boolean).join(' · '))}</span>
      </div>`;
    const items = maintItems(o, steps);
    if (items.length) head.appendChild(rowMenu(items, { label: t('ui.more') }));
    card.appendChild(head);

    if (steps.length === 0) {
      card.appendChild(emptyState({
        title: t('wo.noWoTitle'), message: t('wo.noWoBody'),
        actionLabel: t('wo.goOrders'), onAction: () => { location.hash = '#orders'; },
      }));
      host.appendChild(card);
      return;
    }

    const band = el('div', 'wo-band');
    band.appendChild(stageBar(stageOf({ finished: z.tamamMi, started: z.uretilen > 0, hasWorkOrders: true })));
    band.appendChild(el('p', 'wo-sent', summarySentence(z, steps)));
    card.appendChild(band);

    // Veri bakımı uyarıları (araçlar ⋯ menüsünde de var)
    if (canWrite) {
      const missing = missingSteps(o), dups = duplicateGroups(o);
      if (missing.length) card.appendChild(alertRow({ tone: 'wa', html: esc(t('wo.missingAlert', { n: missing.length })),
        action: { label: t('wo.addMissingShort'), onClick: () => addMissingSteps(o) } }));
      if (dups.length) card.appendChild(alertRow({ tone: 'wa', html: esc(t('wo.dupAlert', { n: dups.length })),
        action: { label: t('wo.mergeConfirmBtn'), onClick: () => mergeDuplicates(o) } }));
    }

    card.appendChild(stepsSection(o, steps));
    host.appendChild(card);
    host.appendChild(howBox([
      esc(t('wo.howRoute')).replace('{link}', `<a href="#routes">${esc(t('menu.routes'))}</a>`),
      esc(t('wo.howStatus')),
      esc(t('wo.howBar')),
      esc(t('wo.howEta')),
    ]));
  }

  function maintItems(o, steps) {
    if (!canWrite || !steps.length) return [];
    const missing = missingSteps(o), dups = duplicateGroups(o);
    const items = [];
    if (missing.length) items.push({ label: t('wo.addMissing', { n: missing.length }), onClick: () => addMissingSteps(o) });
    if (dups.length) items.push({ label: t('wo.mergeDup', { n: dups.length }), onClick: () => mergeDuplicates(o) });
    items.push({ label: t('wo.deleteWos'), danger: true, onClick: () => deleteWorkOrders(o) });
    return items;
  }

  // "10 adımdan 8 tanesi bitti. Şu an 9. adım Poşetleme: 300 / 1.000 adet. Tahmini bitiş … — … 8 gün geç."
  function summarySentence(z, steps) {
    const doneN = steps.filter(stepDone).length;
    let h = `<b>${esc(t('wo.sentSteps', { d: doneN, n: steps.length }))}</b>`;
    const cur = steps.find(s => !stepDone(s));
    if (cur) {
      h += ` ${esc(t('wo.sentCurPre', { i: String(cur.sequence) }))} <b>${esc(ops.label(cur.group[0].operationId) || '—')}</b>: `
        + esc(t('wo.sentQty', { done: fmtTr(cur.done), target: fmtTr(cur.target) }));
    }
    if (!z.tamamMi) {
      if (z.eta) {
        h += ` ${esc(t('wo.sentEta'))} <b>${esc(fmtDateTR(fmtISOLocal(z.eta)))}</b>`;
        if (z.due) {
          const n = daysBetween(z.due, z.eta);
          const dueTxt = fmtDateTR(fmtISOLocal(z.due));
          h += n > 0
            ? ` — ${esc(t('wo.sentLate', { due: dueTxt }))} <b class="r-da">${esc(t('wo.lateDays', { n }))}</b>.`
            : ` — ${esc(t('wo.sentOnTime', { due: dueTxt }))}`;
        } else h += '.';
      } else h += ' ' + esc(t('wo.sentNoEta'));
    }
    return h;
  }

  // ---------- Bakım araçları ----------
  // Ürünün rota adımları (sequence → operasyon + aktif iş merkezi). orders.js routeSteps ile aynı.
  function routeStepsForProduct(pid) {
    const bySeq = new Map();
    for (const r of routes.filter(x => x.productCodeId === pid)) {
      if (!bySeq.has(r.sequence)) bySeq.set(r.sequence, []);
      bySeq.get(r.sequence).push(r);
    }
    return [...bySeq.entries()].sort((a, b) => a[0] - b[0]).map(([sequence, group]) => {
      const rep = group.find(g => g.isActive) || group[0];
      return { sequence, operationId: rep.operationId, workCenterId: rep.workCenterId };
    });
  }
  // Rotada olup iş emri açılmamış adımlar.
  function missingSteps(o) {
    const have = new Set((woByOrder.get(o.id) || []).map(w => w.sequence));
    return routeStepsForProduct(o.productCodeId).filter(s => !have.has(s.sequence));
  }
  // Aynı (sequence, work_center_id) için birden çok iş emri → mükerrer gruplar.
  function duplicateGroups(o) {
    const m = new Map();
    for (const w of (woByOrder.get(o.id) || [])) {
      const k = (w.sequence ?? '∅') + '|' + (w.workCenterId ?? '∅');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(w);
    }
    return [...m.values()].filter(g => g.length > 1);
  }

  // İstek sürerken ikinci tıklama yok sayılır: bölünmemiş adımda veritabanının tekil anahtarı
  // (split_label NULL) yakalamadığı için aynı iş emri iki kez açılıyordu.
  async function addMissingSteps(o) {
    if (eksikEkleniyor.has(o.id)) return;
    const missing = missingSteps(o);
    if (!missing.length) return;
    eksikEkleniyor.add(o.id);
    const items = missing.map(s => ({
      orderId: o.id, productCodeId: o.productCodeId, woNo: `${o.orderNo}-${s.sequence}`,
      operationId: s.operationId, workCenterId: s.workCenterId, sequence: s.sequence,
      targetQuantity: Number(o.targetQuantity) || 0, status: 'Aktif', splitLabel: null,
    }));
    try {
      await request('/work-orders/batch', { method: 'POST', body: { items } });
      toast(t('wo.addMissingDone', { n: items.length }), 'success');
      await reloadAll();
    } catch (err) { toast((err && err.message) || t('err.GENERIC'), 'danger'); }
    finally { eksikEkleniyor.delete(o.id); }
  }

  async function mergeDuplicates(o) {
    const groups = duplicateGroups(o);
    if (!groups.length) return;
    const ok = await confirmDialog({
      title: t('wo.mergeConfirmTitle'),
      body: t('wo.mergeConfirmBody', { n: groups.length }),
      confirmLabel: t('wo.mergeConfirmBtn'),
    });
    if (!ok) return;
    let partial = false;
    try {
      for (const group of groups) {
        // En düşük id'li kayıt korunur; diğerlerinin ÜRETİM KAYITLARI korunana taşınır,
        // sonra o iş emri silinir (silme cascade → kayıt taşınmadan silinirse kaybolur,
        // bu yüzden ÖNCE taşı). Yalnız tüm kayıtları taşınabilen iş emri silinir.
        const sorted = group.slice().sort((a, b) => a.id - b.id);
        const kept = sorted[0];
        let addTarget = 0;
        for (const other of sorted.slice(1)) {
          const recs = prodByWo.get(other.id) || [];
          let allMoved = true;
          for (const r of recs) {
            try { await resource('production').update(r.id, { workOrderId: kept.id, updatedAt: r.updatedAt }); }
            catch { allMoved = false; partial = true; break; }
          }
          if (allMoved) {
            addTarget += Number(other.targetQuantity) || 0;
            await resource('work-orders').remove(other.id);
          }
        }
        if (addTarget > 0) {
          // Yalnız hedef gönderilir (kısmi güncelleme): iş emri no gönderilince sunucunun
          // no + ürün kontrolü A/B kardeşini ya da taşınamayıp kalan kopyayı "zaten var" sayıp
          // reddediyordu; kopyalar silinmiş olduğundan eklenecek hedef kayboluyordu.
          await resource('work-orders').update(kept.id, {
            targetQuantity: (Number(kept.targetQuantity) || 0) + addTarget, updatedAt: kept.updatedAt,
          });
        }
      }
      toast(partial ? t('wo.mergePartial') : t('wo.mergeDone'), partial ? 'danger' : 'success');
      await reloadAll();
    } catch (err) { toast((err && err.message) || t('err.GENERIC'), 'danger'); await reloadAll(); }
  }

  async function deleteWorkOrders(o) {
    const wos = woByOrder.get(o.id) || [];
    if (!wos.length) return;
    // Veri kaybı uyarısı: silinecek bağlı üretim kaydı sayısı (cascade ile gider).
    const prodCount = wos.reduce((s, w) => s + (prodByWo.get(w.id)?.length || 0), 0);
    const ok = await confirmDialog({
      title: t('wo.deleteAllTitle'),
      body: t('wo.deleteAllBody', { n: wos.length, p: prodCount }),
      confirmLabel: t('action.delete'), danger: true,
    });
    if (!ok) return;
    try {
      for (const w of wos) await resource('work-orders').remove(w.id);
      toast(t('wo.deleteAllDone', { n: wos.length }), 'success');
      await reloadAll();
    } catch (err) { toast((err && err.message) || t('err.GENERIC'), 'danger'); await reloadAll(); }
  }

  // ---------- Siparişe göre: adım tablosu ----------
  // Adımın görünüm bilgisi. Yüzde / ETA / gecikme ESKİ adım satırıyla aynı hesap.
  function stepInfo(o, s) {
    const pct = s.target > 0 ? Math.min(100, Math.round(s.done / s.target * 100)) : 0;   // hesapKatalog: stepPct
    const tamam = stepDone(s);
    const devam = !tamam && s.done > 0;
    const due = o.requestedDeliveryDate ? parseISO(o.requestedDeliveryDate) : null;
    // adım ETA'sı: adımdaki iş emirlerinin en geç tahmini bitişi
    let eta = null, allComplete = true;
    for (const w of s.group) {
      const e = estimateCompletion(w, production, { today });
      if (!e.complete) allComplete = false;
      if (e.etaDate && (!eta || e.etaDate > eta)) eta = e.etaDate;
    }
    const gecikmeGun = (!tamam && eta && due && eta > due) ? daysBetween(due, eta) : 0;
    const rep = s.group[0];
    const machines = [...new Set(s.group.map(w => centers.label(w.workCenterId)).filter(Boolean))].join(' / ');
    const plannedToday = s.group.some(w => planDatesByWo.get(w.id)?.has(todayIso));
    const hkVars = { done: s.done, target: s.target, pct, n: s.group.length, labels: s.group.map(woLabelFull).join(', '), seq: s.sequence };
    return {
      pct, tamam, devam, due, eta, allComplete, gecikmeGun, machines, plannedToday, hkVars,
      opName: ops.label(rep.operationId) || '—',
      sub: [machines || '—', plannedToday ? t('wo.todayPlanned') : ''].filter(Boolean).join(' · '),
    };
  }
  function stepBadge(x) {
    const b = x.tamam ? ['success', 'wo.stepDone'] : x.devam ? ['accent', 'wo.stepActive'] : ['neutral', 'wo.stepQueued'];
    return `<span class="status-badge ${b[0]}">${esc(t(b[1]))}</span>`
      + (x.gecikmeGun > 0 ? `<span class="cell-sub r-da">${esc(t('wo.delayDays', { n: x.gecikmeGun }))}</span>` : '');
  }
  function stepBar(x) { return progressBar(x.pct, { tone: x.tamam ? 'ok' : '', attrs: hk('stepPct', x.hkVars) }); }
  function stepQty(s) { return `${esc(fmtTr(s.done))} / ${esc(fmtTr(s.target))}`; }

  // Masaüstü tablo + telefon kartları; aç/kapa yalnız bu bölümü yeniden çizer.
  function stepsSection(o, steps) {
    const box = el('div', 'has-cards wo-steps-box');
    const draw = (focus) => {
      box.innerHTML = '';
      const cur = steps.find(s => !stepDone(s)) || null;
      const infos = new Map(steps.map(s => [s.sequence, stepInfo(o, s)]));
      const isOpen = (s) => !!acikAdim.get(o.id + '|' + s.sequence);

      const wrap = el('div', 'table-wrap wo-steps-wrap');
      wrap.innerHTML = `<table class="table wo-steps">
        <thead><tr>
          <th scope="col">${esc(t('wo.colStep'))}</th><th scope="col">${esc(t('wo.colOpMachine'))}</th>
          <th scope="col">${esc(t('wo.colProgress'))}</th><th scope="col" class="num">${esc(t('wo.colQty'))}</th>
          <th scope="col">${esc(t('wo.colStatus'))}</th>
        </tr></thead>
        <tbody>${steps.map(s => {
          const x = infos.get(s.sequence);
          const open = isOpen(s);
          return `<tr class="wo-srow${cur && cur.sequence === s.sequence ? ' is-active' : ''}" data-seq="${s.sequence}">
              <td class="mono wo-sn">${esc(String(s.sequence))}</td>
              <td><button type="button" class="wo-sbtn" aria-expanded="${open}">${esc(x.opName)}</button><span class="cell-sub">${esc(x.sub)}</span></td>
              <td>${stepBar(x)}</td>
              <td class="num mono">${stepQty(s)}</td>
              <td>${stepBadge(x)}</td>
            </tr>${open ? `<tr class="wo-sx" data-seq="${s.sequence}"><td colspan="5"></td></tr>` : ''}`;
        }).join('')}</tbody></table>`;
      wrap.querySelectorAll('tr.wo-sx').forEach(tr => {
        const s = steps.find(z => String(z.sequence) === tr.dataset.seq);
        tr.firstElementChild.appendChild(buildDetail(o, s, infos.get(s.sequence)));
      });
      wrap.querySelector('tbody').addEventListener('click', (e) => {
        const tr = e.target.closest('tr.wo-srow');
        if (!tr || e.target.closest('[data-hk]')) return;
        toggle(tr.dataset.seq, 't');
      });
      box.appendChild(wrap);

      const cards = mobileCards(steps, {
        rowId: (s) => s.sequence,
        activeId: cur ? String(cur.sequence) : '',
        title: (s) => `<span class="mono wo-cn">${esc(String(s.sequence))}</span><button type="button" class="wo-sbtn" aria-expanded="${isOpen(s)}">${esc(infos.get(s.sequence).opName)}</button>`,
        sub: (s) => esc(infos.get(s.sequence).sub),
        fields: [
          { label: () => t('wo.colProgress'), html: (s) => stepBar(infos.get(s.sequence)), wide: true },
          { label: () => t('wo.colQty'), html: (s) => `<span class="mono">${stepQty(s)}</span>` },
          { label: () => t('wo.colStatus'), html: (s) => stepBadge(infos.get(s.sequence)) },
        ],
        onOpen: (s) => toggle(String(s.sequence), 'c'),
      });
      cards.querySelectorAll('.wo-sbtn').forEach(b => b.addEventListener('click', () => toggle(b.closest('.mcard').dataset.id, 'c')));
      for (const s of steps) {
        if (!isOpen(s)) continue;
        const card = cards.querySelector(`.mcard[data-id="${s.sequence}"]`);
        const x = el('div', 'mcard-x');
        x.appendChild(buildDetail(o, s, infos.get(s.sequence)));
        card?.appendChild(x);
      }
      box.appendChild(cards);

      if (focus) box.querySelector(`${focus.where === 'c' ? `.mcard[data-id="${focus.seq}"]` : `tr.wo-srow[data-seq="${focus.seq}"]`} .wo-sbtn`)?.focus({ preventScroll: true });
    };
    const toggle = (seq, where) => {
      const key = o.id + '|' + seq;
      acikAdim.set(key, !acikAdim.get(key));
      draw({ seq, where });
    };
    draw(null);
    return box;
  }

  // Adım ayrıntısı: iş emri no + makine + plan günleri (bölünmüş adımda A/B ilerlemesi),
  // tahmini bitiş, üretim kayıtları, üretim girişi ekle / kayıt sil.
  function buildDetail(o, s, x) {
    const wrap = el('div', 'wo-sd');
    const woLines = s.group.map(w => {
      const tgt = Number(w.targetQuantity) || 0;
      const done = produced(w);
      const days = [...(planDatesByWo.get(w.id) || [])].sort();
      const daysTxt = days.length
        ? t('wo.planDays', { d: days.slice(0, PLAN_DAYS_SHOWN).map(dayShort).join(', ') + (days.length > PLAN_DAYS_SHOWN ? ` +${days.length - PLAN_DAYS_SHOWN}` : '') })
        : t('wo.noPlanDays');
      let bar = '';
      if (s.split) {
        const bp = tgt > 0 ? Math.min(100, Math.round(done / tgt * 100)) : 0;   // hesapKatalog: woProgress
        bar = `<span class="wo-sd-p">${progressBar(bp, { tone: bp >= 100 ? 'ok' : '',
          attrs: hk('woProgress', { done, target: tgt, pct: bp, left: Math.max(0, tgt - done), label: woLabelFull(w) }) })}
          <span class="mono">${esc(fmtTr(done))} / ${esc(fmtTr(tgt))}</span></span>`;
      }
      return `<div class="wo-sd-wo">${w.splitLabel ? `<span class="wo-split">${esc(w.splitLabel)}</span>` : ''}
        <span class="wo-sd-wt"><b class="mono">${esc(woLabelFull(w))}</b><span class="cell-sub">${esc([centers.label(w.workCenterId) || '—', daysTxt].join(' · '))}</span></span>${bar}</div>`;
    }).join('');

    // ETA rozeti
    let etaCls, etaText;
    if (x.allComplete) { etaCls = 'success'; etaText = t('wo.etaDone'); }
    else if (x.eta) {
      const meets = !x.due || x.eta <= x.due;
      etaCls = meets ? 'success' : 'danger';
      etaText = t('wo.etaEstimate', { date: fmtDateTR(fmtISOLocal(x.eta)) }) + ' · ' + (meets ? t('wo.etaMeets') : t('wo.etaMisses'));
    } else { etaCls = 'neutral'; etaText = t('wo.etaNone'); }

    // adımın tüm iş emirlerinin üretim kayıtları, tarihe göre
    const recs = [];
    for (const w of s.group) for (const r of (prodByWo.get(w.id) || [])) recs.push(r);
    recs.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    wrap.innerHTML = `<div class="wo-sd-wos">${woLines}</div>
      <div class="wo-sd-h"><span class="wo-lbl">${esc(t('wo.recordsTitle'))}</span>
        <span class="status-badge ${etaCls}">${esc(etaText)}</span>
        ${canWrite ? `<button type="button" class="btn btn-sm btn-primary wo-add-prod">${icon('plus', 14)}<span>${esc(t('wo.addProduction'))}</span></button>` : ''}
      </div>` +
      (recs.length === 0
        ? `<p class="wo-note">${esc(t('wo.noRecords'))}</p>`
        : `<div class="has-cards wo-recs"><div class="table-wrap wo-rec-wrap"><table class="table wo-rec">
            <thead><tr>
              <th scope="col">${esc(t('wo.colDate'))}</th><th scope="col">${esc(t('wo.colOperator'))}</th>
              <th scope="col" class="num">${esc(t('wo.colProduced'))}</th><th scope="col">${esc(t('wo.colDowntime'))}</th>
              <th scope="col">${esc(t('wo.colNote'))}</th>${canWrite ? '<th scope="col" class="actions"></th>' : ''}
            </tr></thead>
            <tbody>${recs.map(recRowHtml).join('')}</tbody></table></div></div>`);
    // telefonda kayıtlar tablo yerine küçük kartlar
    const recsBox = wrap.querySelector('.wo-recs');
    if (recsBox) recsBox.appendChild(mobileCards(recs, {
      title: (r) => `<span class="mono">${esc(fmtDateTR(r.date) || '—')}</span>`,
      sub: (r) => esc([r.shift ? t('shift.' + r.shift) : '—', operators.label(r.operatorId)].join(' · ')),
      aside: (r) => `<span class="mono">${esc(fmtTr(r.actualQuantity))}</span>`
        + (r.scrapQuantity ? `<span class="cell-sub">${esc(t('wo.scrapN', { n: fmtTr(r.scrapQuantity) }))}</span>` : ''),
      fields: [
        { label: () => t('wo.colDowntime'), html: (r) => { const dt = downtimeMinutes(r.downtimeStart, r.downtimeEnd, wh); return dt > 0 ? `<span class="mono r-wa">${esc(fmtDuration(dt))}</span>` : ''; } },
        { label: () => t('wo.colNote'), html: (r) => (r.note ? esc(r.note) : ''), wide: true },
      ],
      menu: canWrite ? (r) => [{ label: t('action.delete'), danger: true, onClick: () => deleteProduction(r) }] : null,
    }));

    wrap.querySelector('.wo-add-prod')?.addEventListener('click', () => openProductionEntry(s));
    if (canWrite) wrap.querySelectorAll('[data-del-prod]').forEach(b => b.addEventListener('click', () => {
      const r = recs.find(z => z.id === Number(b.dataset.delProd)); if (r) deleteProduction(r);
    }));
    return wrap;
  }

  function recRowHtml(r) {
    const dt = downtimeMinutes(r.downtimeStart, r.downtimeEnd, wh);
    const note = r.note || '';
    return `<tr>
      <td><span class="mono">${esc(fmtDateTR(r.date) || '—')}</span><span class="cell-sub">${esc(r.shift ? t('shift.' + r.shift) : '—')}</span></td>
      <td>${esc(operators.label(r.operatorId))}</td>
      <td class="num mono">${esc(fmtTr(r.actualQuantity))}${r.scrapQuantity ? `<span class="cell-sub">${esc(t('wo.scrapN', { n: fmtTr(r.scrapQuantity) }))}</span>` : ''}</td>
      <td class="mono${dt > 0 ? ' r-wa' : ' text-muted'}">${dt > 0 ? esc(fmtDuration(dt)) : '—'}</td>
      <td class="wo-rec-note" title="${esc(note)}">${esc(note || '—')}</td>
      ${canWrite ? `<td class="actions"><button type="button" class="btn btn-sm btn-ghost wo-del" data-del-prod="${r.id}">${esc(t('action.delete'))}</button></td>` : ''}
    </tr>`;
  }

  // Sipariş görünümünden elle üretim girişi (17 Aralık) — Üretim Girişi sayfasına gitmeden,
  // yan pencerede. Kurallar Üretim Girişi ile aynı: (iş emri, tarih, vardiya, operatör) tekil —
  // aynı operatörün o vardiyada kaydı varsa onayla üzerine yazılır; duruş saatleri ikisi birden
  // + bitiş > başlangıç + neden; adet 0 ve duruş yoksa onay. Vardiya hedefi o günün makine
  // planından (varsa) hesaplanır.
  function openProductionEntry(s) {
    const woOpts = s.group.map(w => ({
      value: String(w.id),
      label: 'İE-' + w.woNo + (w.splitLabel ? '/' + w.splitLabel : '') + ' · ' + (centers.label(w.workCenterId) || '—'),
    }));
    const tekWo = s.group.length === 1;
    const rep = s.group[0];
    const bugun = new Date(); const iso = `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, '0')}-${String(bugun.getDate()).padStart(2, '0')}`;
    const vardiyaOpts = ['Sabah', 'Öğleden Sonra'].map(v => ({ value: v, label: t('shift.' + v) }));
    const opOpts = [{ value: '', label: t('ug.selectPlaceholder') }, ...operators.rows.map(o => ({ value: String(o.id), label: [o.code, o.name].filter(Boolean).join(' · ') || ('#' + o.id) }))];
    const nedenOpts = [{ value: '', label: t('ug.selectPlaceholder') }, ...reasons.rows.filter(x => x.isActive).map(x => ({ value: String(x.id), label: x.name }))];

    openDrawer({
      title: () => t('wo.prodEntryTitle', { op: ops.label(rep.operationId) || '—' }),
      submitLabel: () => t('ug.save'),
      values: {
        workOrderId: String(rep.id), date: iso, shift: 'Sabah', actualQuantity: '', scrapQuantity: '',
        operatorId: '', downtimeStart: '', downtimeEnd: '', downtimeReasonId: '', note: '',
      },
      fields: [
        tekWo
          ? { name: 'workOrderId', label: () => t('wo.prodEntryWo'), type: 'select', options: woOpts,
              help: () => t('wo.prodEntryWoHelp', { n: fmtTr(Number(rep.targetQuantity) || 0), done: fmtTr(produced(rep)) }) }
          : { name: 'workOrderId', label: () => t('wo.prodEntryWoSplit'), type: 'select', options: woOpts, required: true },
        { name: 'date', label: () => t('field.date'), type: 'date', required: true },
        { name: 'shift', label: () => t('field.shift'), type: 'select', options: vardiyaOpts, required: true },
        { name: 'actualQuantity', label: () => t('ug.produced'), type: 'number', step: 'any', required: true },
        { name: 'scrapQuantity', label: () => t('ug.scrap'), type: 'number', step: 'any' },
        { name: 'operatorId', label: () => t('ug.operator'), type: 'select', options: opOpts },
        { name: 'dtSection', label: () => t('wo.prodEntryDowntime'), type: 'section' },
        { name: 'downtimeStart', label: () => t('ug.dtStart'), type: 'time' },
        { name: 'downtimeEnd', label: () => t('ug.dtEnd'), type: 'time' },
        { name: 'downtimeReasonId', label: () => t('ug.downtimeReason'), type: 'select', options: nedenOpts },
        { name: 'note', label: () => t('ug.note'), type: 'text' },
      ],
      onSubmit: async (v) => {
        const woId = Number(v.workOrderId);
        const adet = String(v.actualQuantity ?? '').trim() === '' ? NaN : Number(v.actualQuantity);
        const fire = String(v.scrapQuantity ?? '').trim() === '' ? 0 : Number(v.scrapQuantity);
        const hata = {};
        if (!isFinite(adet)) hata.actualQuantity = t('ug.errNoQtyTitle');
        else if (adet < 0) hata.actualQuantity = t('ug.errNegative');
        if (!isFinite(fire) || fire < 0) hata.scrapQuantity = t('ug.errNegative');
        const dS = v.downtimeStart || '', dE = v.downtimeEnd || '', dR = v.downtimeReasonId || '';
        const dk = (x) => { const [h, m] = x.split(':').map(Number); return h * 60 + m; };
        if ((dS || dE) && !(dS && dE)) hata[dS ? 'downtimeEnd' : 'downtimeStart'] = t('ug.errDtHalfTitle');
        else if (dS && dE && dk(dE) <= dk(dS)) hata.downtimeEnd = t('ug.errDtOrderTitle');
        else if (dS && dE && !dR) hata.downtimeReasonId = t('ug.errDtReasonTitle');
        if (Object.keys(hata).length) throw new ValidationError('', hata);

        if (adet <= 0 && !dS) {
          const ok = await confirmDialog({ title: t('ug.zeroConfirmTitle'), body: t('ug.zeroConfirmBody'), confirmLabel: t('action.confirm') });
          if (!ok) throw new ValidationError('', { actualQuantity: t('ug.errNoQtyTitle') });
        }

        // Vardiya hedefi: bu iş emrinin o günkü makine planı (varsa)
        const plan = plans.find(p => p.workOrderId === woId && p.date === v.date);
        const body = {
          workOrderId: woId, date: v.date, shift: v.shift,
          targetQuantity: plan ? shiftTarget(wh, v.shift, plan.targetQuantity) : null,
          actualQuantity: adet, scrapQuantity: fire,
          operatorId: v.operatorId ? Number(v.operatorId) : null,
          downtimeStart: dS || null, downtimeEnd: dE || null, downtimeReasonId: dR ? Number(dR) : null,
          note: (v.note || '').trim(),
        };

        const api = resource('production');
        const mevcut = body.operatorId != null
          ? production.find(p => p.workOrderId === woId && p.date === v.date && p.shift === v.shift && p.operatorId === body.operatorId)
          : null;
        if (mevcut) {
          const ok = await confirmDialog({
            title: t('ug.dupTitle'),
            body: t('ug.dupBody', { date: fmtDateTR(v.date), shift: t('shift.' + v.shift), n: fmtTr(mevcut.actualQuantity) }),
            confirmLabel: t('action.overwrite'),
          });
          if (!ok) throw new ValidationError('', { operatorId: t('wo.prodEntryDupKept') });
          return (await api.update(mevcut.id, { ...body, updatedAt: mevcut.updatedAt })).data;
        }
        return (await api.create(body)).data;
      },
      onSaved: async (saved) => {
        toast(t('ug.savedToast', { n: fmtTr(saved.actualQuantity) }), 'success');
        await reloadAll();
      },
    });
  }

  // Tek üretim kaydını sil (17 Aralık) — Üretim Girişi'ndeki Sil ile aynı uç; adım ilerlemesi,
  // raporlar ve stok yeniden hesaplanır.
  async function deleteProduction(r) {
    const w = workOrders.find(x => x.id === r.workOrderId);
    const ok = await confirmDialog({
      title: t('ug.delTitle'),
      body: t('ug.delBody', {
        wo: w ? w.woNo + (w.splitLabel ? '/' + w.splitLabel : '') : '#' + r.workOrderId,
        date: fmtDateTR(r.date), shift: r.shift ? t('shift.' + r.shift) : '—',
        op: r.operatorId != null ? (operators.byId.get(r.operatorId)?.name || operators.label(r.operatorId)) : t('ug.noOperator'), n: fmtTr(r.actualQuantity),
      }),
      confirmLabel: t('action.delete'), danger: true,
    });
    if (!ok) return;
    try {
      await resource('production').remove(r.id);
      toast(t('ug.deletedToast'), 'success');
    } catch (err) { toast((err && err.message) || t('err.GENERIC'), 'danger'); }
    await reloadAll();
  }

  // ---------- Tüm iş emirleri ----------
  function renderListTab(host) {
    const tools = el('div', 'wo-tools');
    tools.innerHTML = `
      <input type="search" class="input" id="wo-lsearch" value="${esc(listeArama)}" placeholder="${esc(t('wo.searchList'))}" aria-label="${esc(t('wo.searchListAria'))}">
      ${segHtml('wo-lf', t('wo.listFilterAria'), LIST_FILTERS.map(([id, key]) => [id, esc(t(key))]), listeFiltre)}
      ${dateHtml('wo-ldate', listeTarihi)}
      <span class="wo-count mono" id="wo-lcount"></span>`;
    host.appendChild(tools);
    const groups = el('div', 'wo-groups');
    groups.id = 'wo-list-groups';
    host.appendChild(groups);

    const s = tools.querySelector('#wo-lsearch');
    s.addEventListener('input', () => { listeArama = s.value; renderListGroups(); });
    tools.querySelector('.seg').addEventListener('change', (e) => { listeFiltre = e.target.value; renderListGroups(); });
    tools.querySelector('#wo-ldate').addEventListener('change', (e) => { listeTarihi = e.target.value; render('#wo-ldate'); });
    tools.querySelector('[data-clear]')?.addEventListener('click', () => { listeTarihi = ''; render('#wo-ldate'); });
    renderListGroups();
  }

  function isPlanned(w) { const set = planDatesByWo.get(w.id); return !!(set && set.size); }

  function renderListGroups() {
    const q = listeArama.trim().toLocaleLowerCase('tr');
    const rows = workOrders.filter(w => {
      const o = orderById.get(w.orderId);
      const p = products.byId.get(w.productCodeId);
      if (q) {
        const hay = [woLabelFull(w), o?.orderNo, p?.code, p?.name, ops.label(w.operationId), centers.label(w.workCenterId)]
          .filter(Boolean).join(' ').toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      if (listeTarihi && !planDatesByWo.get(w.id)?.has(listeTarihi)) return false;
      const hedef = Number(w.targetQuantity) || 0;
      const bitti = hedef > 0 && produced(w) >= hedef;
      if (listeFiltre === 'aktif') return !bitti;
      if (listeFiltre === 'tamam') return bitti;
      return true;
    });

    const count = container.querySelector('#wo-lcount');
    if (count) count.textContent = t('wo.listCount', { shown: rows.length, total: workOrders.length })
      + (listeTarihi ? ' ' + t('wo.listCountDateSuffix', { date: fmtDateTR(listeTarihi) }) : '');

    const host = container.querySelector('#wo-list-groups');
    host.innerHTML = '';
    host.appendChild(groupEl('wo.grpPlanned', 'wo.grpPlannedDesc', rows.filter(isPlanned), false));
    host.appendChild(groupEl('wo.grpUnplanned', 'wo.grpUnplannedDesc', rows.filter(w => !isPlanned(w)), true));
  }

  function listInfo(w) {
    const o = orderById.get(w.orderId);
    const p = products.byId.get(w.productCodeId);
    const hedef = Number(w.targetQuantity) || 0;
    const done = produced(w);
    const kalan = Math.max(0, hedef - done);
    const pct = hedef > 0 ? Math.min(100, Math.round(done / hedef * 100)) : 0;   // hesapKatalog: woProgress
    const due = o?.requestedDeliveryDate ? parseISO(o.requestedDeliveryDate) : null;
    const e = estimateCompletion(w, production, { today });
    const eta = e.complete || !e.etaDate ? '' : fmtDateTR(fmtISOLocal(e.etaDate));
    const etaLate = !e.complete && due && e.etaDate && e.etaDate > due;
    return {
      o, p, hedef, done, kalan, pct, eta, etaLate, durum: listDurum(w, done, hedef),
      op: w.operationId ? ops.label(w.operationId) : '—',
      machine: w.workCenterId ? centers.label(w.workCenterId) : '—',
      bar: progressBar(pct, { tone: pct >= 100 ? 'ok' : '',
        attrs: hk('woProgress', { done, target: hedef, pct, left: kalan, label: woLabelFull(w) }) }),
    };
  }
  function qtyLine(x) { return esc(t('wo.qtyLeft', { done: fmtTr(x.done), target: fmtTr(x.hedef), left: fmtTr(x.kalan) })); }
  function durumHtml(x) { return `<span class="status-badge ${x.durum.tone}">${esc(x.durum.label)}</span>`; }
  function etaHtml(x) { return x.eta ? `<span class="cell-sub${x.etaLate ? ' r-da' : ''}">${esc(t('wo.etaEstimate', { date: x.eta }))}</span>` : ''; }
  function goPlan() { location.hash = '#machine-plans'; }

  function groupEl(titleKey, descKey, rows, plansiz) {
    const sec = el('section', 'wo-grp');
    const tone = plansiz && rows.length ? 'warn' : rows.length ? 'accent' : 'neutral';
    sec.innerHTML = `<div class="wo-grp-h"><h3>${esc(t(titleKey))}</h3>
      <span class="status-badge ${tone}">${esc(t('wo.recordCount', { n: rows.length }))}</span>
      <span class="text-muted">${esc(t(descKey))}</span></div>`;
    if (!rows.length) { sec.appendChild(el('p', 'wo-note', esc(t('common.noRecords')))); return sec; }
    const infos = new Map(rows.map(w => [w.id, listInfo(w)]));
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table wo-lt">
      <thead><tr>
        <th scope="col">${esc(t('wo.colWo'))}</th><th scope="col">${esc(t('wo.colProduct'))}</th>
        <th scope="col">${esc(t('wo.colMachine'))}</th><th scope="col">${esc(t('wo.colProgress'))}</th>
        <th scope="col">${esc(t('wo.colStatus'))}</th>${plansiz && canWrite ? '<th scope="col" class="actions"></th>' : ''}
      </tr></thead>
      <tbody>${rows.map(w => {
        const x = infos.get(w.id);
        return `<tr>
          <td><span class="mono">${esc(woLabelFull(w))}</span><span class="cell-sub mono">${esc(x.o?.orderNo || '—')}</span></td>
          <td><span class="mono">${esc(x.p?.code || '—')}</span><span class="cell-sub">${esc(x.op)}</span></td>
          <td>${esc(x.machine)}</td>
          <td class="wo-lt-p">${x.bar}<span class="cell-sub mono">${qtyLine(x)}</span></td>
          <td>${durumHtml(x)}${etaHtml(x)}</td>
          ${plansiz && canWrite ? `<td class="actions"><button type="button" class="btn btn-sm wo-planadd">${esc(t('wo.planAdd'))}</button></td>` : ''}
        </tr>`;
      }).join('')}</tbody></table>`;
    wrap.querySelectorAll('.wo-planadd').forEach(b => b.addEventListener('click', goPlan));
    box.appendChild(wrap);
    box.appendChild(mobileCards(rows, {
      title: (w) => `<span class="mono">${esc(woLabelFull(w))}</span>`,
      sub: (w) => { const x = infos.get(w.id); return esc([x.o?.orderNo, x.p?.code, x.op].filter(Boolean).join(' · ')); },
      aside: (w) => durumHtml(infos.get(w.id)),
      fields: [
        { label: () => t('wo.colProgress'), html: (w) => { const x = infos.get(w.id); return `${x.bar}<span class="cell-sub mono">${qtyLine(x)}</span>`; }, wide: true },
        { label: () => t('wo.colMachine'), html: (w) => esc(infos.get(w.id).machine) },
        { label: () => t('wo.colEta'), html: (w) => { const x = infos.get(w.id); return x.eta ? `<span class="mono${x.etaLate ? ' r-da' : ''}">${esc(x.eta)}</span>` : '—'; } },
      ],
      menu: plansiz && canWrite ? () => [{ label: t('wo.planAdd'), onClick: goPlan }] : null,
    }));
    sec.appendChild(box);
    return sec;
  }

  function listDurum(w, done, hedef) {
    if (w.status === 'İptal') return { label: t('status.İptal'), tone: 'neutral' };
    if (hedef > 0 && done >= hedef) return { label: t('wo.stDone'), tone: 'success' };
    if (done > 0) return { label: t('wo.stActive'), tone: 'accent' };
    return { label: t('wo.stNotStarted'), tone: 'neutral' };
  }
}

// Bitmiş adım: hedefi > 0 ve üretilen ≥ hedef (adım çubuğu / "x / y adım bitti" aynı kural)
function stepDone(s) { return s.target > 0 && s.done >= s.target; }
function woLabelFull(w) { return 'İE-' + w.woNo + (w.splitLabel ? '/' + w.splitLabel : ''); }
function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
function readTab() { try { const v = localStorage.getItem(TAB_LS); return TABS.some(([id]) => id === v) ? v : 'siparis'; } catch { return 'siparis'; } }
function writeTab(v) { try { localStorage.setItem(TAB_LS, v); } catch {} }
// Date → "YYYY-MM-DD" (yerel), fmtDateTR ile göstermek için.
function fmtISOLocal(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
// "2026-12-21" → "21.12"
function dayShort(iso) { return String(iso).slice(8, 10) + '.' + String(iso).slice(5, 7); }
