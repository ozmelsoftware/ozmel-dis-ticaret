// Kapasite Yönetimi — yeni tasarım (Claude Design, ekran 13; docs/yeni-tasarim-brief.md).
// Düzen: başlık + Tanımlar şeridi (5. adım) · katlanır "Makine durumu" (açık iş emirlerinden,
// salt okunur) · katlanır veri kontrolü uyarıları · solda ürün listesi, sağda seçili ürünün
// adım tablosu (Adım · Operasyon · Makine (aktif hat) · Adet/gün · Karşılaştırma) + Terimler.
// Telefonda liste yerine seçim kutusu, tablo satırları kart olur (CSS).
//
// HESAP VE KAYIT DEĞİŞMEDİ: kapasite (ürün, iş merkezi, OPERASYON) üçlüsünde (migration 032);
// aktif hat routes.is_active; dakika/adet girilen adımda kapasite Çalışma Saatleri'nden CANLI
// hesaplanır; darboğaz/uyarılar core/bottleneck.js'ten. Değer kutudan çıkınca (change) kaydedilir
// — tasarımdaki Vazgeç/Kaydet düğmeleri yok (bkz. brief "Tasarımdan sapmalar").
//
// i18n: bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir (seçim/arama korunur).

import { resource, request } from '../core/api.js';
import { toast, flashRow } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { isCollapsed, setCollapsed } from '../core/collapsible.js';
import { createCapacityHelpers, groupBySeq } from '../core/bottleneck.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, flowStrip, howBox, progressBar } from '../core/ui.js';

const capApi = resource('capacities');
const routesApi = resource('routes');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

// Seçili ürün modül düzeyinde tutulur (referans SELECTED_URUN_CAP deseni).
let SELECTED_PRODUCT = null;

// Makine Durumu kutusu durumu. Katlama localStorage'da (core/collapsible.js anahtarları,
// varsayılan KAPALI); sıralama ve kart genişletme oturum boyu modül düzeyinde tutulur.
const MACHINE_ROW_LIMIT = 5;              // ilk N satır; kalanı "+N daha"ya toplanır (2-8 arası)
let MACHINE_SORT = 'total';               // 'total' (kart toplamına göre azalan) | 'name'
const MACHINE_EXPANDED = new Set();       // satır listesi açık iş merkezleri

export async function viewCapacities(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, ops, centers, routes, caps, workOrders, wh;
  let producedByWo = new Map();
  try {
    let production;
    [products, ops, centers, routes, caps, workOrders, production, wh] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      loadLookup('work-centers', mapNamed),
      routesApi.listAll().then(r => r.data),
      capApi.listAll().then(r => r.data),
      resource('work-orders').listAll().then(r => r.data),
      resource('production').listAll().then(r => r.data),
      request('/working-hours').then(r => r.data),
    ]);
    for (const p of production) producedByWo.set(p.workOrderId, (producedByWo.get(p.workOrderId) || 0) + (p.actualQuantity || 0));
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewCapacities(container, params) }));
    return;
  }

  let search = '';
  let focusCapId = params?.id != null ? String(params.id) : null;
  if (focusCapId) {
    const c = caps.find(x => String(x.id) === focusCapId);
    if (c) SELECTED_PRODUCT = c.productCodeId;
    else if (products.byId.has(Number(focusCapId))) SELECTED_PRODUCT = Number(focusCapId);
  }

  // Kapasite çözümleme/darboğaz/uyarılar ortak yardımcıdan (core/bottleneck.js). caps/routes
  // getirici geçilir — reload() bunları yeniden atadığında yardımcı güncel veriyi okur.
  const { getCapacity, productBottleneck, computeDataWarnings } =
    createCapacityHelpers({ caps: () => caps, routes: () => routes, wh, products, ops, centers, t });

  render();
  bindLang(container, render);

  // Bir adımın kapasitesini düzenlemek için GERÇEK kayıt (operasyon tam eşleşme; canlı kopya değil).
  function exactCap(productId, wcId, opId) {
    return caps.find(c => c.productCodeId === productId && c.workCenterId === wcId && c.operationId === opId) || null;
  }

  // Makine Durumu: açık (Aktif) iş emirlerinden, kalan>0 olanlar iş merkezine göre.
  function makineDurumu() {
    const byWc = new Map();
    for (const w of workOrders) {
      if (w.status !== 'Aktif' || w.workCenterId == null) continue;
      const remaining = (w.targetQuantity || 0) - (producedByWo.get(w.id) || 0);
      if (remaining <= 0) continue;
      if (!byWc.has(w.workCenterId)) byWc.set(w.workCenterId, []);
      byWc.get(w.workCenterId).push({ woId: w.id, woNo: w.woNo, productCodeId: w.productCodeId, operationId: w.operationId, remaining });
    }
    return byWc;
  }

  // --- sol panel yardımcıları ---
  function productIds() {
    const ids = [...new Set(routes.map(r => r.productCodeId))];
    ids.sort((a, b) => (products.byId.get(a)?.code || '').localeCompare(products.byId.get(b)?.code || '', 'tr'));
    return ids;
  }
  function productMatches(pid) {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return true;
    const p = products.byId.get(pid) || {};
    return [p.code, p.name].some(s => (s || '').toLocaleLowerCase('tr').includes(q));
  }

  function render() {
    const allIds = productIds();
    const shownIds = allIds.filter(productMatches);
    if (!shownIds.includes(SELECTED_PRODUCT)) SELECTED_PRODUCT = shownIds[0] ?? null;

    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('cap.title'), desc: t('cap.desc') }));
    container.appendChild(flowStrip('definitions', { current: 5,
      hint: t('cap.flowHint', { link: `<a href="#kapasite-analizi">${esc(t('menu.kapasite-analizi'))}</a>` }) }));

    if (allIds.length === 0) {
      container.appendChild(emptyState({ title: t('cap.emptyRoutes'), message: t('cap.emptyRoutesMsg') }));
      return;
    }

    const warnings = computeDataWarnings();
    const durum = makineDurumu();
    container.appendChild(machinePanel(durum));   // her zaman: kapalı başlıkta özet, açıkken kart ızgarası
    if (warnings.length) container.appendChild(warningsPanel(warnings));

    const body = el('div', 'cy-body');
    const left = el('div', 'cy-left');
    left.appendChild(el('div', 'cy-search',
      `<input class="input" type="search" id="cap-search" placeholder="${esc(t('rt.search'))}" aria-label="${esc(t('rt.search'))}" value="${esc(search)}">`));
    left.appendChild(el('span', 'cy-count', esc(shownIds.length === allIds.length
      ? t('cap.count', { n: allIds.length }) : t('cap.countOf', { n: shownIds.length, all: allIds.length }))));
    if (shownIds.length) {
      // Telefonda liste yerine seçim kutusu (CSS seçer)
      left.insertAdjacentHTML('beforeend', `<select class="input cy-msel" id="cap-msel" aria-label="${esc(t('cap.pickAria'))}">${shownIds.map(pid => {
        const p = products.byId.get(pid) || {};
        return `<option value="${esc(String(pid))}"${pid === SELECTED_PRODUCT ? ' selected' : ''}>${esc(`${p.code || '#' + pid} · ${p.name || ''} · ${productMeta(pid)}`)}</option>`;
      }).join('')}</select>`);
    }
    left.appendChild(shownIds.length ? partList(shownIds) : emptySearchPanel());
    body.appendChild(left);
    if (SELECTED_PRODUCT != null) {
      const right = el('div', 'cy-right');
      right.appendChild(stepPanel());
      right.appendChild(howBox([t('cap.how1'), t('cap.how2'), t('cap.how3'), t('cap.how4')], { title: t('cap.howTitle') }));
      body.appendChild(right);
    }
    container.appendChild(body);

    const s = container.querySelector('#cap-search');
    s.addEventListener('input', () => {
      search = s.value; render();
      const el = container.querySelector('#cap-search');
      el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    });
    container.querySelector('#cap-msel')?.addEventListener('change', (e) => { SELECTED_PRODUCT = Number(e.target.value); render(); });

    if (focusCapId) {
      const el = container.querySelector(`[data-cap="${cssEsc(focusCapId)}"]`) || container.querySelector('.cy-pi.on');
      if (el) { flashRow(el); el.scrollIntoView({ block: 'center' }); }
      focusCapId = null;
    }
  }

  function emptySearchPanel() {
    const box = el('div', 'rt-empty-search', `<div class="rt-empty-title">${esc(t('rt.noMatchTitle'))}</div>`);
    const b = el('button', 'btn btn-secondary btn-sm', esc(t('rt.clearSearch')));
    b.type = 'button';
    b.addEventListener('click', () => {
      search = ''; render();
      const s = container.querySelector('#cap-search'); if (s) s.focus();
    });
    box.appendChild(b);
    return box;
  }

  // --- Makine Durumu (katlanır, salt okunur — açık iş emirlerinden) ---
  // Veri istemcide türetilir (listAll); ayrı bir uç/yükleme-hata durumu yoktur.
  function machinePanel(durum) {
    let ops_ = 0, total = 0;
    for (const list of durum.values()) { ops_ += list.length; for (const a of list) total += a.remaining; }
    const d = howBox([esc(t('cap.machineNote'))], {
      title: `${t('cap.machineStatus')} · ${t('cap.machineSummary', { wc: durum.size, ops: ops_ })}`,
      open: !isCollapsed('cap.machineStatus'),
    });
    d.classList.add('cy-more');
    const b = d.querySelector('.how-b');
    if (durum.size === 0) {
      const e = document.createElement('div');
      e.className = 'cap-mstat-empty';
      e.innerHTML =
        `<div class="cap-mstat-empty-title">${esc(t('cap.machineEmpty'))}</div>
         <div class="cap-mstat-empty-msg">${esc(t('cap.machineEmptyMsg'))}</div>`;
      b.appendChild(e);
    } else {
      b.appendChild(machineStrip(total));
      b.appendChild(machineGrid(durum));
    }
    d.addEventListener('toggle', () => setCollapsed('cap.machineStatus', !d.open));
    return d;
  }

  // Sıralama / açıklama şeridi
  function machineStrip(total) {
    const strip = document.createElement('div');
    strip.className = 'cap-mstat-strip';
    strip.innerHTML =
      `<div class="cap-mstat-sort">
         <button type="button" class="cap-sort-btn${MACHINE_SORT === 'total' ? ' on' : ''}" data-sort="total">${esc(t('cap.machineSortTotal'))}</button>
         <button type="button" class="cap-sort-btn${MACHINE_SORT === 'name' ? ' on' : ''}" data-sort="name">${esc(t('cap.machineSortName'))}</button>
       </div>
       <span class="cap-mstat-hint">${esc(t('cap.machineRowHint'))}</span>
       <span class="cap-mstat-strip-note">${esc(t('cap.machineTotalRemaining', { n: fmtTr(total) }))}</span>`;
    strip.querySelectorAll('.cap-sort-btn').forEach(b => b.addEventListener('click', () => {
      MACHINE_SORT = b.dataset.sort; render();
    }));
    return strip;
  }

  // Kart ızgarası
  function machineGrid(durum) {
    const cards = [...durum.entries()].map(([wcId, list]) => ({
      wcId, name: centers.label(wcId), list,
      total: list.reduce((s, a) => s + a.remaining, 0),
    }));
    const maxTotal = cards.reduce((m, c) => Math.max(m, c.total), 0) || 1;
    cards.sort(MACHINE_SORT === 'name'
      ? (a, b) => a.name.localeCompare(b.name, 'tr')
      : (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'tr'));

    const grid = document.createElement('div');
    grid.className = 'cap-mstat-grid';
    for (const c of cards) grid.appendChild(machineCard(c, maxTotal));
    return grid;
  }

  function machineCard(c, maxTotal) {
    const share = c.total / maxTotal;   // hesapKatalog: machineRemainingShare
    const width = Math.max(share * 100, 2);
    const warn = share > 0.60;                              // yük payı eşiği — sarı, kritik yok
    const expanded = MACHINE_EXPANDED.has(c.wcId);
    const rows = expanded ? c.list : c.list.slice(0, MACHINE_ROW_LIMIT);
    const hidden = c.list.length - rows.length;

    const card = document.createElement('div');
    card.className = 'cap-mstat-card';
    card.innerHTML =
      `<div class="cap-mstat-card-hd">
         <div class="cap-mstat-card-top">
           <span class="cap-mstat-card-name" title="${esc(c.name)}">${esc(c.name)}</span>
           <span class="cap-mstat-card-ops">${esc(t('cap.machineOps', { n: c.list.length }))}</span>
         </div>
         <div class="cap-mstat-bar"${hk('machineRemainingShare', { total: c.total, maxTotal, pct: Math.round(share * 100), n: c.list.length, name: c.name })}><i class="${warn ? 'warn' : ''}" style="width:${width}%"></i></div>
         <div class="cap-mstat-card-total mono">${esc(fmtTr(c.total))}</div>
       </div>
       <div class="cap-mstat-rows">
         ${rows.map(a => {
           const op = a.operationId != null ? ops.label(a.operationId) : '';
           const code = products.byId.get(a.productCodeId)?.code || '#' + a.productCodeId;
           const wo = a.woNo || ('#' + a.woId);
           return `<a class="cap-mstat-row" href="#work-orders?id=${encodeURIComponent(a.woId)}">
             <span class="cap-mstat-code" title="${esc(wo)} · ${esc(code)}">
               <span class="cap-mstat-wo">${esc(wo)}</span><span class="mono cap-mstat-codev">${esc(code)}</span>
             </span>
             <span class="cap-mstat-op" title="${esc(op)}">${esc(op)}</span>
             <span class="mono cap-mstat-rem">${esc(fmtTr(a.remaining))}</span>
           </a>`;
         }).join('')}
       </div>`;

    if (hidden > 0 || expanded) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'cap-mstat-more';
      more.textContent = expanded ? t('cap.machineLess') : t('cap.machineMoreOps', { n: hidden });
      more.addEventListener('click', () => {
        if (expanded) MACHINE_EXPANDED.delete(c.wcId); else MACHINE_EXPANDED.add(c.wcId);
        render();
      });
      card.appendChild(more);
    }
    return card;
  }

  // --- Veri kontrolü uyarıları (katlanır; yalnızca uyarı varken çağrılır) ---
  function warningsPanel(warnings) {
    const c = { duplicate: 0, orphan: 0, missing: 0 };
    for (const w of warnings) c[w.type] = (c[w.type] || 0) + 1;
    const parts = [];
    if (c.duplicate) parts.push(t('cap.warnCountDup', { n: c.duplicate }));
    if (c.orphan) parts.push(t('cap.warnCountOrphan', { n: c.orphan }));
    if (c.missing) parts.push(t('cap.warnCountMissing', { n: c.missing }));
    const d = howBox([], { title: `${t('cap.warnings')} · ${parts.join(' · ')}`, open: !isCollapsed('cap.dataWarnings') });
    d.classList.add('cy-more', 'cy-warn');
    const b = d.querySelector('.how-b');
    for (const w of warnings.slice(0, 30)) b.appendChild(warnRow(w));
    d.addEventListener('toggle', () => setCollapsed('cap.dataWarnings', !d.open));
    return d;
  }

  function warnRow(w) {
    const badge = w.type === 'duplicate' ? `<span class="status-badge danger">${esc(t('cap.warnDuplicate'))}</span>`
      : w.type === 'orphan' ? `<span class="status-badge warn">${esc(t('cap.warnOrphan'))}</span>`
      : `<span class="status-badge neutral">${esc(t('cap.warnMissing'))}</span>`;
    const row = document.createElement('div');
    row.className = 'cap-warn-row';
    row.innerHTML = `${badge}<span class="msg">${esc(w.msg)}</span><span class="grow"></span>`;
    if (w.type === 'orphan' && canWrite) {
      row.appendChild(btn(t('cap.deleteRecord'), 'btn-danger', () => deleteOrphan(w.capId)));
    }
    row.appendChild(btn(t('cap.goToProduct'), 'btn-ghost', () => { SELECTED_PRODUCT = w.productCodeId; render(); }));
    return row;
  }

  // --- sol: ürün listesi (alt satır: günlük kapasite = darboğaz kapasitesi) ---
  function productMeta(pid) {
    const { bottleneck } = productBottleneck(pid);
    return bottleneck
      ? t('cap.listMeta', { n: fmtTr(bottleneck.capacity), op: ops.label(bottleneck.operationId) })
      : t('cap.targetNone');
  }

  function partList(ids) {
    const list = el('div', 'cy-list');
    list.setAttribute('role', 'list');
    list.innerHTML = ids.map(pid => {
      const p = products.byId.get(pid) || {};
      const on = pid === SELECTED_PRODUCT;
      return `<button type="button" role="listitem" class="cy-pi${on ? ' on' : ''}" data-pid="${esc(String(pid))}"${on ? ' aria-current="true"' : ''}>
        <span class="cy-pc mono">${esc(p.code || '#' + pid)}</span><span class="cy-pnm">${esc(p.name || '')}</span><span class="cy-pm">${esc(productMeta(pid))}</span>
      </button>`;
    }).join('');
    list.addEventListener('click', (e) => {
      const item = e.target.closest('.cy-pi');
      if (!item) return;
      const pid = Number(item.dataset.pid);
      if (pid !== SELECTED_PRODUCT) {
        SELECTED_PRODUCT = pid; render();
        container.querySelector(`.cy-pi[data-pid="${cssEsc(String(pid))}"]`)?.focus();
      }
    });
    return list;
  }

  // --- sağ: seçili ürünün adımları ---
  function stepPanel() {
    const p = products.byId.get(SELECTED_PRODUCT) || {};
    const { bottleneck, missing, stepCount } = productBottleneck(SELECTED_PRODUCT);
    const sec = el('section', 'cy-pn');
    sec.appendChild(el('div', 'cy-pn-h',
      `<h3><span class="mono">${esc(p.code || '')}</span> · ${esc(p.name || '')}</h3><span class="cy-pn-s">${esc(missing.length
        ? t('cap.panelSubMissing', { n: stepCount, m: missing.length }) : t('cap.panelSubAll', { n: stepCount }))}</span>`));

    // Özet cümlesi: darboğaz (productBottleneck — hesap değişmedi)
    let sum;
    if (bottleneck) {
      sum = t('cap.sum', {
        n: `<b>${esc(t('cap.units', { n: fmtTr(bottleneck.capacity) }))}</b>`,
        step: `<b>${esc(t('cap.stepOp', { seq: fmtSeq(bottleneck.seq), op: ops.label(bottleneck.operationId) }))}</b>`,
        wc: esc(centers.label(bottleneck.workCenterId)),
        cap: esc(fmtTr(bottleneck.capacity)),
      });
      if (missing.length) sum += ' ' + esc(t('cap.sumMissing', { n: missing.length }));
    } else {
      sum = esc(t('cap.sumNone'));
    }
    sec.appendChild(el('p', 'cy-sum', sum));

    const bySeq = groupBySeq(routes.filter(r => r.productCodeId === SELECTED_PRODUCT));
    // Karşılaştırma ölçeği (yalnız gösterim): aktif hatların kapasitelerinin en yükseği
    let maxCap = 0;
    for (const [, group] of bySeq) {
      const a = group.find(g => g.isActive) || group[0];
      const c = getCapacity(a.productCodeId, a.workCenterId, a.operationId);
      if (c && c.capacity > maxCap) maxCap = c.capacity;
    }

    const wrap = el('div', 'table-wrap');
    const table = el('table', 'table cy-t');
    table.innerHTML = `<thead><tr>
      <th scope="col">${esc(t('cap.colStep'))}</th><th scope="col">${esc(t('cap.colOp'))}</th>
      <th scope="col">${esc(t('cap.colWc'))}</th><th scope="col">${esc(t('cap.colCap'))}</th>
      <th scope="col">${esc(t('cap.colCompare'))}</th></tr></thead>`;
    const tbody = el('tbody');
    for (const [seq, group] of bySeq) {
      group.sort((a, b) => (Number(b.isActive) - Number(a.isActive)) || centers.label(a.workCenterId).localeCompare(centers.label(b.workCenterId), 'tr'));
      const isBottleneck = bottleneck && bottleneck.seq === seq;
      const rep = group.find(g => g.isActive) || group[0];

      // kök adım CNC ise alt operasyonlar (1.1, 1.2) da CNC sayılır (referans görünürlük koşulu)
      const kokSeq = Math.floor(seq);
      const kokRoute = routes.find(r => r.productCodeId === SELECTED_PRODUCT && r.sequence === kokSeq);
      const kokCnc = kokRoute && (/cnc/i.test(ops.label(kokRoute.operationId)) || /cnc/i.test(centers.label(kokRoute.workCenterId)));
      const isCnc = (g) => /cnc/i.test(ops.label(g.operationId)) || /cnc/i.test(centers.label(g.workCenterId)) || (seq !== kokSeq && kokCnc);

      tbody.appendChild(stepRow(seq, group, rep, isBottleneck, isCnc(rep), maxCap, p));
      for (const g of group) if (g !== rep) tbody.appendChild(altRow(g, isCnc(g)));
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    if (canWrite) sec.appendChild(el('div', 'cy-pn-f', esc(t('cap.autoSave'))));
    return sec;
  }

  // Adımın ana satırı: aktif hat (seçim kutusu) + kapasitesi + karşılaştırma çubuğu
  function stepRow(seq, group, rep, isBottleneck, cnc, maxCap, p) {
    const cap = getCapacity(rep.productCodeId, rep.workCenterId, rep.operationId);
    const tr = el('tr', isBottleneck ? 'is-bn' : '');
    if (cap) tr.dataset.cap = String(cap.id);
    tr.appendChild(td('cy-c-step', `<span class="mono">${esc(fmtSeq(seq))}</span>`));
    const opName = esc(ops.label(rep.operationId));
    tr.appendChild(td('cy-c-op', isBottleneck
      ? `<b>${opName}</b> <span class="status-badge danger">${esc(t('cap.bottleneckBadge'))}</span>` : opName));

    // makine (aktif hat): birden çok makine varsa seçim kutusu
    const wc = td('cy-c-wc', '', t('cap.colWc'));
    if (group.length > 1 && canWrite) {
      const hasActive = group.some(g => g.isActive);
      const sel = document.createElement('select');
      sel.className = 'input cy-wsel';
      sel.setAttribute('aria-label', t('cap.activeAria', { seq: fmtSeq(seq), op: ops.label(rep.operationId) }));
      sel.innerHTML = (hasActive ? '' : `<option value="" selected disabled>${esc(t('cap.noActive'))}</option>`) +
        group.map(g => `<option value="${esc(String(g.id))}"${hasActive && g.isActive ? ' selected' : ''}>${esc(centers.label(g.workCenterId))}</option>`).join('');
      sel.addEventListener('change', () => {
        const chosen = group.find(g => String(g.id) === sel.value);
        if (chosen) setActiveWorkCenter(seq, chosen.id);
      });
      wc.appendChild(sel);
    } else {
      wc.textContent = centers.label(rep.workCenterId);
    }
    tr.appendChild(wc);
    tr.appendChild(capCell(rep, cap, cnc));

    // karşılaştırma: adım kapasitesi ÷ üründeki en yüksek adım kapasitesi (yalnız gösterim)
    const bar = td('cy-c-bar', '', t('cap.colCompare'));
    if (cap) {
      const pct = maxCap > 0 ? cap.capacity / maxCap * 100 : 0;   // hesapKatalog: capStepRel
      bar.innerHTML = progressBar(Math.max(pct, 2), { tone: isBottleneck ? 'da' : '',
        attrs: hk('capStepRel', { cap: cap.capacity, maxCap, pct: Math.round(pct), wc: centers.label(rep.workCenterId), code: p.code || '' }) }) +
        (isBottleneck ? `<span class="cell-sub r-da">${esc(t('cap.slowest'))}</span>` : '');
    } else {
      bar.innerHTML = `<span class="text-muted">${esc(t('cap.perDayPlaceholder'))}</span>`;
    }
    tr.appendChild(bar);
    return tr;
  }

  // Alternatif makine satırı: kendi kapasitesi girilir; darboğaza girmez
  function altRow(g, cnc) {
    const cap = getCapacity(g.productCodeId, g.workCenterId, g.operationId);
    const tr = el('tr', 'cy-alt');
    if (cap) tr.dataset.cap = String(cap.id);
    tr.appendChild(td('cy-c-step', ''));
    tr.appendChild(td('cy-c-op', ''));
    tr.appendChild(td('cy-c-wc', `${esc(centers.label(g.workCenterId))} <span class="status-badge neutral">${esc(t('rt.alt'))}</span>`));
    tr.appendChild(capCell(g, cap, cnc));
    tr.appendChild(td('cy-c-bar', ''));
    return tr;
  }

  // Adet/gün (dakika/adet doluysa salt okunur — hesaplanıyor) + CNC adımında dakika/adet
  function capCell(g, cap, cnc) {
    const hasMinutes = !!(cap && cap.minutes);
    const cell = td('cy-c-cap', '', t('cap.colCap'));
    const capInput = document.createElement('input');
    capInput.type = 'number';
    capInput.className = 'input mono cap-input';
    capInput.value = cap ? fmtNum(cap.capacity) : '';
    capInput.placeholder = t('cap.perDayPlaceholder');
    capInput.disabled = !canWrite || hasMinutes;
    capInput.setAttribute('aria-label', t('cap.capAria', { wc: centers.label(g.workCenterId) }));
    capInput.addEventListener('change', () => setCapacityValue(g, capInput.value));
    cell.appendChild(capInput);

    // dakika/adet — sadece CNC adımlarında
    if (cnc) {
      const o = csOzet(wh);
      const minWrap = document.createElement('div');
      minWrap.className = 'cap-min-wrap';
      const minInput = document.createElement('input');
      minInput.type = 'number';
      minInput.step = 'any';
      minInput.className = 'input mono cap-min-input';
      minInput.value = cap && cap.minutes ? fmtNum(cap.minutes) : '';
      minInput.placeholder = t('cap.minPlaceholder');
      minInput.disabled = !canWrite;
      minInput.setAttribute('aria-label', t('cap.minPlaceholder'));
      minInput.addEventListener('change', () => setCapacityDakika(g, minInput.value));
      const help = o ? t('cap.minHelp', { net: csHoursLabel(o.total) }) : t('cap.minHelpNoHours');
      minWrap.append(minInput, spanMuted(help));
      cell.appendChild(minWrap);
    }
    return cell;
  }

  // --- yazma işlemleri ---

  // Aktif hat: aynı (ürün, sıra) grubundaki TÜM rota kayıtlarında is_active güncellenir.
  async function setActiveWorkCenter(seq, routeId) {
    const group = routes.filter(r => r.productCodeId === SELECTED_PRODUCT && r.sequence === seq);
    try {
      for (const r of group) {
        const wantActive = r.id === routeId ? 1 : 0;
        if (Number(r.isActive) === wantActive) continue;   // gereksiz yazma yok
        await routesApi.update(r.id, { isActive: wantActive, updatedAt: r.updatedAt });
      }
      toast(t('cap.activeUpdated'), 'success');
      await reload();
    } catch (err) { toast(err.message, 'danger'); await reload(); }
  }

  // Kapasite (adet/gün). Boş -> kayıt silinir. Yoksa oluşturulur. Bu adımın operasyonuna yazılır.
  // Yalnız adımın KENDİ kaydı (exactCap): getCapacity'nin düştüğü operasyonsuz kayıt aynı ürün +
  // iş merkezindeki başka adımlarca da paylaşılır; onu değiştirmek/silmek o adımları da bozardı.
  // Kendi kaydı yoksa yeni kayıt açılır; boşaltmada ortak kayda dokunulmaz (dakika ile aynı).
  async function setCapacityValue(g, value) {
    const num = value.trim() === '' ? null : parseFloat(value);
    if (value.trim() !== '' && !isFinite(num)) return;
    const cap = exactCap(g.productCodeId, g.workCenterId, g.operationId);
    try {
      if (!cap) {
        if (num === null) { await reload(); return; }   // gösterilen değer ortak kayıttan: geri yaz
        await capApi.create({ productCodeId: g.productCodeId, workCenterId: g.workCenterId, operationId: g.operationId, capacityPerShift: num });
        toast(t('cap.capUpdated'), 'success');
      } else if (num === null) {
        await capApi.remove(cap.id);
        toast(t('cap.capDeleted'), 'success');
      } else {
        await capApi.update(cap.id, { capacityPerShift: num, updatedAt: cap.updatedAt });
        toast(t('cap.capUpdated'), 'success');
      }
      await reload();
    } catch (err) { toast(err.message, 'danger'); await reload(); }
  }

  // Dakika/adet. Boş -> minutes NULL (kapasite elle girilene döner). Doluysa kapasite
  // çalışma saatlerinden hesaplanıp saklanır (getCapacity okurken de canlı hesaplar).
  async function setCapacityDakika(g, value) {
    const minutes = value.trim() === '' ? null : parseFloat(value);
    if (value.trim() !== '' && !isFinite(minutes)) return;
    const cap = exactCap(g.productCodeId, g.workCenterId, g.operationId);
    const o = csOzet(wh);
    try {
      if (minutes === null) {
        if (cap) await capApi.update(cap.id, { minutes: null, updatedAt: cap.updatedAt });
      } else if (!cap) {
        const capVal = (o && o.total > 0) ? Math.floor(o.total / minutes) : 0;
        await capApi.create({ productCodeId: g.productCodeId, workCenterId: g.workCenterId, operationId: g.operationId, capacityPerShift: capVal, minutes });
      } else {
        const patch = { minutes, updatedAt: cap.updatedAt };
        if (o && o.total > 0) patch.capacityPerShift = Math.floor(o.total / minutes);
        await capApi.update(cap.id, patch);
      }
      toast(t('cap.minUpdated'), 'success');
      await reload();
    } catch (err) { toast(err.message, 'danger'); await reload(); }
  }

  async function deleteOrphan(capId) {
    const c = caps.find(x => x.id === capId);
    const name = c ? `${products.label(c.productCodeId)} · ${centers.label(c.workCenterId)}` : '#' + capId;
    const ok = await confirmDialog({ title: t('cap.deleteTitle'), body: t('cap.deleteBody', { name }), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await capApi.remove(capId); toast(t('cap.deleted'), 'success'); await reload(); }
    catch (err) { toast(err.message, 'danger'); }
  }

  async function reload() {
    caps = (await capApi.listAll()).data;
    routes = (await routesApi.listAll()).data;
    render();
  }
}

// --- modül düzeyi saf yardımcılar ---
// (groupBySeq artık core/bottleneck.js'ten; getCapacity/productBottleneck/computeDataWarnings de.)

// Çalışma saati özeti: günlük net dakika (referans csOzet). "HH:MM" -> dakika.
function toMin(hhmm) {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  return (isFinite(h) && isFinite(m)) ? h * 60 + m : null;
}
function csOzet(wh) {
  if (!wh) return null;
  const seg = (start, end, bs, be) => {
    const s = toMin(start), e = toMin(end);
    if (s == null || e == null) return 0;
    let net = e - s;
    const b1 = toMin(bs), b2 = toMin(be);
    if (b1 != null && b2 != null) net -= (b2 - b1);
    return Math.max(0, net);
  };
  const morning = seg(wh.morningStart, wh.morningEnd, wh.morningBreakStart, wh.morningBreakEnd);
  const afternoon = seg(wh.afternoonStart, wh.afternoonEnd, wh.afternoonBreakStart, wh.afternoonBreakEnd);
  return { morning, afternoon, total: morning + afternoon };
}
function csHoursLabel(dakika) {
  const s = Math.floor(dakika / 60), d = Math.round(dakika % 60);
  return t('fmt.hr', { n: s }) + (d ? ' ' + t('fmt.min', { n: d }) : '');
}

// Sıra gösterimi: tam sayı -> "1", ondalık -> "1.1".
function fmtSeq(n) { return String(Math.round(Number(n) * 10) / 10); }
// Miktar: gereksiz ondalık sıfırları at (204.000 -> 204, 2.5 -> 2.5).
function fmtNum(n) { return String(Math.round(Number(n) * 1000) / 1000); }
// tr-TR: binlik ayırıcı nokta, ondalık virgül (miktarlar için)
function fmtTr(n) { return Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 3 }); }

function spanMuted(text) {
  const s = document.createElement('span');
  s.className = 'text-muted';
  s.textContent = text;
  return s;
}
function btn(label, kind, on) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${kind} btn-sm`;
  b.textContent = label;
  b.addEventListener('click', on);
  return b;
}
function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
// Tablo hücresi; label: telefondaki kart görünümünde alan adı (CSS ::before)
function td(cls, html, label) {
  const c = el('td', cls, html);
  if (label) c.dataset.label = label;
  return c;
}
function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
