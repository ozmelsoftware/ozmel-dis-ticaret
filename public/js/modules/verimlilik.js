// Verimlilik — yeni tasarım (Claude Design, ekran 9; docs/yeni-tasarim-brief.md). Plan hedefi
// (machine_plans) ile Üretim Girişi'nden kaydedilen gerçekleşenin (production) İŞ EMRİ bazında
// karşılaştırması. Tek soruya odaklı, salt okunur: planladığımızı üretebildik mi?
//
// Yalnızca work_order_id DOLU plan satırları girer — "plansız ürün" planları hariç.
// Eşleştirme (tarih, iş emri) üzerinden: gerçekleşen = o (date, workOrderId) için
// production.actualQuantity toplamı; duruş = downtimeMinutes toplamı (mola düşülmüş).
// Satır (ya da telefonda kart) tıklanınca iş emri #work-orders?id= ile açılır.
//
// Görünüm: özet cümlesi, gösterge şeridi, tablo en geride olan üstte. compute() yeni tasarımda
// DEĞİŞMEDİ; "giriş yok" / "bekliyor" ayrımı ayrı bir sayımdır (hesap değil).
//
// Veri istemcide türetilir (listAll — yeni BE ucu yok). Dönem şeridi / renk eşiği /
// gösterge şeridi core/report.js'ten paylaşılır (Üretim Raporu ile ortak). i18n: bindLang
// ile dil değişince VERİ ÇEKMEDEN yeniden çizilir; makine/ürün adları sunucudan
// geldiği gibi basılır.

import { resource, request } from '../core/api.js';
import { errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { downtimeMinutes } from '../core/capacity.js';
import { fmtTr, fmtDuration, fmtDateTR, fmtPct } from '../core/format.js';
import { createPeriodStrip, thresholdClass, kpiStrip, fmtISO } from '../core/report.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, summaryBox, howBox, mobileCards } from '../core/ui.js';

const TARGET_THRESHOLD = 90;   // hedefEsigi: ≥eşik success, ≥eşik−20 warning, altı danger

// Dönem durumu oturum boyu modül düzeyinde (modüle dönünce korunur).
const period = createPeriodStrip('gunluk');
// thresholdClass sonucu → renk sınıfı / rozet tonu / durum sözcüğü
const TONE = { success: 'ok', warning: 'wa', danger: 'da' };
const BADGE = { success: 'success', warning: 'warn', danger: 'danger' };
const WORD = { success: 'vr.stOk', warning: 'vr.stBehind', danger: 'vr.stFar' };

export async function viewVerimlilik(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let centers, products, operations, workOrders, plans, production, wh;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [centers, products, operations, workOrders, plans, production, wh] = await Promise.all([
      loadLookup('work-centers', mapNamed),
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      d('work-orders'), d('machine-plans'), d('production'),
      request('/working-hours').then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewVerimlilik(container) }));
    return;
  }
  const woById = new Map(workOrders.map(w => [w.id, w]));

  render();
  bindLang(container, render);

  function compute(dates) {
    const dateSet = new Set(dates);

    // (tarih|iş emri) → gerçekleşen + duruş toplamı. Eşleştirme iş merkezi değil,
    // İŞ EMRİ üzerinden — aynı makinede gün içinde iş emri değişebilir.
    const prodByKey = new Map();
    for (const p of production) {
      if (p.workOrderId == null || !dateSet.has(p.date)) continue;
      const key = p.date + '|' + p.workOrderId;
      const v = prodByKey.get(key) || { actual: 0, downtime: 0 };
      v.actual += Number(p.actualQuantity) || 0;
      v.downtime += downtimeMinutes(p.downtimeStart, p.downtimeEnd, wh);
      prodByKey.set(key, v);
    }

    // Satır birimi: work_order_id DOLU plan kayıtları.
    const rows = plans
      .filter(p => p.workOrderId != null && dateSet.has(p.date))
      .map(p => {
        const wo = woById.get(p.workOrderId) || {};
        const m = prodByKey.get(p.date + '|' + p.workOrderId) || { actual: 0, downtime: 0 };
        const planned = Number(p.targetQuantity) || 0;
        return {
          date: p.date,
          wcId: p.workCenterId ?? wo.workCenterId ?? null,
          productCodeId: p.productCodeId ?? wo.productCodeId ?? null,
          woNo: [wo.woNo, wo.splitLabel].filter(Boolean).join(' · ') || ('#' + p.workOrderId),
          workOrderId: p.workOrderId,
          planned, actual: m.actual, downtime: m.downtime,
          pct: planned > 0 ? Math.round(m.actual / planned * 100) : null,   // hesapKatalog: dayPlanPct
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date)
        || centers.label(a.wcId).localeCompare(centers.label(b.wcId), 'tr'));

    const totalPlan = rows.reduce((s, r) => s + r.planned, 0);
    const totalActual = rows.reduce((s, r) => s + r.actual, 0);
    const totalDowntime = rows.reduce((s, r) => s + r.downtime, 0);
    const overallPct = totalPlan > 0 ? Math.round(totalActual / totalPlan * 100) : null;   // hesapKatalog: periodPlanPct

    return { rows, totalPlan, totalActual, totalDowntime, overallPct };
  }

  // (tarih|iş emri) anahtarlarından kaydı olanlar — "giriş yok" ayrımı için (hesap değil).
  function enteredKeys(dates) {
    const dateSet = new Set(dates);
    const s = new Set();
    for (const p of production) if (p.workOrderId != null && dateSet.has(p.date)) s.add(p.date + '|' + p.workOrderId);
    return s;
  }

  function render() {
    const dates = period.dates();
    const d = compute(dates);
    const todayISO = fmtISO(new Date());
    const entered = enteredKeys(dates);
    const multi = dates.length > 1;

    // Satır durumu: bekliyor (gelecek gün) · giriş yok · eşiğe göre ton
    const rows = d.rows.map(r => {
      const future = r.date > todayISO;
      const noEntry = !future && !entered.has(r.date + '|' + r.workOrderId);
      const cls = future || noEntry || r.pct === null ? null : thresholdClass(r.pct, TARGET_THRESHOLD);
      return { ...r, future, noEntry, cls };
    });
    const rank = (r) => r.future ? 3 : r.noEntry ? 0 : r.pct === null ? 2 : 1;
    rows.sort((a, b) => rank(a) - rank(b) || (a.pct ?? 0) - (b.pct ?? 0) || a.date.localeCompare(b.date)
      || centers.label(a.wcId).localeCompare(centers.label(b.wcId), 'tr'));

    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.verimlilik'), desc: t('vr.desc') }));
    container.insertAdjacentHTML('beforeend', period.barHTML(dates));
    period.bind(container, render);

    if (!rows.length) {
      container.appendChild(emptyState({ title: t('vr.emptyTitle'), message: t('vr.emptyBody', { period: period.title(dates) }) }));
      return;
    }

    const ongoing = dates.includes(todayISO);
    container.appendChild(summaryBox(sentence(d, rows, ongoing), { label: sumLabel(dates, ongoing) }));

    const oc = thresholdClass(d.overallPct, TARGET_THRESHOLD);
    container.insertAdjacentHTML('beforeend', kpiStrip([
      { label: t('vr.kpiPlanned'), value: fmtTr(d.totalPlan, '0'), detail: t('vr.kpiPlannedFoot', { n: fmtTr(d.rows.length, '0') }) },
      { label: t('vr.kpiActual'), value: fmtTr(d.totalActual, '0'), detail: t('vr.kpiActualFoot') },
      { label: t('vr.kpiOverall'), value: d.overallPct !== null ? fmtPct(d.overallPct) : '—', tone: TONE[oc] || '', detail: t('vr.kpiThreshold', { n: TARGET_THRESHOLD }),
        attrs: d.overallPct !== null ? hk('periodPlanPct', { actual: d.totalActual, target: d.totalPlan, pct: d.overallPct, n: d.rows.length, from: dates[0], to: dates[dates.length - 1] }) : '' },
      { label: t('vr.kpiDowntime'), value: fmtDuration(d.totalDowntime), detail: d.totalDowntime > 0 ? t('vr.downtimeYes') : t('vr.downtimeNo') },
    ]));

    const sec = document.createElement('section');
    sec.className = 'ur-sec has-cards';
    sec.innerHTML = `<div class="ur-sec-h"><h3>${esc(t('vr.tableTitle'))}</h3><span>${esc(t('vr.tableSub'))}</span></div>
      <div class="table-wrap"><table class="table ur-table vr-table">
        <thead><tr>
          <th scope="col">${esc(t('vr.colWo'))}</th>
          <th scope="col">${esc(t('ur.colMachine'))}</th>
          <th scope="col" class="num">${esc(t('ur.colPlan'))}</th>
          <th scope="col" class="num">${esc(t('ur.colActual'))}</th>
          <th scope="col">${esc(t('vr.colPct'))}</th>
          <th scope="col" class="num">${esc(t('ur.colDowntimeCol'))}</th>
        </tr></thead>
        <tbody>${rows.map(r => `<tr class="vr-row" data-wo="${esc(r.workOrderId)}" tabindex="0">
          <td>${woHtml(r, multi)}</td>
          <td>${esc(centers.label(r.wcId))}</td>
          <td class="num"><span class="mono">${esc(fmtTr(r.planned))}</span></td>
          <td class="num">${actualHtml(r)}</td>
          <td${pctAttrs(r)}>${statusHtml(r)}</td>
          <td class="num">${downHtml(r)}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
    sec.appendChild(mobileCards(rows, {
      rowId: (r) => r.workOrderId,
      title: (r) => `<span class="mono"><b>${esc(products.byId.get(r.productCodeId)?.code || '—')}</b></span>${opName(r) ? ' · ' + esc(opName(r)) : ''}`,
      sub: (r) => `<span class="mono">${esc(woSub(r, multi))}</span>`,
      fields: [
        { label: () => t('ur.colMachine'), html: (r) => esc(centers.label(r.wcId)), wide: true },
        { label: () => t('ur.colPlan'), html: (r) => `<span class="mono">${esc(fmtTr(r.planned))}</span>` },
        { label: () => t('ur.colActual'), html: actualHtml },
        { label: () => t('vr.colPct'), html: statusHtml },
        { label: () => t('ur.colDowntimeCol'), html: downHtml },
      ],
      onOpen: (r) => { location.hash = `#work-orders?id=${r.workOrderId}`; },
    }));
    container.appendChild(sec);

    container.appendChild(howBox([
      `<span class="status-badge success">${esc(t('vr.stOk'))}</span> ${esc(t('vr.howOk'))} · <span class="status-badge warn">${esc(t('vr.stBehind'))}</span> ${esc(t('vr.howBehind'))} · <span class="status-badge danger">${esc(t('vr.stFar'))}</span> ${esc(t('vr.howFar'))} · <span class="status-badge neutral">${esc(t('vr.stNoEntry'))}</span> ${esc(t('vr.howNoEntry'))}`,
      `<b>${esc(t('vr.howPlanT'))}</b> ${esc(t('vr.howPlan'))}`,
    ], { title: t('ur.howTitle') }));

    sec.querySelectorAll('.vr-row').forEach(tr => {
      const open = () => { location.hash = `#work-orders?id=${tr.dataset.wo}`; };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); open(); } });
    });
  }

  function sumLabel(dates, ongoing) {
    const m = period.mod;
    const base = m === 'gunluk' ? (ongoing ? t('ur.sumToday') : t('ur.sumDay', { date: fmtDateTR(dates[0]) }))
      : m === 'haftalik' ? t('ur.sumWeek') : t('ur.sumMonth');
    return ongoing ? t('ur.sumSoFar', { l: base }) : base;
  }

  // Özet cümlesi — bugünkü sayılar; parametreler kaçırılır, sözlük metni güvenilir.
  function sentence(d, rows, ongoing) {
    const b = (s, cls = '') => `<b${cls ? ` class="${cls}"` : ''}>${esc(s)}</b>`;
    const parts = [t('vr.sumPlan', { n: esc(fmtTr(d.rows.length, '0')), plan: b(t('ur.qty', { n: fmtTr(d.totalPlan, '0') })), actual: b(fmtTr(d.totalActual, '0')) })];
    if (d.overallPct !== null) {
      const c = thresholdClass(d.overallPct, TARGET_THRESHOLD);
      parts.push(t(c === 'success' ? 'vr.sumPctOk' : 'vr.sumPctLow', { pct: b(fmtPct(d.overallPct), 'r-' + TONE[c]), n: TARGET_THRESHOLD }));
    }
    const ok = rows.filter(r => r.cls === 'success').length;
    const behind = rows.filter(r => r.cls === 'warning' || r.cls === 'danger').length;
    const none = rows.filter(r => r.noEntry).length;
    const cnt = [];
    if (ok) cnt.push(esc(t('vr.sumOk', { n: ok })));
    if (behind) cnt.push(b(t('vr.sumBehind', { n: behind })));
    if (none) cnt.push(b(t('vr.sumNone', { n: none }), 'r-wa'));
    if (cnt.length) parts.push(cnt.join(', ') + '.');
    if (ongoing) parts.push(esc(t(period.mod === 'gunluk' ? 'ur.sumOngoingDay' : 'ur.sumOngoing')));
    return parts.join(' ');
  }

  function opName(r) { const op = woById.get(r.workOrderId)?.operationId; return op != null ? operations.label(op) : ''; }
  function woSub(r, multi) { return 'İE-' + r.woNo + (multi ? ' · ' + fmtDateTR(r.date).slice(0, 5) : ''); }
  function woHtml(r, multi) {
    return `<span class="mono"><b>${esc(products.byId.get(r.productCodeId)?.code || '—')}</b></span>${opName(r) ? ' · ' + esc(opName(r)) : ''}<span class="cell-sub mono">${esc(woSub(r, multi))}</span>`;
  }
  function actualHtml(r) { return r.future || r.noEntry ? '<span class="text-muted">—</span>' : `<span class="mono">${esc(fmtTr(r.actual))}</span>`; }
  function downHtml(r) { return r.downtime > 0 ? `<span class="mono">${esc(fmtDuration(r.downtime))}</span>` : '<span class="text-muted">—</span>'; }
  function statusHtml(r) {
    if (r.future) return `<span class="status-badge neutral">${esc(t('vr.stWait'))}</span>`;
    if (r.noEntry) return `<span class="status-badge neutral">${esc(t('vr.stNoEntry'))}</span>`;
    if (r.pct === null) return '<span class="text-muted">—</span>';
    return `<span class="status-badge ${BADGE[r.cls]}">${esc(fmtPct(r.pct))}${r.cls === 'success' ? '' : ' · ' + esc(t(WORD[r.cls]).toLocaleLowerCase('tr'))}</span>`;
  }
  function pctAttrs(r) { return !r.future && !r.noEntry && r.pct !== null ? hk('dayPlanPct', { actual: r.actual, target: r.planned, pct: r.pct, date: r.date, label: r.woNo }) : ''; }
}
