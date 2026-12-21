// Üretim Raporu — yeni tasarım (Claude Design, ekran 7; docs/yeni-tasarim-brief.md).
// İlk sürüm: v78 viewUretimRaporu. Salt okunur: dönem (günlük/haftalık/aylık) seçilir; özet
// cümlesi, 4 gösterge, uyarı satırları, makine tablosu (en geride olan üstte). Duruş nedenleri,
// ürün bazında ve gün gün tablolar altta katlanır kutularda.
//
// Veri istemcide türetilir (listAll — yeni BE ucu yok): production + machine_plans +
// work_orders + work_centers + product_codes + downtime_reasons + working_hours.
// Plan hedefi machine_plans'tan, gerçekleşen production.actualQuantity'den; eşleştirme
// (tarih, iş merkezi) üzerinden (production → work_order → work_center). compute() hesapları
// yeni tasarımda DEĞİŞMEDİ (makine satırına yalnız wcId eklendi).
//
// i18n: özel görünüm — bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir
// (dönem/mod closure'da korunur). Makine/ürün/neden adları sunucudan geldiği gibi basılır.

import { resource, request } from '../core/api.js';
import { errorState, esc } from '../core/states.js';
import { toast } from '../core/toast.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { downtimeMinutes } from '../core/capacity.js';
import { fmtTr, fmtDuration, fmtDateTR, fmtPct } from '../core/format.js';
import { createPeriodStrip, thresholdClass, kpiStrip, DAY_NAMES, fmtISO } from '../core/report.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, summaryBox, alertRow, howBox, mobileCards, progressBar } from '../core/ui.js';

const TARGET_THRESHOLD = 90;   // hedefEsigi: ≥eşik success, ≥eşik−20 warning, altı danger

// Dönem durumu oturum boyu modül düzeyinde (modüle dönünce korunur).
const period = createPeriodStrip('gunluk');
// Alttaki katlanır tabloların açık/kapalı durumu (dönem değişince korunur).
const OPEN = new Set();
// thresholdClass sonucu → renk sınıfı / rozet tonu / çubuk tonu
const TONE = { success: 'ok', warning: 'wa', danger: 'da' };
const BADGE = { success: 'success', warning: 'warn', danger: 'danger' };

export async function viewUretimRaporu(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let centers, products, reasons, workOrders, plans, production, wh;
  // Hesap kutusu için seçili dönem: render() günceller, tablolar kullanır. İlk render()
  // çağrısından ÖNCE tanımlı olmalı (TDZ — docs/CLAUDE.md "Sık yapılan hatalar" 1).
  let hkAralik = {};
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [centers, products, reasons, workOrders, plans, production, wh] = await Promise.all([
      loadLookup('work-centers', mapNamed),
      loadLookup('product-codes', mapProduct),
      loadLookup('downtime-reasons', mapNamed),
      d('work-orders'), d('machine-plans'), d('production'),
      request('/working-hours').then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewUretimRaporu(container) }));
    return;
  }
  const woById = new Map(workOrders.map(w => [w.id, w]));

  render();
  bindLang(container, render);

  function compute(dates) {
    const dateSet = new Set(dates);
    const recs = production.filter(p => dateSet.has(p.date)).map(p => {
      const wo = woById.get(p.workOrderId) || {};
      return {
        date: p.date,
        wcId: wo.workCenterId ?? null,
        productCodeId: wo.productCodeId ?? null,
        actual: Number(p.actualQuantity) || 0,
        scrap: Number(p.scrapQuantity) || 0,
        downtime: downtimeMinutes(p.downtimeStart, p.downtimeEnd, wh),
        reasonId: p.downtimeReasonId ?? null,
      };
    });
    const planRows = plans.filter(p => dateSet.has(p.date));

    const totalActual = recs.reduce((s, r) => s + r.actual, 0);
    const totalScrap = recs.reduce((s, r) => s + r.scrap, 0);
    const totalPlan = planRows.reduce((s, p) => s + (Number(p.targetQuantity) || 0), 0);
    const totalDowntime = recs.reduce((s, r) => s + r.downtime, 0);
    const scrapPct = (totalActual + totalScrap) > 0 ? totalScrap / (totalActual + totalScrap) * 100 : 0;   // hesapKatalog: scrapPct
    const overallPct = totalPlan > 0 ? Math.round(totalActual / totalPlan * 100) : null;   // hesapKatalog: periodAllPct (makine/ürün/trend de)

    // Pareto: duruş süresi neden bazında
    const byReason = new Map();
    for (const r of recs) {
      if (r.downtime <= 0) continue;
      const key = r.reasonId != null ? (reasons.byId.get(r.reasonId)?.name || ('#' + r.reasonId)) : t('ur.unspecified');
      byReason.set(key, (byReason.get(key) || 0) + r.downtime);
    }
    let cum = 0;
    const pareto = [...byReason.entries()].sort((a, b) => b[1] - a[1]).map(([reason, dk]) => {
      const pct = totalDowntime > 0 ? dk / totalDowntime * 100 : 0;
      cum += pct;
      return { reason, dk, pct, cum };
    });
    const reasonCount = byReason.size;

    // Makine / ürün / gün aggregatları
    const agg = (keyOf) => {
      const m = new Map();
      const get = (k) => { if (!m.has(k)) m.set(k, { actual: 0, scrap: 0, downtime: 0, plan: 0 }); return m.get(k); };
      for (const r of recs) { const k = keyOf.rec(r); if (k == null) continue; const v = get(k); v.actual += r.actual; v.scrap += r.scrap; v.downtime += r.downtime; }
      for (const p of planRows) { const k = keyOf.plan(p); if (k == null) continue; get(k).plan += Number(p.targetQuantity) || 0; }
      return m;
    };
    const machineAgg = agg({ rec: r => r.wcId, plan: p => p.workCenterId });
    const productAgg = agg({ rec: r => r.productCodeId, plan: p => p.productCodeId });

    const machineRows = [...machineAgg.entries()].map(([wcId, v]) => ({
      wcId, label: centers.label(wcId), ...v, pct: v.plan > 0 ? Math.round(v.actual / v.plan * 100) : null,
    })).sort((a, b) => b.downtime - a.downtime);
    const productRows = [...productAgg.entries()].map(([pid, v]) => ({
      label: products.byId.get(pid)?.code || ('#' + pid), ...v, pct: v.plan > 0 ? Math.round(v.actual / v.plan * 100) : null,
    })).sort((a, b) => b.actual - a.actual);

    const trend = dates.map(d => {
      const dr = recs.filter(r => r.date === d);
      const actual = dr.reduce((s, r) => s + r.actual, 0);
      const downtime = dr.reduce((s, r) => s + r.downtime, 0);
      const plan = planRows.filter(p => p.date === d).reduce((s, p) => s + (Number(p.targetQuantity) || 0), 0);
      return { date: d, actual, plan, downtime, pct: plan > 0 ? Math.round(actual / plan * 100) : null };
    });

    // Dikkat edilmesi gereken noktalar
    const warns = [];
    if (overallPct !== null && overallPct < 80) warns.push(t('ur.warnOverall', { n: overallPct }));
    if (scrapPct > 3) warns.push(t('ur.warnScrap', { n: fmtPct(scrapPct).replace('%', '') }));
    if (pareto.length && pareto[0].pct >= 40) warns.push(t('ur.warnSingleReason', { n: Math.round(pareto[0].pct), reason: pareto[0].reason }));
    const missingReason = recs.filter(r => r.downtime > 0 && r.reasonId == null).length;
    if (missingReason > 0) warns.push(t('ur.warnMissingReason', { n: missingReason }));
    for (const m of machineRows) if (m.pct !== null && m.pct < 70) warns.push(t('ur.warnMachine', { name: m.label, n: m.pct }));

    return { recCount: recs.length, totalActual, totalScrap, totalPlan, totalDowntime, scrapPct, overallPct,
      reasonCount, pareto, machineRows, productRows, trend, warns };
  }

  // Makine başına dönemdeki kayıt sayısı ve plandaki ürün kodları (gösterim için; hesap değil).
  function machineInfo(dates) {
    const dateSet = new Set(dates);
    const recs = new Map(), prods = new Map();
    for (const p of production) {
      if (!dateSet.has(p.date)) continue;
      const wc = woById.get(p.workOrderId)?.workCenterId;
      if (wc != null) recs.set(wc, (recs.get(wc) || 0) + 1);
    }
    for (const p of plans) {
      if (!dateSet.has(p.date) || p.workCenterId == null) continue;
      if (!prods.has(p.workCenterId)) prods.set(p.workCenterId, new Set());
      if (p.productCodeId != null) prods.get(p.workCenterId).add(p.productCodeId);
    }
    return { recs, prods };
  }

  function render() {
    const dates = period.dates();
    const todayISO = fmtISO(new Date());
    const d = compute(dates);
    const info = machineInfo(dates);
    hkAralik = { from: dates[0], to: dates[dates.length - 1] };
    const ongoing = dates.includes(todayISO);

    // Makine satırları: giriş yok (planı var, kaydı yok) → gerçekleşmesi düşük → plansız
    const rows = d.machineRows.map(r => ({ ...r, noEntry: r.plan > 0 && !info.recs.get(r.wcId) }));
    const rank = (r) => r.noEntry ? 0 : r.pct !== null ? 1 : 2;
    rows.sort((a, b) => rank(a) - rank(b) || (a.pct ?? 0) - (b.pct ?? 0) || b.plan - a.plan);
    const noEntry = rows.filter(r => r.noEntry);
    const planMachines = rows.filter(r => r.plan > 0).length;
    const entryMachines = rows.filter(r => info.recs.get(r.wcId)).length;

    container.innerHTML = '';
    const exp = document.createElement('button');
    exp.type = 'button';
    exp.className = 'btn btn-secondary';
    exp.id = 'ur-export';
    exp.textContent = t('ur.export');
    exp.addEventListener('click', () => toast(t('ur.exportSoon'), 'info'));
    container.appendChild(pageHead({ title: t('menu.uretim-raporu'), desc: t('ur.desc'), actions: [exp] }));
    container.insertAdjacentHTML('beforeend', period.barHTML(dates));
    period.bind(container, render);

    container.appendChild(summaryBox(sentence(d, { planMachines, entryMachines, noEntry: noEntry.length, ongoing }),
      { label: sumLabel(dates, ongoing) }));

    const overCls = thresholdClass(d.overallPct, TARGET_THRESHOLD);
    const scrapCls = d.scrapPct <= 2 ? 'success' : d.scrapPct <= 5 ? 'warning' : 'danger';
    container.insertAdjacentHTML('beforeend', kpiStrip([
      { label: t('ur.kPlan'), value: fmtTr(d.totalPlan, '0'), detail: t('ur.kPlanD', { n: fmtTr(planMachines, '0') }) },
      { label: t('ur.kActual'), value: fmtTr(d.totalActual, '0'), tone: TONE[overCls] || '',
        detail: d.overallPct !== null ? t('ur.kActualD', { pct: fmtPct(d.overallPct), n: fmtTr(d.recCount, '0') }) : t('ur.kActualNoPlan', { n: fmtTr(d.recCount, '0') }),
        attrs: d.overallPct !== null ? hk('periodAllPct', { actual: d.totalActual, target: d.totalPlan, pct: d.overallPct, alan: t('hk.allMachines'), ...hkAralik }) : '' },
      { label: t('ur.kScrap'), value: fmtPct(d.scrapPct), tone: TONE[scrapCls], detail: t('ur.kpiScrapFoot', { n: fmtTr(d.totalScrap, '0') }),
        attrs: hk('scrapPct', { scrap: d.totalScrap, actual: d.totalActual, pct: Math.round(d.scrapPct), tam: Math.round(d.scrapPct * 100) / 100, ...hkAralik }) },
      { label: t('ur.kDowntime'), value: fmtDuration(d.totalDowntime), detail: t('ur.kpiReasonsFoot', { n: fmtTr(d.reasonCount, '0') }) },
    ]));

    // Uyarılar: giriş yok (tek satır, adlarıyla) + bugünkü otomatik uyarılar. Giriş yok
    // makinenin "%0" uyarısı ayrıca gösterilmez (aynı bilgi).
    if (noEntry.length) {
      container.appendChild(alertRow({ tone: 'wa',
        html: `<b>${esc(t('ur.alNoEntry', { n: noEntry.length }))}</b> ${esc(noEntry.map(r => r.label).join(', '))}. ${esc(t('ur.alNoEntryB'))}`,
        action: { label: t('ur.goEntry'), onClick: () => { location.hash = '#production'; } } }));
    }
    const dup = new Set(noEntry.map(r => t('ur.warnMachine', { name: r.label, n: 0 })));
    d.warns.filter(w => !dup.has(w)).forEach(w => container.appendChild(alertRow({ tone: 'wa', html: esc(w) })));

    if (rows.length) container.appendChild(machineSection(rows, d, info));
    else container.insertAdjacentHTML('beforeend', `<div class="panel"><div class="panel-body text-muted">${esc(t('ur.noData'))}</div></div>`);

    if (d.pareto.length) container.appendChild(more('pareto', t('ur.paretoTitle'), t('ur.paretoSub'), paretoTable(d.pareto)));
    if (d.productRows.length) container.appendChild(more('product', t('ur.productTitle'), '', productTable(d.productRows)));
    if (dates.length > 1 && d.trend.some(g => g.plan > 0 || g.actual > 0)) container.appendChild(more('trend', t('ur.trendTitle'), t('ur.trendNote'), trendTable(d.trend, todayISO)));

    container.appendChild(howBox([
      `<span class="status-badge success">${esc(t('ur.stOk'))}</span> ${esc(t('ur.howOk'))} · <span class="status-badge warn">${esc(t('ur.stBehind'))}</span> ${esc(t('ur.howBehind'))} · <span class="status-badge danger">${esc(t('ur.stFar'))}</span> ${esc(t('ur.howFar'))} · <span class="status-badge neutral">${esc(t('ur.stNoEntry'))}</span> ${esc(t('ur.howNoEntry'))}`,
      `<b>${esc(t('ur.howPctT'))}</b> ${esc(t('ur.howPct'))}`,
      `<b>${esc(t('ur.howScrapT'))}</b> ${esc(t('ur.howScrap'))}`,
    ], { title: t('ur.howTitle') }));
  }

  function sumLabel(dates, ongoing) {
    const m = period.mod;
    const base = m === 'gunluk' ? (ongoing ? t('ur.sumToday') : t('ur.sumDay', { date: fmtDateTR(dates[0]) }))
      : m === 'haftalik' ? t('ur.sumWeek') : t('ur.sumMonth');
    return ongoing ? t('ur.sumSoFar', { l: base }) : base;
  }

  // Özet cümlesi — bugünkü sayılar (plan, girilen, gerçekleşme, giriş yok). Parametreler kaçırılır.
  function sentence(d, { planMachines, entryMachines, noEntry, ongoing }) {
    const b = (s, cls = '') => `<b${cls ? ` class="${cls}"` : ''}>${esc(s)}</b>`;
    const parts = [];
    parts.push(d.totalPlan > 0
      ? t('ur.sumPlan', { m: esc(fmtTr(planMachines, '0')), plan: b(t('ur.qty', { n: fmtTr(d.totalPlan, '0') })) })
      : esc(t('ur.sumNoPlan')));
    if (d.recCount > 0) {
      const pct = d.overallPct !== null ? b(fmtPct(d.overallPct), 'r-' + (TONE[thresholdClass(d.overallPct, TARGET_THRESHOLD)] || '')) : '';
      parts.push(t(pct ? 'ur.sumActPct' : 'ur.sumAct', { m: esc(fmtTr(entryMachines, '0')), actual: b(t('ur.qty', { n: fmtTr(d.totalActual, '0') })), pct }));
    } else parts.push(esc(t('ur.sumNoAct')));
    if (noEntry && d.recCount > 0) parts.push(b(t('ur.sumNoEntry', { n: noEntry }), 'r-wa'));
    if (ongoing && d.totalPlan > 0) parts.push(esc(t(period.mod === 'gunluk' ? 'ur.sumOngoingDay' : 'ur.sumOngoing')));
    return parts.join(' ');
  }

  function statusOf(r) {
    if (r.noEntry) return { badge: 'neutral', word: t('ur.stNoEntry') };
    if (r.pct === null) return null;
    const c = thresholdClass(r.pct, TARGET_THRESHOLD);
    return { badge: BADGE[c], tone: TONE[c], word: t(c === 'success' ? 'ur.stOk' : c === 'warning' ? 'ur.stBehind' : 'ur.stFar') };
  }

  function prodSub(wcId, info) {
    const ids = [...(info.prods.get(wcId) || [])];
    if (!ids.length) return '';
    const codes = ids.map(id => products.byId.get(id)?.code || ('#' + id));
    return codes.slice(0, 2).join(' · ') + (codes.length > 2 ? ' ' + t('ur.more', { n: codes.length - 2 }) : '');
  }

  function pctHtml(r) {
    const s = statusOf(r);
    if (!s) return '<span class="text-muted">—</span>';
    if (r.noEntry) return `<span class="status-badge neutral">${esc(s.word)}</span>`;
    return `<div class="ur-pg">${progressBar(r.pct, { tone: s.tone })}<span class="status-badge ${s.badge}" title="${esc(s.word)}">${esc(fmtPct(r.pct))}</span></div>`;
  }
  // Yardımcılar function bildirimi (const değil): render() ilk çağrıda bunlardan önce koşar (TDZ).
  function num(v, show) { return show ? `<span class="mono">${esc(fmtTr(v, '0'))}</span>` : '<span class="text-muted">—</span>'; }
  function dur(v) { return v > 0 ? `<span class="mono">${esc(fmtDuration(v))}</span>` : '<span class="text-muted">—</span>'; }
  function pctAttrs(r) { return r.pct !== null && !r.noEntry ? hk('periodAllPct', { actual: r.actual, target: r.plan, pct: r.pct, alan: t('ur.colMachine') + ': ' + r.label, ...hkAralik }) : ''; }

  function machineSection(rows, d, info) {
    const sec = document.createElement('section');
    sec.className = 'ur-sec has-cards';
    sec.innerHTML = `<div class="ur-sec-h"><h3>${esc(t('ur.machineTitle'))}</h3><span>${esc(t('ur.machineSub'))}</span></div>
      <div class="table-wrap"><table class="table ur-table ur-mt">
        <thead><tr><th scope="col">${esc(t('ur.colMachine'))}</th><th scope="col" class="num">${esc(t('ur.colPlan'))}</th><th scope="col" class="num">${esc(t('ur.colActual'))}</th>
          <th scope="col">${esc(t('ur.colPct'))}</th><th scope="col" class="num">${esc(t('ur.colScrapCol'))}</th><th scope="col" class="num">${esc(t('ur.colDowntimeCol'))}</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td>${esc(r.label)}${prodSub(r.wcId, info) ? `<span class="cell-sub mono">${esc(prodSub(r.wcId, info))}</span>` : ''}</td>
          <td class="num">${num(r.plan, r.plan > 0)}</td>
          <td class="num">${num(r.actual, !r.noEntry)}</td>
          <td${pctAttrs(r)}>${pctHtml(r)}</td>
          <td class="num">${num(r.scrap, !r.noEntry)}</td>
          <td class="num">${dur(r.downtime)}</td>
        </tr>`).join('')}</tbody>
        <tfoot><tr><th scope="row">${esc(t('ur.total'))}</th>
          <td class="num"><b class="mono">${esc(fmtTr(d.totalPlan, '0'))}</b></td>
          <td class="num"><b class="mono">${esc(fmtTr(d.totalActual, '0'))}</b></td>
          <td>${d.overallPct !== null ? `<b class="mono r-${TONE[thresholdClass(d.overallPct, TARGET_THRESHOLD)]}">${esc(fmtPct(d.overallPct))}</b>` : '—'}</td>
          <td class="num"><b class="mono">${esc(fmtTr(d.totalScrap, '0'))}</b></td>
          <td class="num"><b class="mono">${esc(fmtDuration(d.totalDowntime, '—'))}</b></td>
        </tr></tfoot>
      </table></div>`;
    sec.appendChild(mobileCards(rows, {
      title: (r) => esc(r.label),
      sub: (r) => prodSub(r.wcId, info) ? `<span class="mono">${esc(prodSub(r.wcId, info))}</span>` : '',
      fields: [
        { label: () => t('ur.colPlan'), html: (r) => num(r.plan, r.plan > 0) },
        { label: () => t('ur.colActual'), html: (r) => num(r.actual, !r.noEntry) },
        { label: () => t('ur.colPct'), html: pctHtml, wide: true },
        { label: () => t('ur.colScrapCol'), html: (r) => num(r.scrap, !r.noEntry) },
        { label: () => t('ur.colDowntimeCol'), html: (r) => dur(r.downtime) },
      ],
    }));
    return sec;
  }

  // Katlanır ek tablo (duruş nedenleri / ürün / gün gün); açık durumu OPEN'da tutulur.
  function more(id, title, sub, html) {
    const det = document.createElement('details');
    det.className = 'how ur-more';
    det.dataset.more = id;
    if (OPEN.has(id)) det.open = true;
    det.innerHTML = `<summary>${esc(title)}${sub ? ` <span class="ur-more-s">· ${esc(sub)}</span>` : ''}</summary><div class="ur-more-b">${html}</div>`;
    det.addEventListener('toggle', () => { if (det.open) OPEN.add(id); else OPEN.delete(id); });
    return det;
  }

  function paretoTable(pareto) {
    return `<div class="table-wrap"><table class="table ur-table">
      <thead><tr><th scope="col">${esc(t('ur.colReason'))}</th><th scope="col" class="num">${esc(t('ur.colDuration'))}</th><th scope="col" class="num">${esc(t('ur.colShare'))}</th><th scope="col" class="num">${esc(t('ur.colCumulative'))}</th><th scope="col" class="ur-barcol" aria-label="${esc(t('ur.colShare'))}"></th></tr></thead>
      <tbody>${pareto.map(n => `<tr>
        <td>${esc(n.reason)}</td>
        <td class="mono num">${esc(fmtDuration(n.dk))}</td>
        <td class="mono num">${esc(fmtPct(n.pct))}</td>
        <td class="mono num">${esc(fmtPct(n.cum))}</td>
        <td class="ur-barcol"><div class="ur-bar-track"><i class="${n.cum <= 80 ? 'hot' : ''}" style="width:${Math.max(n.pct, 1)}%"></i></div></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  // Ürün bazında: ÜRÜN · PLAN · GERÇEK · % · FİRE · DURUŞ
  function productTable(rows) {
    return `<div class="table-wrap"><table class="table ur-table">
      <thead><tr><th scope="col">${esc(t('ur.colProduct'))}</th><th scope="col" class="num">${esc(t('ur.colPlan'))}</th><th scope="col" class="num">${esc(t('ur.colActual'))}</th><th scope="col" class="num">%</th><th scope="col" class="num">${esc(t('ur.colScrapCol'))}</th><th scope="col" class="num">${esc(t('ur.colDowntimeCol'))}</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td class="mono">${esc(r.label)}</td>
        <td class="mono num">${esc(fmtTr(r.plan))}</td>
        <td class="mono num">${esc(fmtTr(r.actual))}</td>
        <td class="num"${r.pct !== null ? hk('periodAllPct', { actual: r.actual, target: r.plan, pct: r.pct, alan: t('ur.colProduct') + ': ' + r.label, ...hkAralik }) : ''}>${r.pct !== null ? pctBadge(r.pct) : '—'}</td>
        <td class="mono num">${esc(fmtTr(r.scrap))}</td>
        <td class="mono num">${esc(fmtDuration(r.downtime))}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  // Gün gün: TARİH(+gün) · PLAN · GERÇEK · % · DURUŞ + satır içi çubuk (dikey çizgi = plan)
  function trendTable(trend, todayISO) {
    const maxVal = Math.max(1, ...trend.map(g => Math.max(g.actual, g.plan)));
    return `<div class="table-wrap"><table class="table ur-table">
      <thead><tr><th scope="col">${esc(t('ur.colDate'))}</th><th scope="col" class="num">${esc(t('ur.colPlan'))}</th><th scope="col" class="num">${esc(t('ur.colActual'))}</th><th scope="col" class="num">%</th><th scope="col" class="num">${esc(t('ur.colDowntimeCol'))}</th><th scope="col" class="ur-barcol" aria-label="${esc(t('ur.colActual'))}"></th></tr></thead>
      <tbody>${trend.map(g => `<tr${g.date === todayISO ? ' class="ur-today-row"' : ''}>
        <td class="mono">${esc(fmtDateTR(g.date))} <span class="ur-dayname">${esc(DAY_NAMES()[new Date(g.date + 'T00:00:00').getDay()])}</span></td>
        <td class="mono num">${esc(fmtTr(g.plan))}</td>
        <td class="mono num">${esc(fmtTr(g.actual))}</td>
        <td class="num"${g.pct !== null ? hk('periodAllPct', { actual: g.actual, target: g.plan, pct: g.pct, alan: fmtDateTR(g.date), from: g.date, to: g.date }) : ''}>${g.pct !== null ? pctBadge(g.pct) : '—'}</td>
        <td class="mono num">${esc(fmtDuration(g.downtime))}</td>
        <td class="ur-barcol"><div class="ur-trend-track"><i style="width:${g.actual / maxVal * 100}%"></i><b style="left:${Math.min(g.plan / maxVal * 100, 100)}%"></b></div></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function pctBadge(n) {
    const c = thresholdClass(n, TARGET_THRESHOLD);
    return `<span class="status-badge ${BADGE[c]}">${esc(fmtPct(n))}</span>`;
  }
}
