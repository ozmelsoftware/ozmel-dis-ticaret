// Üretim Projeksiyonu — açık siparişlerin kalan işini gün gün simüle eder, teslime yetişip
// yetişmediğini sınıflandırır. Hesap: core/projection.js (referansın birebir çevirisi).
// Görünüm tasarımdan, davranış/metin referanstan. Hammadde uyarıları KAPSAM DIŞI (Faz 2 stok).
import { resource, request, ApiError } from '../core/api.js';
import { errorState, esc } from '../core/states.js';
import { toast } from '../core/toast.js';
import { loadLookup, mapNamed, mapProduct } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { shiftWorkMinutes } from '../core/capacity.js';
import {
  PROJ_ESIK_GUN, KAP_AN_MIN_GUN, toISO, pGunEkle, pTarih, pFarkGun, pIsGunuMu,
  pSonrakiIsGunu, pVarsayilanBaslangic, projeksiyonDagilimKaydi, projeksiyonVeriHazirla,
  projeksiyonSimule, siniflandir,
} from '../core/projection.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
// Oturum boyu modül düzeyinde durum (modüle dönünce / dil değişince korunur).
const S = { baslangic: null, senaryo: 'tanimli', acik: new Set() };

const kapSayi = (v) => fmtTr(Math.round(v));

export async function viewUretimProjeksiyonu(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let orders, workOrders, routes, production, caps, wh, exclusions, holidays, decisions, centers, products, operations;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [orders, workOrders, routes, production, caps, wh, exclusions, holidays, decisions, centers, products, operations] = await Promise.all([
      d('orders'), d('work-orders'), d('routes'), d('production'), d('capacities'),
      request('/working-hours').then(r => r.data), d('capacity-exclusions'), d('holidays'), d('projection-decisions'),
      loadLookup('work-centers', mapNamed), loadLookup('product-codes', mapProduct), loadLookup('operations', mapNamed),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewUretimProjeksiyonu(container) }));
    return;
  }

  const holApi = resource('holidays');
  const decApi = resource('projection-decisions');
  const todayISO = toISO(new Date());
  const wcLabel = (id) => centers.label(id);
  const opLabel = (id) => operations.label(id);
  const prodCode = (id) => { const r = products.byId.get(id); return r && r.code ? r.code : ('#' + id); };
  const tatilSet = () => new Set(holidays.map(h => h.date));

  function hesapla(baslangicOverride) {
    const ts = tatilSet();
    const bas = pSonrakiIsGunu(baslangicOverride || S.baslangic || pVarsayilanBaslangic(ts, todayISO), ts);
    const veri = projeksiyonVeriHazirla({ orders, workOrders, routes, production, caps, wh, exclusions, decisions });
    const sT = projeksiyonSimule(veri, 'tanimli', bas, ts);
    const sG = projeksiyonSimule(veri, 'gercek', bas, ts);
    const durum = siniflandir(veri, sT, sG);
    return { ts, bas, veri, sT, sG, durum, detay: S.senaryo === 'gercek' ? sG : sT };
  }

  // GEÇİCİ — golden karşılaştırması bitince silinecek (ayrı commit'le).
  window.__projeksiyonKontrol = (baslangic) => {
    const { veri, sT, sG, durum } = hesapla(baslangic);
    const etiket = { yeter: 'Yetişir', riskli: 'Riskli', gec: 'Geç kalır', hesaplanamaz: 'Hesaplanamaz' };
    const ozet = { 'Yetişir': 0, 'Riskli': 0, 'Geç kalır': 0, 'Hesaplanamaz': 0 };
    const siparisler = veri.siparisler.map(s => {
      const d = etiket[durum[s.id]]; ozet[d]++;
      const tt = sT.sonuc[s.id], gg = sG.sonuc[s.id];
      return { no: s.no, urun: prodCode(s.urun), miktar: s.hedef, teslim: s.teslim,
        bitisTanimli: s.hesaplanamaz ? null : (tt ? tt.bitis : null), bitisGercek: s.hesaplanamaz ? null : (gg ? gg.bitis : null),
        durum: d, asamalarTanimli: tt ? tt.asamalar : [], asamalarGercek: gg ? gg.asamalar : [] };
    });
    return { baslangic: hesapla(baslangic).bas, notDisla: true, ozet, siparisler };
  };

  function emptyBox(title, hint) {
    const d = document.createElement('div');
    d.className = 'panel';
    d.innerHTML = `<div class="panel-body" style="text-align:center;padding:48px 24px;"><div style="font-size:18px;font-weight:600;">${esc(title)}</div><div class="text-muted" style="margin-top:8px;font-size:14px;">${esc(hint)}</div></div>`;
    return d;
  }

  const pFarkHtml = (bitis, teslim) => {
    if (!bitis) return `<span class="status-badge danger">${esc(t('proj.cannotFinish'))}</span>`;
    if (!teslim) return fmtDateTR(bitis);
    const f = pFarkGun(bitis, teslim);
    const col = f > 0 ? 'var(--color-danger)' : 'var(--color-success)';
    const metin = f > 0 ? t('proj.daysLate', { n: f }) : f === 0 ? t('proj.onTime') : t('proj.daysEarly', { n: -f });
    return `<span class="mono">${esc(fmtDateTR(bitis))}</span><div style="font-size:12px;color:${col};font-weight:${f > 0 ? 600 : 400};">${esc(metin)}</div>`;
  };
  const rozet = (d) => ({
    yeter: `<span class="status-badge success">${esc(t('proj.onSchedule'))}</span>`,
    riskli: `<span class="status-badge warn" title="${esc(t('proj.riskyTitle'))}">${esc(t('proj.risky'))}</span>`,
    gec: `<span class="status-badge danger">${esc(t('proj.late'))}</span>`,
    hesaplanamaz: `<span class="status-badge neutral">${esc(t('proj.uncomputable'))}</span>`,
  }[d]);

  function render() {
    if (orders.length === 0) { container.innerHTML = ''; container.appendChild(emptyBox(t('proj.emptyNoOrderT'), t('proj.emptyNoOrderH'))); return; }
    if (!(shiftWorkMinutes(wh).total > 0)) { container.innerHTML = ''; container.appendChild(emptyBox(t('proj.emptyNoWhT'), t('proj.emptyNoWhH'))); return; }
    const { bas, veri, sT, sG, durum, detay } = hesapla();
    if (veri.siparisler.length === 0) { container.innerHTML = ''; container.appendChild(emptyBox(t('proj.emptyNoWorkT'), t('proj.emptyNoWorkH'))); return; }

    const say = (k) => veri.siparisler.filter(s => durum[s.id] === k).length;
    const gecListe = veri.siparisler.filter(s => durum[s.id] === 'gec');
    const darbogaz = (s) => {
      const r = sT.sonuc[s.id]; if (!r) return null;
      let en = null, enSure = -1;
      r.asamalar.forEach(a => { if (a.bas && a.bit) { const d = pFarkGun(a.bit, a.bas); if (d > enSure) { enSure = d; en = a; } } });
      const asama = en && s.asamalar.find(x => String(x.sira) === String(en.sira));
      return asama ? `${asama.sira}. ${opLabel(asama.op)} (${t('proj.daysN', { n: enSure + 1 })})` : null;
    };

    const ust = `
    <div class="panel"><div class="panel-body" style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <label class="text-muted" style="font-size:13px;">${esc(t('proj.startDate'))}</label>
        <input type="date" id="proj-bas" value="${bas}" style="padding:6px 8px;">
        <span class="text-muted" style="font-size:12.5px;">${esc(t('proj.startHint'))}</span>
      </div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
        <span class="text-muted" style="font-size:12.5px;">${esc(t('proj.scenarioLabel'))}</span>
        <button class="btn btn-sm ${S.senaryo === 'tanimli' ? 'btn-primary' : 'btn-ghost'}" data-sen="tanimli">${esc(t('proj.scenarioDefined'))}</button>
        <button class="btn btn-sm ${S.senaryo === 'gercek' ? 'btn-primary' : 'btn-ghost'}" data-sen="gercek">${esc(t('proj.scenarioActual'))}</button>
      </div>
    </div></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 14px;">
      ${[[t('proj.onSchedule'), say('yeter'), 'var(--color-success)'], [t('proj.risky'), say('riskli'), 'var(--color-warning)'], [t('proj.late'), say('gec'), 'var(--color-danger)'], [t('proj.uncomputable'), say('hesaplanamaz'), 'var(--color-neutral-500)']].map(([a, n, c]) => `
        <div class="panel" style="margin:0;"><div class="panel-body" style="padding:12px 16px;"><div class="text-muted" style="font-size:12.5px;">${esc(a)}</div><div style="font-size:26px;font-weight:700;color:${c};">${n}</div></div></div>`).join('')}
    </div>`;

    const uyariPanel = (gecListe.length || veri.siparisler.some(s => s.hesaplanamaz)) ? `
    <div class="panel" style="border-left:4px solid var(--color-danger);margin-bottom:14px;">
      <div class="panel-head"><h3>${esc(t('proj.warnings'))}</h3></div>
      <div class="panel-body" style="font-size:13px;line-height:1.7;">
        ${gecListe.map(s => {
          const tt = sT.sonuc[s.id], gg = sG.sonuc[s.id];
          const fT = tt.bitis && s.teslim ? pFarkGun(tt.bitis, s.teslim) : null, fG = gg.bitis && s.teslim ? pFarkGun(gg.bitis, s.teslim) : null;
          const dar = darbogaz(s);
          return `<div>⚠ <b class="mono">${esc(s.no)}</b> · ${esc(prodCode(s.urun))} — ${esc(t('proj.deliveryOn', { d: s.teslim ? fmtDateTR(s.teslim) : '—' }))}: ${tt.bitis ? t('proj.warnDefinedLate', { n: fT }) : t('proj.warnCannotFinish')}${fG !== null ? ', ' + (fG > 0 ? t('proj.warnActualLate', { n: fG }) : t('proj.warnActualOnTime')) : ''}${dar ? ' · ' + t('proj.longestStep', { step: dar }) : ''}</div>`;
        }).join('')}
        ${veri.siparisler.filter(s => s.hesaplanamaz).map(s => `<div>⚠ <b class="mono">${esc(s.no)}</b> · ${esc(prodCode(s.urun))} — ${esc(t('proj.warnUncomputable', { steps: s.eksikKapasite.map(e => `${e.sira}. ${opLabel(e.op)}`).join(', ') }))}</div>`).join('')}
      </div>
    </div>` : '';

    const tablo = `
    <div class="panel" style="margin-bottom:14px;">
      <div class="panel-head"><h3>${esc(t('proj.ordersTitle'))}</h3><span class="sub">${esc(t('proj.ordersSub', { n: veri.siparisler.length }))}</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th></th><th>${esc(t('proj.colOrder'))}</th><th>${esc(t('proj.colProduct'))}</th><th>${esc(t('proj.colQty'))}</th><th>${esc(t('proj.colDelivery'))}</th><th>${esc(t('proj.colFinishDefined'))}</th><th>${esc(t('proj.colFinishActual'))}</th><th>${esc(t('proj.colStatus'))}</th></tr></thead>
        <tbody>
        ${veri.siparisler.map(s => {
          const tt = sT.sonuc[s.id], gg = sG.sonuc[s.id]; const acik = S.acik.has(s.id);
          const satir = `<tr data-proj-row="${s.id}" style="cursor:pointer;">
            <td class="text-muted" style="font-size:11px;">${acik ? '▼' : '▶'}</td>
            <td class="mono"><b>${esc(s.no)}</b></td><td class="mono">${esc(prodCode(s.urun))}</td><td class="mono">${s.hedef}</td>
            <td class="mono">${s.teslim ? esc(fmtDateTR(s.teslim)) : '—'}</td>
            <td>${s.hesaplanamaz ? '<span class="text-muted">—</span>' : pFarkHtml(tt.bitis, s.teslim)}</td>
            <td>${s.hesaplanamaz ? '<span class="text-muted">—</span>' : pFarkHtml(gg.bitis, s.teslim)}</td>
            <td>${rozet(durum[s.id])}</td></tr>`;
          if (!acik) return satir;
          const sn = detay.sonuc[s.id];
          const det = `<tr><td colspan="8" style="background:var(--color-neutral-100);padding:10px 20px 16px;">
            ${s.hesaplanamaz ? `<div style="font-size:12.5px;color:var(--color-danger);margin-bottom:8px;">${esc(t('proj.uncomputableSteps', { steps: s.eksikKapasite.map(e => `${e.sira}. ${opLabel(e.op)}`).join(', ') }))}</div>` : ''}
            <div class="table-wrap"><table class="table" style="font-size:12.5px;"><thead><tr><th>${esc(t('proj.colStep'))}</th><th>${esc(t('proj.colRemaining'))}</th><th>${esc(t('proj.colDistribution'))}</th><th>${esc(t('proj.colDailyCap'))}</th><th>${esc(t('proj.colStart'))}</th><th>${esc(t('proj.colFinish'))}</th><th>${esc(t('proj.colNote'))}</th></tr></thead><tbody>
            ${s.asamalar.map(a => {
              const r = sn && sn.asamalar.find(x => String(x.sira) === String(a.sira));
              const etkinCap = a.aday.filter(c => (a.dagilim[c.key] || 0) > 0).reduce((tot, c) => tot + (S.senaryo === 'gercek' ? c.capG : c.capT), 0);
              const dagilimHtml = a.kapasitesiz ? `<span style="color:var(--color-danger);">${esc(t('proj.capUndefined'))}</span>`
                : a.aday.length === 1 ? esc(wcLabel(a.aday[0].makine))
                : `<div style="display:flex;flex-direction:column;gap:4px;">${a.aday.map(c => `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><input type="number" min="0" max="100" step="5" value="${Math.round(a.dagilim[c.key] || 0)}" ${canWrite ? '' : 'disabled'} data-dist="${s.id}" data-sira="${esc(String(a.sira))}" data-key="${esc(c.key)}" style="width:58px;padding:3px 5px;">% <span>${esc(wcLabel(c.makine))}</span> <span class="text-muted">(${kapSayi(S.senaryo === 'gercek' ? c.capG : c.capT)}/${esc(t('proj.perDay'))})</span></div>`).join('')}
                  ${canWrite ? `<div style="display:flex;gap:6px;margin-top:2px;"><button class="btn btn-sm btn-ghost" data-auto="${s.id}" data-sira="${esc(String(a.sira))}">${esc(t('proj.byCapacity'))}</button>${projeksiyonDagilimKaydi(decisions, s.id, a.sira) ? `<button class="btn btn-sm btn-ghost" data-reset="${s.id}" data-sira="${esc(String(a.sira))}">${esc(t('proj.toDefault'))}</button>` : ''}</div>` : ''}</div>`;
              const notlar = [];
              if (a.kalan <= 0) notlar.push(t('proj.noteDone'));
              else if (!a.kapasitesiz && !a.aday.some(c => c.gecmis)) notlar.push(t('proj.noteNoHistory'));
              if (a.kaynak === 'rota' && a.kalan > 0) notlar.push(t('proj.noteFromRoute'));
              return `<tr style="${a.kalan <= 0 ? 'opacity:.55;' : ''}"><td class="mono">${esc(a.sira)}. ${esc(opLabel(a.op))}</td><td class="mono">${kapSayi(a.kalan)}</td><td>${dagilimHtml}</td>
                <td class="mono">${etkinCap ? kapSayi(etkinCap) : '—'}</td><td class="mono">${r && r.bas ? esc(fmtDateTR(r.bas)) : '—'}</td><td class="mono">${r && r.bit ? esc(fmtDateTR(r.bit)) : (a.kalan > 0 ? '—' : '')}</td><td class="text-muted">${esc(notlar.join(' · '))}</td></tr>`;
            }).join('')}
            </tbody></table></div>
          </td></tr>`;
          return satir + det;
        }).join('')}
        </tbody>
      </table></div>
    </div>`;

    // makine doluluğu (gösterilen senaryo): başlangıç haftasından 8 hafta
    const pzt = (iso) => { const d = pTarih(iso); const g = (d.getDay() + 6) % 7; d.setDate(d.getDate() - g); return toISO(d); };
    const haftalar = Array.from({ length: 8 }, (_, i) => pGunEkle(pzt(bas), i * 7));
    const ts = tatilSet();
    const haftaIsGunu = (h) => [0, 1, 2, 3, 4].map(i => pGunEkle(h, i)).filter(g => pIsGunuMu(g, ts) && g >= bas).length;
    const yukSatir = Object.values(detay.yuk).map(m => {
      const cells = haftalar.map(h => { const gunler = [0, 1, 2, 3, 4].map(i => pGunEkle(h, i)); const top = gunler.reduce((sm, g) => sm + (m.gunler[g] || 0), 0); const isg = haftaIsGunu(h); return isg > 0 ? top / isg : null; });
      const toplam = Object.values(m.gunler).reduce((sm, x) => sm + x, 0);
      return { makine: m.makine, cells, toplam };
    }).sort((a, b) => b.toplam - a.toplam).slice(0, 16);
    const yukPanel = `
    <div class="panel" style="margin-bottom:14px;">
      <div class="panel-head"><h3>${esc(t('proj.loadTitle'))}</h3><span class="sub">${esc(t('proj.loadSub', { scenario: S.senaryo === 'gercek' ? t('proj.scenarioActual') : t('proj.scenarioDefined') }))}</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>${esc(t('proj.colMachine'))}</th>${haftalar.map(h => `<th style="text-align:right;">${esc(fmtDateTR(h).slice(0, 5))}</th>`).join('')}<th style="text-align:right;">${esc(t('proj.colTotalWorkdays'))}</th></tr></thead>
        <tbody>${yukSatir.map(m => `<tr><td>${esc(wcLabel(m.makine))}</td>${m.cells.map(c => `<td class="mono" style="text-align:right;${c === null ? '' : `background:rgba(89,128,166,${Math.min(0.55, c * 0.55).toFixed(2)});`}">${c === null ? '' : Math.round(c * 100)}</td>`).join('')}<td class="mono" style="text-align:right;">${m.toplam.toFixed(1)}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;

    const tatilListe = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
    const tatilPanel = `
    <div class="panel" style="margin-bottom:14px;">
      <div class="panel-head"><h3>${esc(t('proj.holidaysTitle'))}</h3><span class="sub">${esc(t('proj.holidaysSub'))}</span></div>
      <div class="panel-body">
        ${tatilListe.length === 0 ? `<div class="text-muted">${esc(t('proj.holidaysNone'))}</div>` : tatilListe.map(h => `<div style="display:flex;gap:12px;align-items:center;padding:3px 0;font-size:13px;"><span class="mono" style="min-width:90px;">${esc(fmtDateTR(h.date))}</span><span style="flex:1;" class="text-muted">${esc(h.note || '')}</span>${canWrite ? `<button class="btn btn-sm btn-ghost" data-tatil-del="${h.id}">${esc(t('proj.remove'))}</button>` : ''}</div>`).join('')}
        ${canWrite ? `<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;"><input type="date" id="proj-tatil-tarih" style="padding:6px 8px;"><input type="text" id="proj-tatil-not" placeholder="${esc(t('proj.holidayNotePlaceholder'))}" style="padding:6px 8px;min-width:200px;"><button class="btn btn-sm btn-ghost" id="proj-tatil-ekle">${esc(t('proj.addHoliday'))}</button></div>` : ''}
      </div>
    </div>`;

    const yontem = `<div class="panel"><div class="panel-body text-muted" style="font-size:12.5px;line-height:1.65;">${t('proj.methodHtml', { esik: PROJ_ESIK_GUN, min: KAP_AN_MIN_GUN })}</div></div>`;

    container.innerHTML = `
      <div class="module-head"><div><h2>${esc(t('menu.uretim-projeksiyonu'))}</h2>
        <div class="text-muted" style="font-size:13.5px;margin-top:6px;">${esc(t('proj.subtitle'))}</div></div></div>
      ${ust}${uyariPanel}${tablo}${yukPanel}${tatilPanel}${yontem}`;
    bindEvents();
  }

  // --- dağılım kararları: ekle-ya-da-güncelle / varsayılana dön (API) ---
  async function kararKaydet(orderId, sira, dagilim) {
    try {
      const { data } = await decApi.create({ orderId, sequence: Number(sira), distribution: dagilim });
      const i = decisions.findIndex(k => k.orderId === orderId && String(k.sequence) === String(sira));
      if (i >= 0) decisions[i] = data; else decisions.push(data);
      render();
    } catch (err) { toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
  }
  function dagilimDegistir(orderId, sira, key, deger) {
    const veri = hesapla().veri;
    const s = veri.siparisler.find(x => x.id === orderId); const a = s && s.asamalar.find(x => String(x.sira) === String(sira)); if (!a) return;
    const v = Math.max(0, Math.min(100, parseFloat(deger) || 0));
    const digerler = a.aday.filter(c => c.key !== key);
    const digerTop = digerler.reduce((tot, c) => tot + (a.dagilim[c.key] || 0), 0);
    const yeni = {}; yeni[key] = v;
    digerler.forEach(c => { yeni[c.key] = digerTop > 0 ? (a.dagilim[c.key] || 0) / digerTop * (100 - v) : (100 - v) / digerler.length; });
    kararKaydet(orderId, sira, yeni);
  }
  function dagilimOtomatik(orderId, sira) {
    const veri = hesapla().veri;
    const s = veri.siparisler.find(x => x.id === orderId); const a = s && s.asamalar.find(x => String(x.sira) === String(sira)); if (!a) return;
    const top = a.aday.reduce((tot, c) => tot + c.capT, 0); const yeni = {};
    a.aday.forEach(c => { yeni[c.key] = top > 0 ? c.capT / top * 100 : 0; });
    kararKaydet(orderId, sira, yeni);
  }
  async function dagilimSifirla(orderId, sira) {
    const k = projeksiyonDagilimKaydi(decisions, orderId, sira); if (!k) return;
    try {
      await decApi.remove(k.id);
      decisions = decisions.filter(x => x.id !== k.id);
      render();
    } catch (err) { toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
  }
  async function tatilEkle() {
    const tarih = container.querySelector('#proj-tatil-tarih')?.value;
    const not = (container.querySelector('#proj-tatil-not')?.value || '').trim();
    if (!tarih) { toast(t('proj.pickDate'), 'danger'); return; }
    if (holidays.some(h => h.date === tarih)) { toast(t('proj.dateDup'), 'danger'); return; }
    try {
      const { data } = await holApi.create({ date: tarih, note: not || t('proj.defaultHolidayNote') });
      holidays.push(data);
      render();
    } catch (err) { toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
  }
  async function tatilKaldir(id) {
    try {
      await holApi.remove(id);
      holidays = holidays.filter(h => h.id !== id);
      render();
    } catch (err) { toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
  }

  function bindEvents() {
    const bas = container.querySelector('#proj-bas'); if (bas) bas.addEventListener('change', (e) => { S.baslangic = e.target.value; render(); });
    container.querySelectorAll('[data-sen]').forEach(b => b.addEventListener('click', () => { S.senaryo = b.dataset.sen; render(); }));
    container.querySelectorAll('[data-proj-row]').forEach(tr => tr.addEventListener('click', () => { const id = Number(tr.dataset.projRow); if (S.acik.has(id)) S.acik.delete(id); else S.acik.add(id); render(); }));
    if (!canWrite) return;
    container.querySelectorAll('[data-dist]').forEach(inp => inp.addEventListener('change', (e) => { dagilimDegistir(Number(inp.dataset.dist), inp.dataset.sira, inp.dataset.key, e.target.value); }));
    container.querySelectorAll('[data-auto]').forEach(b => b.addEventListener('click', () => dagilimOtomatik(Number(b.dataset.auto), b.dataset.sira)));
    container.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => dagilimSifirla(Number(b.dataset.reset), b.dataset.sira)));
    container.querySelectorAll('[data-tatil-del]').forEach(b => b.addEventListener('click', () => tatilKaldir(Number(b.dataset.tatilDel))));
    const te = container.querySelector('#proj-tatil-ekle'); if (te) te.addEventListener('click', tatilEkle);
  }

  render();
  bindLang(container, render);
}
