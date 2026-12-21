// Üretim Panosu — yeni tasarım (Claude Design, ekran 8; docs/yeni-tasarim-brief.md).
// İlk sürüm: v78 viewUretimPanosu. Sahaya asılan TV ekranı; diğer ekranlardan iki farkı var:
//   1) SALT görüntüleme — form/düzenleme yok
//   2) OTOMATİK yenilenen — uygulamadaki TEK yoklama noktası (TV'de kimse yenilemez)
//
// Uzaktan okunsun diye tipografi büyük (gösterge 56 / kart 54 px). Renk eşiği panoda farklı:
// iyi/orta arasındaki fark 30 puan (diğer ekranlarda 20): ≥%90 hedefte · ≥%60 geride · altı çok
// geride. "Giriş yok": planı var, iş emrine bugün hiç üretim kaydı girilmemiş.
//
// Veri istemcide türetilir (listAll — yeni BE ucu yok): machine_plans (bugünün planı)
// + production (gerçekleşen, (tarih, iş emri) eşleşmesi) + work_orders + work_centers
// + product_codes + working_hours (duruş molası düşülür). Tarih hesabı YEREL (toISOString yok).
// dayRecords / yenileme / saat yeni tasarımda DEĞİŞMEDİ.

import { resource, request } from '../core/api.js';
import { errorState, esc } from '../core/states.js';
import { loadLookup, mapNamed, mapProduct } from '../core/lookups.js';
import { t, getLang, bindLang } from '../core/i18n.js';
import { downtimeMinutes } from '../core/capacity.js';
import { fmtTr, fmtDuration } from '../core/format.js';
import { fmtISO, mondayOf, addDays, startOfDay, DAY_NAMES } from '../core/report.js';
import { hk } from '../core/hesapKutusu.js';
import { pageHead, progressBar } from '../core/ui.js';

const TARGET_THRESHOLD = 90;   // eşik: ≥eşik iyi · ≥eşik−30 orta · altı kötü (30 puan!)
const REFRESH_SEC = 15;        // otomatik yenileme (5–120 arası anlamlı)

// Gün kısaltmaları (getDay() ile indekslenir) — DAY_NAMES tam ad verir, burada kısa lazım.
const DAY_SHORT = () => getLang() === 'en'
  ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  : ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

const ddMM = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;

// Ton (renk sınıfı): ok hedefte · wa geride · da çok geride — eşikler yukarıda.
const toneFor = (y) => y >= TARGET_THRESHOLD ? 'ok' : y >= TARGET_THRESHOLD - 30 ? 'wa' : 'da';
const BADGE = { ok: 'success', wa: 'warn', da: 'danger' };
const WORD = { ok: 'pano.stOk', wa: 'pano.stBehind', da: 'pano.stFar' };

export async function viewUretimPanosu(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let data;
  try {
    data = await loadData();
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewUretimPanosu(container) }));
    return;
  }

  // Kalıcı kök: render() yalnızca root içeriğini değiştirir (root DOM'da kalır) — böylece
  // tam ekran hedefi ve yaşam-döngüsü işaretçisi renderlar arası sabit kalır.
  const root = document.createElement('div');
  root.className = 'pano-root';
  container.innerHTML = '';
  container.appendChild(root);

  render();
  bindLang(container, render);   // dil değişince VERİ ÇEKMEDEN yeniden çiz (veri closure'da)

  // Yaşam döngüsü: başka modüle geçilince root DOM'dan düşer → zamanlayıcıları bırak.
  // isConnected: kabuk her gezinmede yeni .page-area açar; eski alan belgeden kopsa da kökü
  // içermeye devam eder (container.contains hep true kalıyordu, yenileme hiç durmuyordu).
  const alive = () => root.isConnected;
  const stop = () => { clearInterval(clockTimer); clearInterval(refreshTimer); };

  // Canlı saat (1 sn) — tüm ekranı değil, yalnızca saat öğesini günceller (zıplama olmasın).
  const clockTimer = setInterval(() => {
    if (!alive()) { stop(); return; }
    const el = root.querySelector('.pano-clock');
    if (el) el.textContent = new Date().toLocaleTimeString('tr-TR');
  }, 1000);

  // Otomatik yenileme (N sn) — eski veri ekranda kalır; hata olursa sessizce geç (TV'de
  // hata şeridi anlamsız). Yenileme sırasında iskelet gösterilmez.
  const refreshTimer = setInterval(async () => {
    if (!alive()) { stop(); return; }
    try {
      data = await loadData();
      if (alive()) render();
    } catch { /* sessizce geç — eski veri kalsın */ }
  }, REFRESH_SEC * 1000);

  async function loadData() {
    const d = (n) => resource(n).listAll().then(r => r.data);
    const [centers, products, workOrders, plans, production, wh] = await Promise.all([
      loadLookup('work-centers', mapNamed),
      loadLookup('product-codes', mapProduct),
      d('work-orders'), d('machine-plans'), d('production'),
      request('/working-hours').then(r => r.data),
    ]);
    return { centers, products, woById: new Map(workOrders.map(w => [w.id, w])), plans, production, wh };
  }

  // Bir günün kayıtları: o günün her plan satırı (iş merkezi başına tek) için hedef +
  // gerçekleşen + duruş. Gerçekleşen/duruş (tarih, iş emri) üzerinden eşleşir.
  function dayRecords(iso) {
    const { plans, production, woById, wh } = data;
    const actualByWo = new Map(), downByWo = new Map();
    for (const p of production) {
      if (p.date !== iso || p.workOrderId == null) continue;
      actualByWo.set(p.workOrderId, (actualByWo.get(p.workOrderId) || 0) + (Number(p.actualQuantity) || 0));
      downByWo.set(p.workOrderId, (downByWo.get(p.workOrderId) || 0) + downtimeMinutes(p.downtimeStart, p.downtimeEnd, wh));
    }
    return plans.filter(pl => pl.date === iso).map(pl => {
      const wo = pl.workOrderId != null ? woById.get(pl.workOrderId) : null;
      const woNo = wo ? (wo.woNo + (wo.splitLabel ? '-' + wo.splitLabel : '')) : null;
      return {
        wcId: pl.workCenterId,
        wcName: data.centers.label(pl.workCenterId),
        product: data.products.byId.get(pl.productCodeId)?.code || (pl.productCodeId != null ? '#' + pl.productCodeId : ''),
        woNo,
        target: Number(pl.targetQuantity) || 0,
        actual: pl.workOrderId != null ? (actualByWo.get(pl.workOrderId) || 0) : 0,
        downtime: pl.workOrderId != null ? (downByWo.get(pl.workOrderId) || 0) : 0,
      };
    });
  }

  // Bugün üretim kaydı olan iş emirleri ("Giriş yok" ayrımı için; hesap değil).
  function enteredWos(iso) {
    const s = new Set();
    for (const p of data.production) if (p.date === iso && p.workOrderId != null) s.add(p.workOrderId);
    return s;
  }

  function render() {
    const today = startOfDay(new Date());
    const todayISO = fmtISO(today);
    const recs = dayRecords(todayISO);
    const entered = enteredWos(todayISO);

    const totalTarget = recs.reduce((s, r) => s + r.target, 0);
    const totalActual = recs.reduce((s, r) => s + r.actual, 0);
    const totalDown = recs.reduce((s, r) => s + r.downtime, 0);
    const overall = totalTarget > 0 ? Math.round(totalActual / totalTarget * 100) : 0;   // hesapKatalog: dayPlanTotalPct

    // Kartlar: dayRecords sırası plan sırasıdır; plan satırının iş emri, kayıt kontrolü için eşlenir.
    const planToday = data.plans.filter(pl => pl.date === todayISO);
    const cards = recs.map((r, i) => {
      const woId = planToday[i]?.workOrderId ?? null;
      const y = r.target > 0 ? Math.round(r.actual / r.target * 100) : 0;   // hesapKatalog: dayPlanPct
      const noEntry = woId == null || !entered.has(woId);
      return { ...r, y, noEntry, tone: noEntry ? '' : toneFor(y) };
    });
    // Sorunlu olan üstte: giriş yok → gerçekleşmesi düşük → yüksek; eşitlikte makine adı
    cards.sort((a, b) => (b.noEntry - a.noEntry) || (a.y - b.y) || a.wcName.localeCompare(b.wcName, 'tr'));
    const count = { ok: 0, wa: 0, da: 0, none: 0 };
    cards.forEach(c => { count[c.noEntry ? 'none' : c.tone]++; });

    root.innerHTML = '';
    const clock = document.createElement('span');
    clock.className = 'pano-clock mono';
    clock.textContent = new Date().toLocaleTimeString('tr-TR');
    const fs = document.createElement('button');
    fs.type = 'button';
    fs.className = 'btn btn-secondary pano-fs';
    fs.textContent = t('pano.fullscreen');
    root.appendChild(pageHead({ title: t('menu.uretim-panosu'), desc: DAY_NAMES()[today.getDay()] + ', ' + ddMM(today) + '.' + today.getFullYear(), actions: [clock, fs] }));

    const ot = totalTarget > 0 ? toneFor(overall) : '';
    const n = (v, tone, word) => `<span class="pano-cnt"><b class="pano-kb${tone ? ' r-' + tone : ''}">${esc(fmtTr(v, '0'))}</b> <span>${esc(t(word))}</span></span>`;
    root.insertAdjacentHTML('beforeend', `
      <div class="pano-kp">
        <div class="pano-kp-i"><span class="pano-kp-l">${esc(t('pano.kpiPlanned'))}</span><span class="pano-kb">${esc(fmtTr(totalTarget, '0'))}</span><span class="pano-kp-d">${esc(t('pano.kpiPlannedSub', { n: recs.length }))}</span></div>
        <div class="pano-kp-i"${totalTarget > 0 ? hk('dayPlanTotalPct', { actual: totalActual, target: totalTarget, pct: overall, date: todayISO }) : ''}><span class="pano-kp-l">${esc(t('pano.kpiActual'))}</span><span class="pano-kb${ot ? ' r-' + ot : ''}">${esc(fmtTr(totalActual, '0'))}</span><span class="pano-kp-d">${esc(totalTarget > 0 ? t('pano.kpiActualPct', { pct: '%' + overall }) : t('pano.kpiActualSub'))}</span></div>
        <div class="pano-kp-i"><span class="pano-kp-l">${esc(t('pano.kpiMachines'))}</span><div class="pano-cnts">
          ${n(count.ok, 'ok', 'pano.cOk')}${count.wa ? n(count.wa, 'wa', 'pano.cBehind') : ''}${count.da ? n(count.da, 'da', 'pano.cFar') : ''}${count.none ? n(count.none, '', 'pano.cNone') : ''}
        </div></div>
        <div class="pano-kp-i"><span class="pano-kp-l">${esc(t('pano.kpiDowntime'))}</span><span class="pano-kb${totalDown > 0 ? ' r-da' : ''}">${esc(fmtDuration(totalDown))}</span><span class="pano-kp-d">${esc(totalDown > 0 ? t('pano.downtimeYes') : t('pano.downtimeNo'))}</span></div>
      </div>`);

    root.insertAdjacentHTML('beforeend', recs.length === 0 ? `
      <div class="pano-empty">
        <div class="pano-empty-title">${esc(t('pano.emptyTitle'))}</div>
        <div class="pano-empty-sub">${esc(t('pano.emptyBody'))}</div>
      </div>` : `<div class="pano-cards">${cards.map(cardHtml).join('')}</div>`);

    root.insertAdjacentHTML('beforeend', `
      <section class="pano-wk">
        <h3 class="pano-wk-t">${esc(t('pano.thisWeek'))}</h3>
        <div class="pano-week">${weekHtml(today, todayISO)}</div>
      </section>
      <div class="pano-lg">
        <span class="status-badge success">${esc(t('pano.stOk'))}</span> ${esc(t('pano.lgOk'))}
        <span class="status-badge warn">${esc(t('pano.stBehind'))}</span> ${esc(t('pano.lgBehind'))}
        <span class="status-badge danger">${esc(t('pano.stFar'))}</span> ${esc(t('pano.lgFar'))}
        <span class="status-badge neutral">${esc(t('pano.stNone'))}</span> ${esc(t('pano.lgNone'))}
        · ${esc(t('pano.lgOrder'))} · ${esc(t('pano.footer', { n: REFRESH_SEC }))}
      </div>`);

    // Tam ekran: pano köküne uygulanır (kabuk normal kalır). Hata sessizce yutulur.
    fs.addEventListener('click', () => {
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
      } catch { /* yut */ }
    });

    function cardHtml(c) {
      const sub = [c.product, c.woNo, c.downtime > 0 ? fmtDuration(c.downtime) : ''].filter(Boolean).join(' · ');
      const badge = c.noEntry ? `<span class="status-badge neutral">${esc(t('pano.stNone'))}</span>`
        : `<span class="status-badge ${BADGE[c.tone]}">${esc(t(WORD[c.tone]))} %${c.y}</span>`;
      return `
        <div class="pano-card"${c.noEntry ? '' : hk('dayPlanPct', { actual: c.actual, target: c.target, pct: c.y, date: todayISO, label: c.woNo ? 'İE-' + c.woNo : '—' })}>
          <div class="pano-card-h"><h3>${esc(c.wcName)}</h3>${badge}</div>
          <span class="pano-card-sub mono">${esc(sub)}</span>
          <div class="pano-card-n"><span class="pano-big${c.tone && c.tone !== 'ok' ? ' r-' + c.tone : ''}">${c.noEntry ? '—' : esc(fmtTr(c.actual, '0'))}</span> <span class="pano-card-tg">${esc(t('pano.ofTarget', { n: fmtTr(c.target, '0') }))}</span></div>
          ${progressBar(c.noEntry ? 0 : c.y, { tone: c.tone })}
        </div>`;
    }
  }

  function weekHtml(today, todayISO) {
    const weekStart = mondayOf(today);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(weekStart, i);
      const dr = dayRecords(fmtISO(d));
      const plan = dr.reduce((s, r) => s + r.target, 0);
      const actual = dr.reduce((s, r) => s + r.actual, 0);
      const y = plan > 0 ? Math.round(actual / plan * 100) : null;
      const isToday = fmtISO(d) === todayISO;
      return `
        <div class="pano-day${isToday ? ' today' : ''}">
          <div class="pano-day-name">${esc(DAY_SHORT()[d.getDay()])}</div>
          <div class="pano-day-date">${esc(ddMM(d))}</div>
          <div class="pano-day-nums">${esc(plan || actual ? fmtTr(actual, '0') : '—')}<small> / ${esc(plan ? fmtTr(plan, '0') : '—')}</small></div>
          <div class="pano-day-pct${y === null ? '' : ' r-' + toneFor(y)}"${y === null ? '' : hk('dayPlanTotalPct', { actual, target: plan, pct: y, date: fmtISO(d) })}>${y === null ? '' : '%' + y}</div>
        </div>`;
    }).join('');
  }
}
