// Üretim Planı (Haftalık Makine Planlama). Yeni tasarım: UretimPlani.dc.html (Claude Design).
// Spec: docs/Uretim-Plani.md. Gözlem + planlama aracı; iş emri açmaz.
//
// Izgara: satır = makine (routes.work_center distinct), kolon = 7 gün. Her hücre TEK plan
// (migration 033: (tarih, iş merkezi) tekil). Hücre = plan kartı (ürün kodu, adet, iş emri no)
// ya da "+" düğmesi; tıklayınca hücrenin altında küçük panel açılır: iş emri / plansız ürün +
// adet. Kaydetme upsert: varsa güncelle / yoksa oluştur; "Plandan çıkar" siler. Hesap aynı:
// iş emri seçilince adet = makinenin o iş için günlük kapasitesi (resolveCapacity); plansız
// üründe önceki hedef korunur. Çakışma: 409 STALE → uyarı + yeniden yükle.
// Telefonda (≤600 px) ızgara yerine gün seçici + o günün makine listesi (ikisi de çizilir, CSS seçer).
//
// i18n: bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir (hafta/gruplama closure'da
// korunur). Makine/ürün/operasyon adları sunucudan geldiği gibi basılır (çevrilmez).

import { resource, request } from '../core/api.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, getLang, bindLang } from '../core/i18n.js';
import { netWorkMinutes, resolveCapacity } from '../core/capacity.js';
import { pageHead, flowStrip, howBox } from '../core/ui.js';
import { icon } from '../core/icons.js';

const api = resource('machine-plans');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const DAYS = () => getLang() === 'en'
  ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  : ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

// Operasyon sırası sabit öncelik; kalanlar alfabetik (ada göre, tr). Sabit liste İngilizce
// adlar içerir — veride Türkçe operasyonlar eşleşmez, alfabetiğe düşer (bilinçli, liste genişletilmez).
const OP_ORDER = ['Cutting', 'Countersink', 'Marking', 'Pressing', 'Packaging'];
const COLLAPSED_LS = 'ozmel.mp.collapsedOps';   // kullanıcı başına kapalı operasyon grupları
const TOTALS_LS = 'ozmel.mp.totalsOpen';        // "Haftalık toplamlar" açık mı (kullanıcı başına)

export async function viewMachinePlans(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, centers, ops, workOrders, routes, caps, wh, plans;
  const producedByWo = new Map();
  try {
    let production;
    [products, centers, ops, workOrders, routes, caps, plans, production, wh] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('work-centers', mapNamed),
      loadLookup('operations', mapNamed),
      resource('work-orders').listAll().then(r => r.data),
      resource('routes').listAll().then(r => r.data),
      resource('capacities').listAll().then(r => r.data),
      api.listAll().then(r => r.data),
      resource('production').listAll().then(r => r.data),
      request('/working-hours').then(r => r.data),
    ]);
    for (const p of production) producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (p.actualQuantity || 0));
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewMachinePlans(container) }));
    return;
  }

  const netMin = netWorkMinutes(wh);

  // --- türetmeler (routes'tan) ---
  const machineIds = [...new Set(routes.map(r => r.workCenterId))].filter(v => v != null);
  const productsByWc = new Map();   // wcId -> sıralı ürün kodu id'leri
  const opCountByWc = new Map();    // wcId -> Map(opId -> adet)  → tek operasyon seçimi
  for (const r of routes) {
    if (!productsByWc.has(r.workCenterId)) productsByWc.set(r.workCenterId, new Set());
    productsByWc.get(r.workCenterId).add(r.productCodeId);
    if (r.operationId != null) {
      if (!opCountByWc.has(r.workCenterId)) opCountByWc.set(r.workCenterId, new Map());
      const m = opCountByWc.get(r.workCenterId);
      m.set(r.operationId, (m.get(r.operationId) || 0) + 1);
    }
  }
  for (const [wc, set] of productsByWc) {
    productsByWc.set(wc, [...set].sort((a, b) => (products.byId.get(a)?.code || '').localeCompare(products.byId.get(b)?.code || '', 'tr')));
  }
  // makinenin (tek) operasyonu: rotalarında en sık geçen; yoksa null.
  const opOfWc = new Map();
  for (const wc of machineIds) {
    const m = opCountByWc.get(wc);
    let best = null, bestN = -1;
    if (m) for (const [opId, n] of m) if (n > bestN) { best = opId; bestN = n; }
    opOfWc.set(wc, best);
  }
  const remaining = (wo) => (Number(wo.targetQuantity) || 0) - (producedByWo.get(wo.id) || 0);
  const openWosByWc = new Map();    // wcId -> açık iş emirleri (Aktif, kalan>0)
  for (const wo of workOrders) {
    if (wo.status !== 'Aktif' || wo.workCenterId == null || remaining(wo) <= 0) continue;
    if (!openWosByWc.has(wo.workCenterId)) openWosByWc.set(wo.workCenterId, []);
    openWosByWc.get(wo.workCenterId).push(wo);
  }
  const woById = new Map(workOrders.map(w => [w.id, w]));

  // --- görünüm durumu (oturum boyu; kapalı gruplar localStorage'da) ---
  let weekStart = mondayOf(new Date());
  let groupMode = 'wc';            // 'wc' (Makineye göre) | 'op' (Operasyona göre)
  let onlyPlanned = false;         // "Sadece bu hafta işi olan makineler"
  let mobDay = defaultDay();       // telefonda seçili gün (0 = Pzt)
  let totalsOpen = localStorage.getItem(TOTALS_LS) === '1';   // "Haftalık toplamlar" açık mı
  let byCell = indexPlans();
  let pop = null;                  // açık plan paneli: { el, anchor, off }
  let popSeq = 0;

  // Bir hücrede (tarih, makine) birden fazla plan olabilir (migration 061, 23 Aralık):
  // aynı gün aynı makinede birkaç iş emri. Hücre → planlar (eklenme sırasıyla).
  function indexPlans() {
    const m = new Map();
    for (const p of [...plans].sort((a, b) => a.id - b.id)) {
      const k = p.workCenterId + '|' + p.date;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    }
    return m;
  }
  function plansFor(wc, date) { return byCell.get(wc + '|' + date) || []; }
  function weekDates() { return Array.from({ length: 7 }, (_, i) => fmtISO(addDays(weekStart, i))); }
  function defaultDay() {          // bu haftaysa bugün, değilse pazartesi
    const i = Math.round((startOfDay(new Date()) - weekStart) / 864e5);
    return i >= 0 && i < 7 ? i : 0;
  }
  function collapsedOps() { try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_LS) || '[]')); } catch { return new Set(); } }
  function setCollapsedOps(s) { localStorage.setItem(COLLAPSED_LS, JSON.stringify([...s])); }

  render();
  bindLang(container, () => render());
  window.addEventListener('hashchange', () => closePop(), { once: true });

  // makine sırası (ada göre); "sadece işi olan" işaretliyse haftada planı olanlar.
  function machineRows(dates) {
    let ids = machineIds.slice();
    if (onlyPlanned) ids = ids.filter(wc => dates.some(d => plansFor(wc, d).length));
    return ids.sort((a, b) => centers.label(a).localeCompare(centers.label(b), 'tr'));
  }

  // focusSel: yeniden çizimden sonra odağın döneceği öğe (klavyeyle gezen kaybolmasın).
  function render(focusSel) {
    closePop();
    const dates = weekDates();
    const todayISO = fmtISO(new Date());

    container.innerHTML = '';
    const root = el('div', 'mp-root');
    root.appendChild(pageHead({
      title: t('menu.machine-plans'),
      desc: t(canWrite ? 'mp.desc' : 'mp.descRead'),
      actions: machineIds.length ? [groupSeg()] : [],
    }));
    root.appendChild(flowStrip('production', { current: 4, hint: esc(t('mp.flowHint')) }));
    root.appendChild(weekBar(dates));

    if (machineIds.length === 0) {          // Rota tanımlı makine yok
      root.appendChild(emptyState({
        title: t('mp.noMachines'), message: t('mp.noMachinesMsg'),
        actionLabel: t('mp.goRoutes'), onAction: () => { location.hash = '#routes'; },
      }));
      container.appendChild(root);
      return;
    }

    const rows = machineRows(dates);
    root.appendChild(grid(rows, dates, todayISO));
    root.appendChild(dayList(rows, dates, todayISO));
    root.appendChild(totalsBox(dates));
    root.appendChild(howBox([
      `<span class="mp-lg">
        <span><i class="mp-sw pc"></i>${esc(t('mp.howCard'))}</span>
        <span>${icon('plus', 14)}${esc(t('mp.howAdd'))}</span>
        <span><i class="mp-sw today"></i>${esc(t('mp.today'))}</span>
        <span><i class="mp-sw we"></i>${esc(t('mp.howWeekend'))}</span>
        <span><i class="mp-sw over"></i>${esc(t('mp.howOver'))}</span>
      </span>`,
      esc(t('mp.howTarget')),
      esc(t('mp.howEntry')).replace('{link}', `<a href="#production">${esc(t('menu.production'))}</a>`),
    ]));
    container.appendChild(root);
    if (focusSel) container.querySelector(focusSel)?.focus({ preventScroll: true });
  }

  // Başlıktaki gruplama seçimi (radyo grubu; .seg)
  function groupSeg() {
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('mp.groupAria'));
    seg.innerHTML = [['wc', 'mp.byWorkCenter'], ['op', 'mp.byOperation']].map(([m, k]) =>
      `<label class="seg-opt"><input type="radio" name="mp-group" value="${m}"${groupMode === m ? ' checked' : ''}>${esc(t(k))}</label>`).join('');
    seg.addEventListener('change', (e) => {
      if (e.target.name !== 'mp-group') return;
      groupMode = e.target.value;
      render('input[name="mp-group"]:checked');
    });
    return seg;
  }

  // ‹ hafta › · Bu hafta · sadece işi olan makineler (n / toplam)
  function weekBar(dates) {
    const bar = el('div', 'mp-tools');
    const isThis = fmtISO(weekStart) === fmtISO(mondayOf(new Date()));
    const planned = machineIds.filter(wc => dates.some(d => plansFor(wc, d).length)).length;
    bar.innerHTML = `
      <button type="button" class="btn btn-sm btn-ico" id="mp-prev" aria-label="${esc(t('mp.prevWeek'))}" title="${esc(t('mp.prevWeek'))}">${icon('prev')}</button>
      <span class="mp-week" aria-live="polite">${esc(weekLabel())}</span>
      <button type="button" class="btn btn-sm btn-ico" id="mp-next" aria-label="${esc(t('mp.nextWeek'))}" title="${esc(t('mp.nextWeek'))}">${icon('next')}</button>
      ${isThis ? `<span class="status-badge accent">${esc(t('mp.thisWeek'))}</span>`
               : `<button type="button" class="btn btn-ghost btn-sm" id="mp-today">${esc(t('mp.backToThisWeek'))}</button>`}
      <span class="mp-sp"></span>
      ${machineIds.length ? `<label class="mp-only"><input type="checkbox" id="mp-onlyplanned"${onlyPlanned ? ' checked' : ''}>
        ${esc(t('mp.onlyPlanned'))} <span class="mp-only-n">(${planned} / ${machineIds.length})</span></label>` : ''}`;
    const go = (start, sel) => { weekStart = start; mobDay = defaultDay(); render(sel); };
    bar.querySelector('#mp-prev').addEventListener('click', () => go(addDays(weekStart, -7), '#mp-prev'));
    bar.querySelector('#mp-next').addEventListener('click', () => go(addDays(weekStart, 7), '#mp-next'));
    bar.querySelector('#mp-today')?.addEventListener('click', () => go(mondayOf(new Date()), '#mp-next'));
    bar.querySelector('#mp-onlyplanned')?.addEventListener('change', (e) => { onlyPlanned = e.target.checked; render('#mp-onlyplanned'); });
    return bar;
  }

  function weekLabel() {
    const loc = getLang() === 'en' ? 'en-GB' : 'tr-TR';
    const a = weekStart, b = addDays(weekStart, 6);
    const dm = (d) => d.toLocaleDateString(loc, { day: 'numeric', month: 'long' });
    if (a.getFullYear() !== b.getFullYear()) return `${dm(a)} ${a.getFullYear()} – ${dm(b)} ${b.getFullYear()}`;
    if (a.getMonth() !== b.getMonth()) return `${dm(a)} – ${dm(b)} ${b.getFullYear()}`;
    return `${a.getDate()} – ${dm(b)} ${b.getFullYear()}`;
  }
  // "Çar 16.12"
  function dayLabel(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return `${DAYS()[(new Date(y, m - 1, d).getDay() + 6) % 7]} ${iso.slice(8)}.${iso.slice(5, 7)}`;
  }
  // Gün toplamı: o gün planı olan makinelerin hedef toplamı + makine sayısı (hedefi boş plan 0 sayılır).
  function dayTotals(dates) {
    return dates.map(d => {
      let qty = 0, n = 0;
      for (const wc of machineIds) {
        const ps = plansFor(wc, d);
        if (!ps.length) continue;
        n++;                                     // makine sayısı (hücrede kaç iş emri olursa olsun)
        for (const p of ps) if (p.targetQuantity != null) qty += Number(p.targetQuantity) || 0;
      }
      return { qty, n };
    });
  }

  // --- masaüstü ızgara ---
  function grid(rows, dates, todayISO) {
    const wrap = el('div', 'table-wrap mp-wrap');
    const table = el('table', 'table mp-grid');
    const days = DAYS();
    const colCls = (d, i) => d === todayISO ? 'mp-today' : (i >= 5 ? 'mp-we' : '');
    table.innerHTML = `<thead><tr>
        <th scope="col" class="mp-mcol">${esc(t('mp.colMachine'))}</th>
        ${dates.map((d, i) => `<th scope="col" class="${colCls(d, i)}">${days[i]} ${d.slice(8)}.${d.slice(5, 7)}${d === todayISO ? `<span class="mp-th-tag">${esc(t('mp.today'))}</span>` : ''}</th>`).join('')}
      </tr></thead>`;
    const tbody = el('tbody');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="mp-none">${esc(t('mp.noPlannedThisWeek'))}</td></tr>`;
    } else if (groupMode === 'op') appendOpGroups(tbody, rows, dates, colCls);
    else for (const wc of rows) tbody.appendChild(machineRow(wc, dates, colCls, true));
    table.appendChild(tbody);

    const tot = dayTotals(dates);
    const tf = el('tfoot');
    tf.innerHTML = `<tr><th scope="row" class="mp-mcol">${esc(t('mp.dayTotal'))}</th>${dates.map((d, i) =>
      `<td class="mp-num ${colCls(d, i)}">${tot[i].n
        ? `${esc(fmtTr(tot[i].qty))}<span class="cell-sub">${esc(t('mp.machinesN', { n: tot[i].n }))}</span>`
        : '—'}</td>`).join('')}</tr>`;
    table.appendChild(tf);
    wrap.appendChild(table);
    wrap.addEventListener('scroll', () => closePop(), { passive: true });
    return wrap;
  }

  // Operasyona göre gruplu satırlar (grup başlığı düğmedir: aç/kapa)
  function appendOpGroups(tbody, rows, dates, colCls) {
    const collapsed = collapsedOps();
    opGroups(rows).forEach(({ key, machines }, gi) => {
      const isCollapsed = collapsed.has(key);
      const hd = el('tr', 'mp-grp');
      const td = el('td');
      td.colSpan = 8;
      const b = el('button', 'mp-grp-b', `${icon('next', 14)}<span>${esc(key)}</span> <span class="mp-grp-n">${esc(t('mp.machinesN', { n: machines.length }))}</span>`);
      b.type = 'button';
      b.setAttribute('aria-expanded', String(!isCollapsed));
      b.dataset.gi = String(gi);
      b.addEventListener('click', () => {
        const s = collapsedOps();
        if (s.has(key)) s.delete(key); else s.add(key);
        setCollapsedOps(s);
        render(`.mp-grp-b[data-gi="${gi}"]`);
      });
      td.appendChild(b);
      hd.appendChild(td);
      tbody.appendChild(hd);
      if (!isCollapsed) for (const wc of machines) tbody.appendChild(machineRow(wc, dates, colCls, false));
    });
  }
  function opGroups(rows) {
    const byOp = new Map();          // opLabel -> machines[]
    for (const wc of rows) {
      const opId = opOfWc.get(wc);
      const key = opId != null ? ops.label(opId) : t('mp.opNone');
      if (!byOp.has(key)) byOp.set(key, []);
      byOp.get(key).push(wc);
    }
    return [...byOp.keys()].sort(opSort).map(key => ({ key, machines: byOp.get(key) }));
  }

  // Bir makine satırı. showOp: makine adı altında operasyon (yalnız makineye göre görünümde).
  function machineRow(wc, dates, colCls, showOp) {
    const tr = el('tr');
    const th = el('th', 'mp-mcol' + (showOp ? '' : ' mp-indent'));
    th.scope = 'row';
    const opId = opOfWc.get(wc);
    th.innerHTML = esc(centers.label(wc)) + (showOp && opId != null ? `<span class="cell-sub">${esc(ops.label(opId))}</span>` : '');
    tr.appendChild(th);
    dates.forEach((d, i) => {
      const td = el('td', 'mp-cell' + (colCls(d, i) ? ' ' + colCls(d, i) : ''));
      td.appendChild(cellContent(wc, d));
      tr.appendChild(td);
    });
    return tr;
  }

  // Hücre içeriği: plan kartları (her iş emri ayrı kart; yazma yetkisinde düğme) · "+" (yazma
  // yetkisi: boş hücrede tek düğme, dolu hücrede kartların altında küçük "iş emri ekle") · boş.
  function cellContent(wc, date) {
    const list = plansFor(wc, date);
    const addBtn = (small) => {
      const b = el('button', 'mp-add' + (small ? ' mp-add-more' : ''), icon('plus') + (small ? `<span>${esc(t('mp.addAnother'))}</span>` : ''));
      b.type = 'button';
      b.setAttribute('aria-label', t(small ? 'mp.addAnotherAria' : 'mp.addPlanAria', { day: dayLabel(date), machine: centers.label(wc) }));
      b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', () => openPop(wc, date, b, null));
      return b;
    };
    if (!list.length) return canWrite ? addBtn(false) : el('span', 'mp-empty');
    const card = (plan) => {
      const info = planInfo(plan, wc);
      const c = el(canWrite ? 'button' : 'div', 'mp-pc' + (info.over ? ' over' : ''),
        `<b>${esc(info.code)}</b><span class="q">${esc(info.qty)}</span><span class="ie${info.wo ? '' : ' none'}">${esc(info.ie)}</span>` +
        (info.over ? `<span class="cap">${esc(t('mp.overCap', { n: fmtTr(info.cap) }))}</span>` : ''));
      c.title = info.wo ? woLabel(info.wo) : info.ie;          // kartta kısa no; tam no ipucunda
      if (canWrite) {
        c.type = 'button';
        c.title += ' — ' + t('mp.editPlan');
        c.setAttribute('aria-haspopup', 'dialog');
        c.addEventListener('click', () => openPop(wc, date, c, plan));
      }
      return c;
    };
    if (list.length === 1 && !canWrite) return card(list[0]);
    const stack = el('div', 'mp-stack');
    list.forEach(p => stack.appendChild(card(p)));
    if (canWrite) stack.appendChild(addBtn(true));
    return stack;
  }

  // Kart bilgisi. Kapasite (hedef aşımı için): iş emri operasyonu, yoksa makine operasyonu.
  function planInfo(plan, wc) {
    const wo = plan.workOrderId ? woById.get(plan.workOrderId) : null;
    const opId = plan.workOrderId ? (wo?.operationId ?? null) : opOfWc.get(wc);
    const cap = resolveCapacity(caps, plan.productCodeId, wc, opId, netMin);
    const over = cap != null && plan.targetQuantity != null && Number(plan.targetQuantity) > cap;
    return {
      code: products.byId.get(plan.productCodeId)?.code || ('#' + plan.productCodeId),
      qty: plan.targetQuantity != null ? fmtTr(plan.targetQuantity) : '—',
      ie: wo ? wo.woNo + (wo.splitLabel ? '/' + wo.splitLabel : '') : (plan.workOrderId ? '#' + plan.workOrderId : t('mp.noWo')),
      wo, cap, over,
    };
  }

  // --- telefon: gün seçici + o günün makine listesi ---
  function dayList(rows, dates, todayISO) {
    const box = el('div', 'mp-mob');
    const days = DAYS();
    const chips = el('div', 'mp-mday');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('mp.dayAria'));
    dates.forEach((d, i) => {
      const b = el('button', [i >= 5 ? 'we' : '', d === todayISO ? 'today' : '', i === mobDay ? 'on' : ''].filter(Boolean).join(' '),
        `${days[i]}<b>${Number(d.slice(8))}</b>`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === mobDay));
      b.setAttribute('aria-label', dayLabel(d) + (d === todayISO ? ' · ' + t('mp.today') : ''));
      b.addEventListener('click', () => { mobDay = i; render('.mp-mday button.on'); });
      chips.appendChild(b);
    });
    box.appendChild(chips);

    const d = dates[mobDay];
    const head = dayLabel(d) + (d === todayISO ? ' · ' + t('mp.today') : '');
    const sec = el('section', 'mp-day');
    sec.setAttribute('aria-label', head);
    sec.innerHTML = `<div class="mp-day-h"><h3>${esc(head)}</h3>${canWrite ? `<span class="mp-day-hint">${esc(t('mp.mobHint'))}</span>` : ''}</div>`;
    const list = el('div', 'mp-dl');
    const addRow = (wc, showOp) => {
      const row = el('div', 'mp-dl-row');
      const opId = opOfWc.get(wc);
      row.innerHTML = `<span class="mk">${esc(centers.label(wc))}${showOp && opId != null ? `<span class="cell-sub">${esc(ops.label(opId))}</span>` : ''}</span>`;
      row.appendChild(cellContent(wc, d));
      list.appendChild(row);
    };
    if (rows.length === 0) list.appendChild(el('div', 'mp-dl-empty', esc(t('mp.noPlannedThisWeek'))));
    else if (groupMode === 'op') {
      for (const { key, machines } of opGroups(rows)) {
        list.appendChild(el('div', 'mp-dl-grp', `${esc(key)} <span class="mp-grp-n">${esc(t('mp.machinesN', { n: machines.length }))}</span>`));
        machines.forEach(wc => addRow(wc, false));
      }
    } else rows.forEach(wc => addRow(wc, true));
    const tot = dayTotals([d])[0];
    list.appendChild(el('div', 'mp-dl-row mp-dl-total',
      `<span class="mk">${esc(t('mp.dayTotal'))}</span><span class="mp-num">${tot.n
        ? `${esc(fmtTr(tot.qty))}<span class="cell-sub">${esc(t('mp.machinesN', { n: tot.n }))}</span>` : '—'}</span>`));
    sec.appendChild(list);
    box.appendChild(sec);
    return box;
  }

  // --- plan paneli (boş hücre → "Plana ekle"; dolu hücre → değiştir / plandan çıkar) ---
  // plan: düzenlenen kart (null → hücreye yeni iş emri ekle)
  function openPop(wc, date, anchor, plan) {
    if (!canWrite) return;
    const reopen = pop && pop.anchor === anchor;
    closePop();
    if (reopen) return;                         // aynı hücreye ikinci tık: kapat
    const root = container.querySelector('.mp-root');
    // Aynı hücrede zaten planlı iş emirleri seçenekte gösterilmez (aynı iş emri hücrede iki kez olamaz)
    const hucrede = new Set(plansFor(wc, date).filter(x => x !== plan && x.workOrderId).map(x => x.workOrderId));
    const uid = 'mp-pop-' + (++popSeq);
    const title = `${dayLabel(date)} · ${centers.label(wc)}`;

    // Açık İş Emirleri (seçili iş emri açık değilse yine de görünsün) + Ürün (plansız)
    const openWos = (openWosByWc.get(wc) || []).filter(w => !hucrede.has(w.id));
    if (plan && plan.workOrderId && !openWos.some(w => w.id === plan.workOrderId)) {
      const w = woById.get(plan.workOrderId);
      if (w) openWos.unshift(w);
    }
    const prods = productsByWc.get(wc) || [];
    const opts = [`<option value="">${esc(t('fk.select'))}</option>`];
    if (openWos.length) opts.push(`<optgroup label="${esc(t('mp.grpOpenWo'))}">${openWos.map(wo =>
      `<option value="wo:${wo.id}">${esc(woOptLabel(wo))}</option>`).join('')}</optgroup>`);
    if (prods.length) opts.push(`<optgroup label="${esc(t('mp.grpProduct'))}">${prods.map(pid =>
      `<option value="pr:${pid}">${esc(products.byId.get(pid)?.code || ('#' + pid))}</option>`).join('')}</optgroup>`);

    const p = el('form', 'mp-pop');
    p.noValidate = true;
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-labelledby', uid + '-t');
    p.innerHTML = `
      <span class="mp-pop-t" id="${uid}-t">${esc(title)}</span>
      <div class="field"><label for="${uid}-s">${esc(t('mp.popWo'))}</label>
        <select id="${uid}-s" class="input">${opts.join('')}</select></div>
      <div class="field"><label for="${uid}-q">${esc(t('mp.popQty'))}</label>
        <input id="${uid}-q" class="input mono" type="number" step="any" min="0" inputmode="decimal" aria-describedby="${uid}-h">
        <span class="mp-pop-hint" id="${uid}-h"></span></div>
      <div class="mp-pop-err" role="alert" hidden></div>
      <div class="mp-pop-acts">
        ${plan ? `<button type="button" class="btn btn-ghost btn-sm mp-pop-del">${esc(t('mp.removeFromPlan'))}</button>` : ''}
        <span class="mp-pop-btns">
          <button type="button" class="btn btn-sm" data-x>${esc(t('action.cancel'))}</button>
          <button type="submit" class="btn btn-primary btn-sm">${esc(t(plan ? 'action.save' : 'mp.addToPlan'))}</button>
        </span>
      </div>`;
    const sel = p.querySelector('select'), qty = p.querySelector('input'), hint = p.querySelector('.mp-pop-hint');
    const errBox = p.querySelector('.mp-pop-err'), saveBtn = p.querySelector('[type="submit"]');
    const saveLabel = saveBtn.textContent;
    // Kayıt/silme sürerken pencere açık ve kilitli kalır; hata olursa açık kalıp hatayı içinde gösterir
    // (eskiden pencere istek gitmeden kapanıyor, hata olursa seçilen iş emri ve adet kayboluyordu).
    const lock = (on) => {
      p.querySelectorAll('button, select, input').forEach(x => { x.disabled = on; });
      saveBtn.textContent = on ? t('action.saving') : saveLabel;
    };
    const showErr = (msg) => { errBox.textContent = msg; errBox.hidden = !msg; };
    // Sonuç: başarı → kapat, bildir, yenile. Çakışma (başkası değiştirdi) → kapat, eski akış.
    // Diğer hata → pencere açık, hata içinde; pencere bu arada kapatıldıysa bildirim.
    const finish = async (run, okMsg) => {
      showErr(''); lock(true);
      try { await run(); }
      catch (err) {
        if (pop?.el !== p || err?.status === 409 || err?.code === 'STALE') { if (pop?.el === p) closePop(); onError(err); return; }
        lock(false); showErr(err?.message || t('err.GENERIC')); return;
      }
      if (pop?.el === p) closePop();
      toast(okMsg, 'success');
      await reload().catch(onError);
    };
    sel.value = plan ? (plan.workOrderId ? 'wo:' + plan.workOrderId : 'pr:' + plan.productCodeId) : '';
    if (sel.selectedIndex < 0) sel.value = '';
    qty.value = plan?.targetQuantity != null ? String(plan.targetQuantity) : '';

    // Seçimin kapasitesi: iş emri → iş emrinin operasyonu; plansız ürün → makinenin operasyonu.
    const capOf = (v) => {
      if (v.startsWith('wo:')) {
        const wo = woById.get(Number(v.slice(3)));
        return wo ? resolveCapacity(caps, wo.productCodeId, wc, wo.operationId ?? null, netMin) : null;
      }
      if (v.startsWith('pr:')) return resolveCapacity(caps, Number(v.slice(3)), wc, opOfWc.get(wc), netMin);
      return null;
    };
    const updateHint = () => {
      sel.removeAttribute('aria-invalid');
      const cap = sel.value ? capOf(sel.value) : null;
      hint.textContent = !sel.value ? '' : (cap == null ? t('mp.capNone') : t('mp.capHint', { n: fmtTr(cap) }));
      hint.classList.toggle('over', cap != null && qty.value.trim() !== '' && Number(qty.value) > cap);
    };
    // İş emri seçilince hedef = MIN(kapasite, iş emrinde kalan) (21 Aralık, hesap-denetimi kararı);
    // BE de kayıtta aynı tavanı uygular (migration 060). Plansız üründe önceki hedef korunur.
    sel.addEventListener('change', () => {
      if (sel.value.startsWith('wo:')) {
        const cap = capOf(sel.value), wo = woById.get(Number(sel.value.slice(3)));
        const kalan = wo ? Math.max(0, remaining(wo)) : null;
        const h = cap == null ? (kalan || null) : (kalan != null && kalan > 0 ? Math.min(cap, kalan) : cap);
        qty.value = h != null ? String(h) : '';
      }
      else if (sel.value.startsWith('pr:') && plan?.targetQuantity != null) qty.value = String(plan.targetQuantity);
      updateHint();
    });
    qty.addEventListener('input', updateHint);
    updateHint();

    p.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = sel.value;
      if (!v) { sel.setAttribute('aria-invalid', 'true'); hint.textContent = t('mp.pickFirst'); hint.classList.add('over'); sel.focus(); return; }
      const raw = qty.value.trim();
      const q = raw === '' ? null : Number(raw);
      if (q != null && !Number.isFinite(q)) { qty.focus(); return; }
      let f;
      if (v.startsWith('wo:')) {
        const wo = woById.get(Number(v.slice(3)));
        if (!wo) return;
        f = { productCodeId: wo.productCodeId, workOrderId: wo.id, targetQuantity: q };
      } else f = { productCodeId: Number(v.slice(3)), workOrderId: null, targetQuantity: q };
      finish(() => persist(wc, date, f, plan), t('toast.saved'));
    });
    p.querySelector('[data-x]').addEventListener('click', () => closePop(true));
    // Plandan çıkar: diğer bütün silmeler gibi önce onay (eskiden hücre sorusuz boşalıyordu).
    p.querySelector('.mp-pop-del')?.addEventListener('click', async (e) => {
      const delBtn = e.currentTarget;
      const job = plan.workOrderId && woById.get(plan.workOrderId) ? woLabel(woById.get(plan.workOrderId))
        : (products.byId.get(plan.productCodeId)?.code || '#' + plan.productCodeId);
      const ok = await confirmDialog({ title: t('mp.removeTitle'), body: t('mp.removeBody', { cell: title, job }),
        confirmLabel: t('mp.removeFromPlan'), danger: true });
      if (pop?.el !== p) return;                 // onay sırasında pencere kapandıysa bir şey yapma
      if (!ok) { delBtn.focus(); return; }
      finish(() => removeCell(plan), t('mp.removed'));
    });
    p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); } });

    const onDown = (e) => {
      if (p.contains(e.target) || anchor.contains(e.target) || e.target.closest?.('.dialog-backdrop')) return;
      closePop();
    };
    const onResize = () => closePop();
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    pop = { el: p, anchor, off: () => { document.removeEventListener('pointerdown', onDown, true); window.removeEventListener('resize', onResize); } };

    anchor.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    root.appendChild(p);
    // Konum: hücrenin altında, kök içinde (sayfa kayınca birlikte kayar); sağa taşmasın.
    const r = root.getBoundingClientRect(), a = anchor.getBoundingClientRect();
    p.style.left = Math.max(0, Math.min(a.left - r.left, r.width - p.offsetWidth)) + 'px';
    p.style.top = (a.bottom - r.top + 6) + 'px';
    sel.focus();
  }

  function closePop(refocus) {
    if (!pop) return;
    const { el: p, anchor, off } = pop;
    pop = null;
    off();
    p.remove();
    anchor.classList.remove('is-open');
    anchor.setAttribute('aria-expanded', 'false');
    if (refocus && anchor.isConnected) anchor.focus();
  }

  function woLabel(wo) { return 'İE-' + wo.woNo + (wo.splitLabel ? '/' + wo.splitLabel : ''); }
  function woOptLabel(wo) {
    const code = products.byId.get(wo.productCodeId)?.code || '';
    return `${code} · ${woLabel(wo)} (${t('mp.remainingWord')} ${fmtTr(remaining(wo))})`;
  }

  // --- kaydetme (upsert / sil): yalnız istek; sonuç, bildirim ve yenileme pencerede (finish) ---
  async function persist(wc, date, f, existing) {
    if (existing) {
      await api.update(existing.id, {
        date, workCenterId: wc, productCodeId: f.productCodeId,
        workOrderId: f.workOrderId ?? null, targetQuantity: f.targetQuantity ?? null,
        note: existing.note ?? '', updatedAt: existing.updatedAt,
      });
    } else {
      await api.create({
        date, workCenterId: wc, productCodeId: f.productCodeId,
        workOrderId: f.workOrderId ?? null, targetQuantity: f.targetQuantity ?? null, note: '',
      });
    }
  }
  async function removeCell(existing) {
    if (existing) await api.remove(existing.id);
  }
  function onError(err) {
    // Çakışma sadeleştirilmiş: 409 STALE → uyarı + yeniden yükle (kişi/saat, fark YOK).
    if (err && (err.status === 409 || err.code === 'STALE')) { toast(t('err.STALE'), 'danger'); reload(); }
    else toast(err?.message || t('err.GENERIC'), 'danger');
  }
  async function reload() { plans = (await api.listAll()).data; byCell = indexPlans(); render(); }

  // --- haftalık toplamlar (İş Merkezi / Operasyon / Ürün) — katlanır; açık/kapalı kullanıcı başına saklanır ---
  function totalsBox(dates) {
    const d = el('details', 'how mp-totals');
    d.open = totalsOpen;
    d.addEventListener('toggle', () => { totalsOpen = d.open; localStorage.setItem(TOTALS_LS, d.open ? '1' : '0'); });
    d.appendChild(el('summary', '', esc(t('mp.totalsTitle'))));
    const body = el('div', 'how-b');
    body.appendChild(summaries(dates, DAYS()));
    d.appendChild(body);
    return d;
  }
  function summaries(dates, days) {
    const wrap = el('div', 'mp-sums');
    const byWc = new Map(), byOp = new Map(), byPr = new Map();
    const add = (map, key, di, qty) => {
      if (!map.has(key)) map.set(key, new Array(7).fill(0));
      map.get(key)[di] += qty;
    };
    dates.forEach((d, di) => {
      for (const wc of machineIds) {
        for (const p of plansFor(wc, d)) {
          if (p.targetQuantity == null) continue;
          const qty = Number(p.targetQuantity) || 0;
          add(byWc, centers.label(wc), di, qty);
          const opId = opOfWc.get(wc);
          add(byOp, opId != null ? ops.label(opId) : t('mp.opNone'), di, qty);
          add(byPr, products.byId.get(p.productCodeId)?.code || ('#' + p.productCodeId), di, qty);
        }
      }
    });
    wrap.appendChild(summaryTable(t('mp.sumWorkCenter'), t('field.workCenter'), byWc, days, (a, b) => a.localeCompare(b, 'tr')));
    wrap.appendChild(summaryTable(t('mp.sumOperation'), t('field.operation'), byOp, days, opSort));
    wrap.appendChild(summaryTable(t('mp.sumProduct'), t('field.productShort'), byPr, days, (a, b) => a.localeCompare(b, 'tr')));
    return wrap;
  }
  function summaryTable(title, firstCol, map, days, keySort) {
    const box = el('div', 'mp-sum');
    const keys = [...map.keys()].sort(keySort);
    const bodyHtml = keys.length === 0
      ? `<tr><td class="mp-none" colspan="9">${esc(t('mp.noPlansYet'))}</td></tr>`
      : keys.map(k => {
        const arr = map.get(k);
        const total = arr.reduce((a, b) => a + b, 0);
        return `<tr><td>${esc(k)}</td>${arr.map(v => `<td class="mp-num">${v ? esc(fmtTr(v)) : '—'}</td>`).join('')}<td class="mp-num tot">${esc(fmtTr(total))}</td></tr>`;
      }).join('');
    box.innerHTML = `<h4>${esc(title)}</h4>
      <div class="table-wrap"><table class="table mp-sumt">
        <thead><tr><th scope="col">${esc(firstCol)}</th>${days.map(d => `<th scope="col" class="mp-num">${esc(d)}</th>`).join('')}<th scope="col" class="mp-num">${esc(t('mp.weekTotal'))}</th></tr></thead>
        <tbody>${bodyHtml}</tbody>
      </table></div>`;
    return box;
  }

  // Operasyon sıralaması: sabit öncelik, sonra alfabetik (tr). opNone en sona.
  function opSort(a, b) {
    const none = t('mp.opNone');
    if (a === none) return 1;
    if (b === none) return -1;
    const ia = OP_ORDER.indexOf(a), ib = OP_ORDER.indexOf(b);
    const ra = ia === -1 ? OP_ORDER.length : ia;
    const rb = ib === -1 ? OP_ORDER.length : ib;
    return ra - rb || a.localeCompare(b, 'tr');
  }
}

// --- yardımcılar ---
function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
function fmtTr(n) { return Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 3 }); }
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const off = (x.getDay() + 6) % 7; x.setDate(x.getDate() - off); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function fmtISO(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
