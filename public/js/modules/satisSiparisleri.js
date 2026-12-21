// Satış Siparişleri — v2 modülü (yeni ekran). Tasarım: Satis-Siparisleri-v2.dc.html.
// Referans: v78 viewSatisSiparisleri. Aynı `orders` tablosunu source='satis' görünümüyle
// okur (Üretim Siparişleri ekranıyla aynı kayıtlar, farklı odak). Migration yok.
//
// Durum rozeti + özet + rapor gövdesi ORTAK modülden (_orderReport.js, referans orderStats/
// orderStatusBadge/siparisRaporIcerigi). Rozet: Tamamlandı/İptal sipariş durumundan, Gecikme
// Riski/Kapasite Yetersiz hesaplanır. İlerleme yalnız SON rota adımından — bir sipariş beş
// operasyondan geçse de müşteriye giden bitmiş ürün son adımdan çıkar.
//
// Sıralanabilir tablo (kolon başlığı) + arama + durum filtreleri + Rapor modalı + drawer.
// i18n: dil değişince VERİ ÇEKMEDEN yeniden çizilir (veri closure'da).
//
// 24 Kasım referansı (docs/referans-2026-11-24-brief.md): iki sekme — Güncel (sevk edilmemiş)
// ve Sevk Edilenler. "Sevk Et" sevk tarihi + notu yazar, durumu 'Tamamlandı' yapar (projeksiyon,
// stok ihtiyacı, panolar artık açık saymaz). "Sevki Geri Al" ikisini temizler, durum 'Üretimde'
// (referans 'Aktif' yazar; Order::STATUSES'te yok — migration 030 eşlemesi).
//
// 9 Aralık referansı (docs/referans-2026-12-14-brief.md): iki sekmede de "Sil". Onay penceresi
// birlikte silinecekleri sayar (iş emri, üretim kaydı, kalite ölçümü) ve bağlantısı kalkacakları
// söyler (makine planı, satınalma isteği). Üretimi girilmiş siparişte ayrıca uyarı: geçmiş
// rakamlar değişir, tamamlandıysa Sevk Et önerilir. Silme BE'de tek transaction (OrderRepository).
// Üretim Siparişleri ekranındaki "iş emri varsa silme" engeli bilerek DEĞİŞMEDİ.

import { resource, request, ValidationError, ConflictError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { startOfDay, fmtISO, parseISO } from '../core/report.js';
import { createCapacityHelpers } from '../core/bottleneck.js';
import { orderSummary, orderStatus, orderReportBody, uretimBittiMi, sevkEdildiMi } from './_orderReport.js';
import { hk } from '../core/hesapKutusu.js';

const api = resource('orders');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

// [alan, i18n başlık, genişlik, hiza] — sıralama alan adına göre; 'durum' yüzdeye göre.
const COLUMNS = [
  ['salesOrderNo', 'ss.colSalesNo', '150px', 'left'],
  ['orderNo', 'ss.colOrderNo', '150px', 'left'],
  ['customer', 'ss.colCustomer', '200px', 'left'],
  ['productCodeId', 'ss.colProduct', '200px', 'left'],
  ['targetQuantity', 'ss.colQty', '100px', 'right'],
  ['startDate', 'ss.colOrderDate', '140px', 'left'],
  ['requestedDeliveryDate', 'ss.colDue', '150px', 'left'],
  ['durum', 'ss.colStatus', '200px', 'left'],
];
// 'Tamamlandı' filtresi yok: tamamlanan (sevk edilen) siparişler "Sevk Edilenler" sekmesinde.
const FILTERS = [['hepsi', 'ss.fAll'], ['bekleyen', 'ss.fWaiting'], ['geride', 'ss.fRisk']];
const SEARCH_FIELDS = ['salesOrderNo', 'orderNo', 'customer', 'note', 'shippingNote'];
// Sekme oturum boyu korunur (modüle dönünce aynı kalır) — referans SATIS_SIP_SEKME.
const SS = { tab: 'guncel' };

export async function viewSatisSiparisleri(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, ops, centers, orders, workOrders, production, routes, caps, wh, plans, statuses;
  try {
    let allOrders;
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

  let search = '';
  let filter = 'hepsi';
  // Varsayılan sıra: istenen teslim, en yakın üstte (referans 24 Kasım).
  let sortKey = 'requestedDeliveryDate';
  let sortDir = 1;
  let reportId = null;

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

  function visible() {
    const rows = currentOf(searched()).filter(o => {
      // Filtreler rozetlere eşlenir: İş Emri Bekliyor / Gecikme Riski.
      if (filter === 'bekleyen') return !(woByOrder.get(o.id) || []).length;
      if (filter === 'geride') { const z = summary(o); return z.isEmriVar && z.riskli; }
      return true;
    });
    const val = (o) => {
      if (sortKey === 'targetQuantity') return Number(o.targetQuantity) || 0;
      if (sortKey === 'durum') return summary(o).pct;
      if (sortKey === 'productCodeId') return products.byId.get(o.productCodeId)?.code || '';
      return o[sortKey] || '';
    };
    return rows.sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === 'number' && typeof vb === 'number') return sortDir * (va - vb);
      return sortDir * String(va).localeCompare(String(vb), 'tr', { numeric: true });
    });
  }

  render();
  bindLang(container, render);

  function render() {
    const guncel = SS.tab === 'guncel';
    container.innerHTML = `
      <div class="module-head">
        <div>
          <h2>${esc(t('menu.satis-siparisleri'))}</h2>
          <div class="text-muted" style="font-size:13.5px; margin-top:6px;">${esc(t('ss.subtitle'))}</div>
        </div>
        <button class="btn btn-primary" id="ss-new"${canWrite ? '' : ` disabled title="${esc(t('common.readonlyHint'))}"`}>${esc(t('ss.new'))}</button>
      </div>
      <div class="panel"><div class="panel-body ss-tabs">
        <button class="btn ${guncel ? 'btn-primary' : 'btn-ghost'}" data-tab="guncel">${esc(t('ss.tabCurrent'))} (<span id="ss-n-guncel"></span>)</button>
        <button class="btn ${guncel ? 'btn-ghost' : 'btn-primary'}" data-tab="sevk">${esc(t('ss.tabShipped'))} (<span id="ss-n-sevk"></span>)</button>
        <span class="ss-tabs-hint">${esc(t(guncel ? 'ss.tabCurrentHint' : 'ss.tabShippedHint'))}</span>
      </div></div>
      <div class="toolbar" style="align-items:center; gap:12px; flex-wrap:wrap;">
        <div class="search"><input class="input" type="search" id="ss-search" placeholder="${esc(t('ss.searchPlaceholder'))}" value="${esc(search)}"></div>
        ${guncel ? `<div class="ss-filters">
          ${FILTERS.map(([id, lbl]) => `<button type="button" class="ss-filter${id === filter ? ' on' : ''}" data-f="${id}">${esc(t(lbl))}</button>`).join('')}
        </div>` : ''}
        <span class="mono text-muted" id="ss-count" style="font-size:12px; margin-left:auto;"></span>
      </div>
      <div id="ss-table"></div>
      ${guncel ? `<div class="ss-foot text-muted">${esc(t('ss.footNote'))}</div>` : ''}`;

    const inp = container.querySelector('#ss-search');
    inp.addEventListener('input', () => { search = inp.value; paint(); });
    container.querySelector('#ss-new').addEventListener('click', () => { if (canWrite) openForm(null); });
    container.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { SS.tab = b.dataset.tab; render(); }));
    // Filtre değişince TAM yeniden çiz — düğmelerin .on sınıfı da tazelensin (arama değeri korunur).
    container.querySelectorAll('.ss-filter').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));
    paint();
  }

  function paint() {
    const all = searched();
    container.querySelector('#ss-n-guncel').textContent = currentOf(all).length;
    container.querySelector('#ss-n-sevk').textContent = all.length - currentOf(all).length;
    if (SS.tab === 'sevk') { paintShipped(); return; }

    const list = visible();
    const tabTotal = currentOf(orders).length;
    container.querySelector('#ss-count').textContent = t('ss.counter', { shown: list.length, total: tabTotal });

    const arrow = (k) => sortKey === k ? (sortDir === 1 ? ' ↑' : ' ↓') : '';
    const head = COLUMNS.map(([key, lbl, w, al]) =>
      `<th class="ss-th${sortKey === key ? ' on' : ''}" data-key="${key}" style="width:${w}; text-align:${al};">${esc(t(lbl))}${arrow(key)}</th>`).join('')
      + '<th class="ss-th-actions"></th>';

    const rows = list.map(o => {
      const z = summary(o);
      // Üretim bitti (her adım hedefinde) → sevke hazır rozeti, "Sevk Et" birincil (referans).
      const hazir = z.isEmriVar && uretimBittiMi(o, ctx);
      const st = hazir ? { text: t('ss.stReady'), cls: 'success' } : orderStatus(o, z);
      const p = products.byId.get(o.productCodeId) || {};
      const overdue = !z.doneByProduction && z.due && z.due < today;
      return `
        <tr>
          <td class="mono ss-strong">${esc(o.salesOrderNo || t('common.dash'))}</td>
          <td class="mono text-muted">${esc(o.orderNo || t('common.dash'))}</td>
          <td>${esc(o.customer || t('common.dash'))}</td>
          <td><div class="mono">${esc(p.code || ('#' + o.productCodeId))}</div><div class="ss-sub">${esc(p.name || '')}</div></td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(o.targetQuantity))}</td>
          <td class="mono">${esc(o.startDate ? fmtDateTR(o.startDate) : t('common.dash'))}</td>
          <td class="mono"${overdue ? ' style="color:var(--color-danger);"' : ''}>${esc(o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : t('common.dash'))}</td>
          <td>
            <span class="ss-badge ss-badge-${st.cls}">${esc(st.text)}</span>
            <div class="ss-prog"${z.isEmriVar ? hk('orderLastStepPct', { uretilen: z.uretilen, hedef: z.hedef, pct: z.pct, n: z.lastWos.length, orderNo: o.orderNo || '' }) : ''}><span class="ss-prog-bar"><i style="width:${z.isEmriVar ? Math.min(z.pct, 100) : 0}%; background:${badgeColor(st.cls)};"></i></span><span class="mono ss-prog-pct">${z.isEmriVar ? '%' + z.pct : t('common.dash')}</span></div>
          </td>
          <td class="ss-c-actions">
            <div class="ss-acts">
              <button class="btn btn-primary btn-sm" data-report="${o.id}">${esc(t('ss.report'))}</button>
              <button class="btn btn-ghost btn-sm" data-goprod="${o.id}">${esc(t('ss.goProd'))}</button>
              ${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${o.id}">${esc(t('action.edit'))}</button>` : ''}
              ${canWrite ? `<button class="btn ${hazir ? 'btn-primary' : 'btn-ghost'} btn-sm" data-ship="${o.id}">${esc(t('ss.ship'))}</button>` : ''}
              ${canWrite ? `<button class="btn btn-danger btn-sm" data-del="${o.id}">${esc(t('action.delete'))}</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    container.querySelector('#ss-table').innerHTML = `
      <div class="ss-tablewrap">
        <table class="ss-table">
          <thead><tr>${head}</tr></thead>
          <tbody>${list.length ? rows : `<tr><td colspan="${COLUMNS.length + 1}" class="ss-empty">${esc(t(tabTotal ? 'ss.empty' : 'ss.emptyCurrent'))}</td></tr>`}</tbody>
        </table>
      </div>`;

    container.querySelectorAll('.ss-th').forEach(th => th.addEventListener('click', () => {
      const k = th.dataset.key;
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
      paint();
    }));
    container.querySelectorAll('[data-report]').forEach(b => b.addEventListener('click', () => openReport(Number(b.dataset.report))));
    container.querySelectorAll('[data-goprod]').forEach(b => b.addEventListener('click', () => { location.hash = `#orders?id=${b.dataset.goprod}`; }));
    if (canWrite) container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => {
      const o = orders.find(x => x.id === Number(b.dataset.edit)); if (o) openForm(o);
    }));
    if (canWrite) container.querySelectorAll('[data-ship]').forEach(b => b.addEventListener('click', () => {
      const o = orders.find(x => x.id === Number(b.dataset.ship)); if (o) openShip(o);
    }));
    bindDelete();
  }

  // --- Sevk Edilenler sekmesi --- (referans: en son sevk edilen üstte; sıralama başlığı yok)
  function paintShipped() {
    const list = shippedOf(searched());
    const tabTotal = orders.length - currentOf(orders).length;
    container.querySelector('#ss-count').textContent = t('ss.counter', { shown: list.length, total: tabTotal });
    const dash = t('common.dash');
    const head = ['ss.colSalesNo', 'ss.colOrderNo', 'ss.colCustomer', 'ss.colProduct', 'ss.colShipQty', 'ss.colDue',
      'ss.colShipDate', 'ss.colDelivery', 'ss.colNote'].map(k => `<th>${esc(t(k))}</th>`).join('') + '<th class="ss-th-actions"></th>';

    const rows = list.map(o => {
      const p = products.byId.get(o.productCodeId) || {};
      // Teslim durumu: sevk tarihi − istenen teslim (gün). İkisinden biri yoksa —.
      const fark = (o.shippedAt && o.requestedDeliveryDate)
        ? Math.round((parseISO(o.shippedAt) - parseISO(o.requestedDeliveryDate)) / 86400000) : null;
      const teslim = fark === null ? `<span class="text-muted">${esc(dash)}</span>`
        : fark > 0 ? `<span class="ss-badge ss-badge-danger">${esc(t('ss.daysLate', { n: fark }))}</span>`
          : `<span class="ss-badge ss-badge-success">${esc(t('ss.stOnTime'))}</span>`;
      return `
        <tr>
          <td class="mono ss-strong">${esc(o.salesOrderNo || dash)}</td>
          <td class="mono text-muted">${esc(o.orderNo || dash)}</td>
          <td>${esc(o.customer || dash)}</td>
          <td><div class="mono">${esc(p.code || ('#' + o.productCodeId))}</div><div class="ss-sub">${esc(p.name || '')}</div></td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(o.targetQuantity))}</td>
          <td class="mono">${esc(o.requestedDeliveryDate ? fmtDateTR(o.requestedDeliveryDate) : dash)}</td>
          <td class="mono">${esc(o.shippedAt ? fmtDateTR(o.shippedAt) : dash)}</td>
          <td>${teslim}</td>
          <td class="ss-note">${esc(o.shippingNote || '')}</td>
          <td class="ss-c-actions">
            <div class="ss-acts">
              <button class="btn btn-ghost btn-sm" data-report="${o.id}">${esc(t('ss.report'))}</button>
              ${canWrite ? `<button class="btn btn-ghost btn-sm" data-unship="${o.id}">${esc(t('ss.unship'))}</button>` : ''}
              ${canWrite ? `<button class="btn btn-danger btn-sm" data-del="${o.id}">${esc(t('action.delete'))}</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    container.querySelector('#ss-table').innerHTML = `
      <div class="ss-tablewrap">
        <table class="ss-table">
          <thead><tr>${head}</tr></thead>
          <tbody>${list.length ? rows : `<tr><td colspan="10" class="ss-empty">${esc(t(tabTotal ? 'ss.empty' : 'ss.emptyShipped'))}</td></tr>`}</tbody>
        </table>
      </div>`;

    container.querySelectorAll('[data-report]').forEach(b => b.addEventListener('click', () => openReport(Number(b.dataset.report))));
    if (canWrite) container.querySelectorAll('[data-unship]').forEach(b => b.addEventListener('click', () => {
      const o = orders.find(x => x.id === Number(b.dataset.unship)); if (o) unship(o);
    }));
    bindDelete();
  }

  function bindDelete() {
    if (!canWrite) return;
    container.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const o = orders.find(x => x.id === Number(b.dataset.del)); if (o) removeOrder(o, b);
    }));
  }

  async function reload() {
    orders = (await api.listAll()).data.filter(o => o.source === 'satis');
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

  // --- Rapor modalı --- (gövde ortak modülden: orderReportBody)
  function openReport(id) {
    reportId = id;
    const o = orders.find(x => x.id === id); if (!o) return;
    const z = summary(o);

    const overlay = document.createElement('div');
    overlay.className = 'ss-modal-backdrop';
    overlay.innerHTML = `
      <div class="ss-modal" role="dialog" aria-modal="true">
        <div class="ss-modal-head">
          <span class="ss-modal-title">${esc(t('ss.reportTitle', { no: o.orderNo || o.salesOrderNo || '' }))}</span>
          <button class="btn btn-ghost" id="ss-r-x">×</button>
        </div>
        <div class="ss-modal-body">${orderReportBody(o, z, ctx)}</div>
        <div class="ss-modal-foot"><button class="btn btn-secondary" id="ss-r-close">${esc(t('action.close'))}</button></div>
      </div>`;
    container.appendChild(overlay);
    const close = () => { overlay.remove(); reportId = null; };
    overlay.querySelector('#ss-r-x').addEventListener('click', close);
    overlay.querySelector('#ss-r-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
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
    for (const o of orders) {
      const m = String(o.orderNo || '').match(new RegExp('^SP-' + year + '-(\\d+)$'));
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return `SP-${year}-${String(max + 1).padStart(4, '0')}`;
  }
}

function badgeColor(cls) {
  return cls === 'success' ? 'var(--color-success)' : cls === 'danger' ? 'var(--color-danger)'
    : cls === 'warning' ? 'var(--color-warning)' : cls === 'neutral' ? 'var(--color-neutral-400)'
    : 'var(--color-accent-500)';
}
