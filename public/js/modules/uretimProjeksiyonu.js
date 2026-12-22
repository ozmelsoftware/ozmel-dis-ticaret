// Üretim Projeksiyonu — yeni tasarım (Claude Design, ekran 10; docs/yeni-tasarim-brief.md).
// Açık siparişlerin kalan işini gün gün simüle eder, teslime yetişip yetişmediğini sınıflandırır.
// Hesap: core/projection.js (referansın birebir çevirisi) — yeni tasarımda DEĞİŞMEDİ.
// Görünüm: sonuç cümlesi, durum sayaçları (süzgeç), tablo en geç kalan üstte; "Adımlar" adım /
// makine dağılımını açar. Makine doluluğu ve tatil günleri katlanır kutularda.
// Hammadde uyarıları KAPSAM DIŞI (Faz 2 stok).
import { resource, request, ApiError } from '../core/api.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { toast } from '../core/toast.js';
import { loadLookup, mapNamed, mapProduct } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { shiftWorkMinutes } from '../core/capacity.js';
import { pageHead, counterFilter, summaryBox, howBox, mobileCards } from '../core/ui.js';
import {
  PROJ_ESIK_GUN, KAP_AN_MIN_GUN, toISO, pGunEkle, pTarih, pFarkGun, pIsGunuMu,
  pSonrakiIsGunu, pVarsayilanBaslangic, projeksiyonDagilimKaydi, projeksiyonVeriHazirla,
  projeksiyonSimule, siniflandir,
} from '../core/projection.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
// Oturum boyu modül düzeyinde durum (modüle dönünce / dil değişince korunur).
const S = { baslangic: null, senaryo: 'tanimli', acik: new Set(), filtre: 'all', loadOpen: false, holOpen: false };

const kapSayi = (v) => fmtTr(Math.round(v));
// durum → rozet tonu / sayaç tonu / sıralama
const BADGE = { yeter: 'success', riskli: 'warn', gec: 'danger', hesaplanamaz: 'neutral' };
const WORD = { yeter: 'proj.onSchedule', riskli: 'proj.risky', gec: 'proj.late', hesaplanamaz: 'proj.uncomputable' };
const RANK = { gec: 0, riskli: 1, hesaplanamaz: 2, yeter: 3 };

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

  function page() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.uretim-projeksiyonu'), desc: t('proj.desc') }));
  }
  function empty(title, hint) { page(); container.appendChild(emptyState({ title, message: hint })); }

  // Teslime göre gün farkı (pozitif = geç)
  function fark(bitis, teslim) { return bitis && teslim ? pFarkGun(bitis, teslim) : null; }
  function farkMetin(bitis, teslim) {
    if (!bitis) return t('proj.cannotFinish');
    const f = fark(bitis, teslim);
    return f === null ? '' : f > 0 ? t('proj.daysLate', { n: f }) : f === 0 ? t('proj.onTime') : t('proj.daysEarly', { n: -f });
  }
  // En uzun süren adım (gösterilen senaryoda): { sira, op, gun }
  function enUzun(s, sim) {
    const r = sim.sonuc[s.id]; if (!r) return null;
    let en = null, enSure = -1;
    r.asamalar.forEach(a => { if (a.bas && a.bit) { const d = pFarkGun(a.bit, a.bas); if (d > enSure) { enSure = d; en = a; } } });
    const asama = en && s.asamalar.find(x => String(x.sira) === String(en.sira));
    return asama ? { a: asama, gun: enSure + 1 } : null;
  }
  function etkinKap(a) {
    return a.aday.filter(c => (a.dagilim[c.key] || 0) > 0).reduce((tot, c) => tot + (S.senaryo === 'gercek' ? c.capG : c.capT), 0);
  }
  const adimAd = (a) => `${a.sira}. ${opLabel(a.op)}`;

  function render() {
    if (orders.length === 0) return empty(t('proj.emptyNoOrderT'), t('proj.emptyNoOrderH'));
    if (!(shiftWorkMinutes(wh).total > 0)) return empty(t('proj.emptyNoWhT'), t('proj.emptyNoWhH'));
    const { bas, veri, sT, sG, durum, detay } = hesapla();
    if (veri.siparisler.length === 0) return empty(t('proj.emptyNoWorkT'), t('proj.emptyNoWorkH'));

    const diger = S.senaryo === 'gercek' ? sT : sG;
    const senAd = t(S.senaryo === 'gercek' ? 'proj.scenarioActual' : 'proj.scenarioDefined');
    const say = (k) => veri.siparisler.filter(s => durum[s.id] === k).length;
    const satirlar = veri.siparisler.map(s => {
      const bitis = s.hesaplanamaz ? null : detay.sonuc[s.id].bitis;
      return { s, d: durum[s.id], bitis, f: s.hesaplanamaz ? null : fark(bitis, s.teslim) };
    }).sort((x, y) => RANK[x.d] - RANK[y.d]
      || (x.d === 'gec' ? ((y.bitis ? y.f ?? -1e9 : 1e9) - (x.bitis ? x.f ?? -1e9 : 1e9)) : 0)
      || (x.s.teslim || '9999').localeCompare(y.s.teslim || '9999') || String(x.s.no).localeCompare(String(y.s.no), 'tr'));
    const gorunen = S.filtre === 'all' ? satirlar : satirlar.filter(r => r.d === S.filtre);

    page();
    container.insertAdjacentHTML('beforeend', `
      <div class="toolbar proj-bar">
        <label class="proj-lbl" for="proj-bas">${esc(t('proj.startDate'))}</label>
        <input type="date" id="proj-bas" class="input mono" value="${bas}">
        <span class="proj-hint">${esc(t('proj.startHint'))}</span>
        <span class="ur-sp"></span>
        <span class="proj-lbl" id="proj-sen-l">${esc(t('proj.scenarioLabel'))}</span>
        <div class="seg" role="radiogroup" aria-labelledby="proj-sen-l">
          ${['tanimli', 'gercek'].map(v => `<label class="seg-opt"><input type="radio" name="proj-sen" value="${v}" ${S.senaryo === v ? 'checked' : ''}><span>${esc(t(v === 'gercek' ? 'proj.scenarioActual' : 'proj.scenarioDefined'))}</span></label>`).join('')}
        </div>
      </div>`);
    container.appendChild(summaryBox(sentence(satirlar, detay), { label: t('proj.sumLabel', { s: senAd }) }));
    const n = { yeter: say('yeter'), riskli: say('riskli'), gec: say('gec'), hesaplanamaz: say('hesaplanamaz') };
    container.appendChild(counterFilter({
      active: S.filtre,
      items: [
        { id: 'all', n: veri.siparisler.length, label: t('proj.cAll'), desc: t('proj.cAllD') },
        { id: 'yeter', n: n.yeter, label: t('proj.onSchedule'), desc: t('proj.cOkD'), tone: n.yeter ? 'ok' : '' },
        { id: 'riskli', n: n.riskli, label: t('proj.risky'), desc: t('proj.cRiskyD'), tone: n.riskli ? 'wa' : '' },
        { id: 'gec', n: n.gec, label: t('proj.late'), desc: t('proj.cLateD'), tone: n.gec ? 'da' : '' },
        { id: 'hesaplanamaz', n: n.hesaplanamaz, label: t('proj.uncomputable'), desc: t('proj.cNoneD') },
      ],
      onChange: (id) => { S.filtre = id; render(); },
    }));

    const sec = document.createElement('div');
    sec.className = 'proj-sec has-cards';
    sec.innerHTML = gorunen.length === 0 ? '' : `<div class="table-wrap"><table class="table proj-t">
      <thead><tr>
        <th scope="col">${esc(t('proj.colOrderProduct'))}</th>
        <th scope="col" class="num">${esc(t('proj.colQty'))}</th>
        <th scope="col">${esc(t('proj.colDelivery'))}</th>
        <th scope="col">${esc(t('proj.colFinish'))}</th>
        <th scope="col">${esc(t('proj.colWhy'))}</th>
        <th scope="col">${esc(t('proj.colStatus'))}</th>
        <th scope="col"><span class="proj-sr">${esc(t('proj.steps'))}</span></th>
      </tr></thead>
      <tbody>${gorunen.map(r => {
        const acik = S.acik.has(r.s.id);
        return `<tr class="proj-row${acik ? ' is-open' : ''}" data-proj-row="${r.s.id}">
          <td><span class="mono"><b>${esc(r.s.no)}</b></span><span class="cell-sub mono">${esc(prodCode(r.s.urun))}</span></td>
          <td class="num"><span class="mono">${esc(fmtTr(r.s.hedef))}</span></td>
          <td>${teslimHtml(r.s)}</td>
          <td>${bitisHtml(r, diger)}</td>
          <td>${nedenHtml(r, detay)}</td>
          <td><span class="status-badge ${BADGE[r.d]}">${esc(t(WORD[r.d]))}</span></td>
          <td class="proj-act">${stepsBtn(r.s.id, acik)}</td>
        </tr>${acik ? `<tr class="proj-det"><td colspan="7">${detayHtml(r.s, detay)}</td></tr>` : ''}`;
      }).join('')}</tbody>
    </table></div>`;
    if (gorunen.length === 0) sec.appendChild(emptyState({ title: t('proj.emptyFilterT'), message: t('proj.emptyFilterH') }));
    else {
      const cards = mobileCards(gorunen, {
        rowId: (r) => r.s.id,
        title: (r) => `<span class="mono"><b>${esc(r.s.no)}</b></span>`,
        sub: (r) => `<span class="mono">${esc(prodCode(r.s.urun))}</span>`,
        aside: (r) => stepsBtn(r.s.id, S.acik.has(r.s.id)),
        fields: [
          { label: () => t('proj.colQty'), html: (r) => `<span class="mono">${esc(fmtTr(r.s.hedef))}</span>` },
          { label: () => t('proj.colDelivery'), html: (r) => teslimHtml(r.s) },
          { label: () => t('proj.colFinish'), html: (r) => bitisHtml(r, diger), wide: true },
          { label: () => t('proj.colWhy'), html: (r) => nedenHtml(r, detay), wide: true },
          { label: () => t('proj.colStatus'), html: (r) => `<span class="status-badge ${BADGE[r.d]}">${esc(t(WORD[r.d]))}</span>` },
        ],
      });
      gorunen.forEach(r => {
        if (!S.acik.has(r.s.id)) return;
        const card = cards.querySelector(`.mcard[data-id="${r.s.id}"]`);
        if (card) card.insertAdjacentHTML('beforeend', `<div class="proj-mdet">${detayHtml(r.s, detay)}</div>`);
      });
      sec.appendChild(cards);
    }
    container.appendChild(sec);

    container.appendChild(howBox([
      `${t('proj.how1')}`,
      `${t('proj.how2', { min: KAP_AN_MIN_GUN })}`,
      `${t('proj.how3')}`,
      `${t('proj.how4', { esik: PROJ_ESIK_GUN })}`,
    ], { title: t('proj.howTitle') }));
    container.appendChild(loadBox(bas, detay, senAd));
    container.appendChild(holidayBox());
    bindEvents();
  }

  // Sonuç cümlesi — sayılar sözlük metnine kaçırılarak girer.
  function sentence(satirlar, detay) {
    const b = (s, cls = '') => `<b${cls ? ` class="${cls}"` : ''}>${esc(s)}</b>`;
    const by = (k) => satirlar.filter(r => r.d === k);
    const parts = [];
    const ok = by('yeter').length, risk = by('riskli').length, gec = by('gec'), yok = by('hesaplanamaz').length;
    if (ok) parts.push(b(t('proj.sumOk', { n: ok }), 'r-ok'));
    if (risk) parts.push(b(t('proj.sumRisky', { n: risk }), 'r-wa') + ' ' + esc(t('proj.sumRiskyWhy')));
    if (gec.length) {
      const fs = gec.map(r => r.f).filter(f => f !== null && f > 0);
      const rng = fs.length ? (Math.min(...fs) === Math.max(...fs) ? t('proj.sumRange1', { n: fs[0] }) : t('proj.sumRange', { a: Math.min(...fs), b: Math.max(...fs) })) : '';
      parts.push(b(t('proj.sumLate', { n: gec.length }), 'r-da') + (rng ? ' ' + esc(rng) : ''));
    }
    if (yok) parts.push(esc(t('proj.sumNone', { n: yok })));
    let txt = esc(t('proj.sumHead', { n: satirlar.length })) + ' ' + parts.join(', ') + '.';
    // Gecikmenin biriktiği adımlar: geç kalan siparişlerin en uzun adımı, en az 2 siparişte ortak olan (en çok 2)
    const sayac = new Map();
    gec.forEach(r => { const u = enUzun(r.s, detay); if (u) sayac.set(u.a.op, (sayac.get(u.a.op) || 0) + 1); });
    const ortak = [...sayac].filter(([, c]) => c >= 2).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([op]) => b(opLabel(op)));
    if (ortak.length) txt += ' ' + t(ortak.length > 1 ? 'proj.sumNeck2' : 'proj.sumNeck1', { a: ortak[0], b: ortak[1] || '' });
    return txt;
  }

  function stepsBtn(id, acik) {
    return `<button type="button" class="btn btn-ghost btn-sm proj-steps" data-steps="${id}" aria-expanded="${acik ? 'true' : 'false'}">${esc(t('proj.steps'))} ${acik ? '▴' : '▾'}</button>`;
  }
  function teslimHtml(s) {
    if (!s.teslim) return '<span class="text-muted">—</span>';
    return `<span class="mono${s.teslim < todayISO ? ' r-da' : ''}">${esc(fmtDateTR(s.teslim))}</span>`;
  }
  function bitisHtml(r, diger) {
    if (r.s.hesaplanamaz) return '<span class="text-muted">—</span>';
    if (!r.bitis) return `<span class="status-badge danger">${esc(t('proj.cannotFinish'))}</span>`;
    const notlar = [];
    if (r.f !== null) notlar.push(`<span class="${r.f > 0 ? 'r-da' : 'r-ok'}">${esc(farkMetin(r.bitis, r.s.teslim))}</span>`);
    const ob = diger.sonuc[r.s.id]?.bitis ?? null;
    if (ob !== r.bitis) {
      const other = t(S.senaryo === 'gercek' ? 'proj.altDefined' : 'proj.altActual', { v: ob ? (r.s.teslim ? farkMetin(ob, r.s.teslim) : fmtDateTR(ob)) : t('proj.cannotFinish') });
      notlar.push(esc(other));
    }
    if (r.s.teslim && r.s.teslim < todayISO) notlar.push(esc(t('proj.deliveryPassed')));
    return `<span class="mono">${esc(fmtDateTR(r.bitis))}</span>${notlar.length ? `<span class="cell-sub">${notlar.join(' · ')}</span>` : ''}`;
  }
  function nedenHtml(r, sim) {
    if (r.s.hesaplanamaz) return `<span class="r-da">${esc(t('proj.whyNoCap', { steps: r.s.eksikKapasite.map(e => `${e.sira}. ${opLabel(e.op)}`).join(', ') }))}</span>`;
    if (r.d === 'yeter') return '<span class="text-muted">—</span>';
    const u = enUzun(r.s, sim);
    if (!u) return '<span class="text-muted">—</span>';
    const kap = etkinKap(u.a);
    return `${t('proj.whyStep', { n: esc(u.a.sira), op: `<b>${esc(opLabel(u.a.op))}</b>`, d: esc(t('proj.daysN', { n: u.gun })) })}` +
      (kap ? `<span class="cell-sub">${esc(t('proj.whyCap', { n: kapSayi(kap) }))}</span>` : '');
  }

  // Adım tablosu (Adımlar ▾): kalan, makine dağılımı (alternatif makineler arasında %), kapasite, tarih
  function detayHtml(s, sim) {
    const sn = sim.sonuc[s.id];
    return `${s.hesaplanamaz ? `<p class="proj-det-w r-da">${esc(t('proj.uncomputableSteps', { steps: s.eksikKapasite.map(e => `${e.sira}. ${opLabel(e.op)}`).join(', ') }))}</p>` : ''}
      <div class="table-wrap"><table class="table proj-st"><thead><tr><th scope="col">${esc(t('proj.colStep'))}</th><th scope="col" class="num">${esc(t('proj.colRemaining'))}</th><th scope="col">${esc(t('proj.colDistribution'))}</th><th scope="col" class="num">${esc(t('proj.colDailyCap'))}</th><th scope="col">${esc(t('proj.colStart'))}</th><th scope="col">${esc(t('proj.colStepFinish'))}</th><th scope="col">${esc(t('proj.colNote'))}</th></tr></thead><tbody>
      ${s.asamalar.map(a => {
        const r = sn && sn.asamalar.find(x => String(x.sira) === String(a.sira));
        const ek = etkinKap(a);
        const dagilimHtml = a.kapasitesiz ? `<span class="r-da">${esc(t('proj.capUndefined'))}</span>`
          : a.aday.length === 1 ? esc(wcLabel(a.aday[0].makine))
          : `<div class="proj-dist">${a.aday.map(c => `<label class="proj-dist-r"><input type="number" class="input mono proj-pct" min="0" max="100" step="5" value="${Math.round(a.dagilim[c.key] || 0)}" ${canWrite ? '' : 'disabled'} data-dist="${s.id}" data-sira="${esc(String(a.sira))}" data-key="${esc(c.key)}" aria-label="${esc(wcLabel(c.makine))} %"><span>% ${esc(wcLabel(c.makine))}</span> <span class="text-muted">(${kapSayi(S.senaryo === 'gercek' ? c.capG : c.capT)}/${esc(t('proj.perDay'))})</span></label>`).join('')}
            ${canWrite ? `<div class="proj-dist-a"><button type="button" class="btn btn-sm btn-ghost" data-auto="${s.id}" data-sira="${esc(String(a.sira))}">${esc(t('proj.byCapacity'))}</button>${projeksiyonDagilimKaydi(decisions, s.id, a.sira) ? `<button type="button" class="btn btn-sm btn-ghost" data-reset="${s.id}" data-sira="${esc(String(a.sira))}">${esc(t('proj.toDefault'))}</button>` : ''}</div>` : ''}</div>`;
        const notlar = [];
        if (a.kalan <= 0) notlar.push(t('proj.noteDone'));
        else if (!a.kapasitesiz && !a.aday.some(c => c.gecmis)) notlar.push(t('proj.noteNoHistory'));
        if (a.kaynak === 'rota' && a.kalan > 0) notlar.push(t('proj.noteFromRoute'));
        return `<tr${a.kalan <= 0 ? ' class="is-done"' : ''}><td>${esc(adimAd(a))}</td><td class="num"><span class="mono">${kapSayi(a.kalan)}</span></td><td>${dagilimHtml}</td>
          <td class="num"><span class="mono">${ek ? kapSayi(ek) : '—'}</span></td><td class="mono">${r && r.bas ? esc(fmtDateTR(r.bas)) : '—'}</td><td class="mono">${r && r.bit ? esc(fmtDateTR(r.bit)) : (a.kalan > 0 ? '—' : '')}</td><td class="text-muted">${esc(notlar.join(' · '))}</td></tr>`;
      }).join('')}
      </tbody></table></div>`;
  }

  // Makine doluluğu (gösterilen senaryo): başlangıç haftasından 8 hafta — katlanır
  function loadBox(bas, detay, senAd) {
    const pzt = (iso) => { const d = pTarih(iso); const g = (d.getDay() + 6) % 7; d.setDate(d.getDate() - g); return toISO(d); };
    const haftalar = Array.from({ length: 8 }, (_, i) => pGunEkle(pzt(bas), i * 7));
    const ts = tatilSet();
    const haftaIsGunu = (h) => [0, 1, 2, 3, 4].map(i => pGunEkle(h, i)).filter(g => pIsGunuMu(g, ts) && g >= bas).length;
    const yukSatir = Object.values(detay.yuk).map(m => {
      const cells = haftalar.map(h => { const gunler = [0, 1, 2, 3, 4].map(i => pGunEkle(h, i)); const top = gunler.reduce((sm, g) => sm + (m.gunler[g] || 0), 0); const isg = haftaIsGunu(h); return isg > 0 ? top / isg : null; });
      const toplam = Object.values(m.gunler).reduce((sm, x) => sm + x, 0);
      return { makine: m.makine, cells, toplam };
    }).sort((a, b) => b.toplam - a.toplam).slice(0, 16);
    const lv = (c) => c >= 0.9 ? 'l4' : c >= 0.6 ? 'l3' : c >= 0.3 ? 'l2' : c > 0 ? 'l1' : '';
    const html = `<p class="proj-note">${esc(t('proj.loadSub', { scenario: senAd }))}</p>
      <div class="table-wrap"><table class="table proj-lt">
        <thead><tr><th scope="col">${esc(t('proj.colMachine'))}</th>${haftalar.map(h => `<th scope="col" class="num">${esc(fmtDateTR(h).slice(0, 5))}</th>`).join('')}<th scope="col" class="num">${esc(t('proj.colTotalWorkdays'))}</th></tr></thead>
        <tbody>${yukSatir.map(m => `<tr><td>${esc(wcLabel(m.makine))}</td>${m.cells.map(c => `<td class="num mono${c === null ? '' : ' proj-h ' + lv(c)}">${c === null ? '' : Math.round(c * 100)}</td>`).join('')}<td class="num mono">${m.toplam.toFixed(1)}</td></tr>`).join('')}</tbody>
      </table></div>`;
    const d = howBox([html], { title: t('proj.loadTitle'), open: S.loadOpen });
    d.classList.add('proj-more');
    d.addEventListener('toggle', () => { S.loadOpen = d.open; });
    return d;
  }

  // Tatil günleri — katlanır; ekle / kaldır (holidays API)
  function holidayBox() {
    const tatilListe = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
    const items = [
      `<span class="proj-note">${esc(t('proj.holidaysSub'))}</span>`,
      tatilListe.length === 0 ? `<span class="text-muted">${esc(t('proj.holidaysNone'))}</span>`
        : `<ul class="ka-exc-list">${tatilListe.map(h => `<li><span><span class="mono">${esc(fmtDateTR(h.date))}</span>${h.note ? ' · ' + esc(h.note) : ''}</span>${canWrite ? `<button type="button" class="btn btn-sm btn-ghost" data-tatil-del="${h.id}">${esc(t('proj.remove'))}</button>` : ''}</li>`).join('')}</ul>`,
    ];
    if (canWrite) items.push(`<div class="ka-exc-form"><input type="date" id="proj-tatil-tarih" class="input mono" aria-label="${esc(t('proj.holidayDate'))}"><input type="text" id="proj-tatil-not" class="input" placeholder="${esc(t('proj.holidayNotePlaceholder'))}" aria-label="${esc(t('proj.holidayNotePlaceholder'))}"><button type="button" class="btn btn-sm btn-secondary" id="proj-tatil-ekle">${esc(t('proj.addHoliday'))}</button></div>`);
    const d = howBox(items, { title: t('proj.holidaysSum', { n: tatilListe.length }), open: S.holOpen });
    d.classList.add('proj-more', 'ka-exc');
    d.addEventListener('toggle', () => { S.holOpen = d.open; });
    return d;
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
  // Kaldırma/sıfırlama önce onay sorar ve sonucu bildirir (diğer silmelerle aynı).
  async function dagilimSifirla(orderId, sira) {
    const k = projeksiyonDagilimKaydi(decisions, orderId, sira); if (!k) return;
    if (!await confirmDialog({ title: t('proj.resetTitle'), body: t('proj.resetBody'), confirmLabel: t('proj.toDefault'), danger: true })) return;
    try {
      await decApi.remove(k.id);
      decisions = decisions.filter(x => x.id !== k.id);
      render();
      toast(t('proj.resetDone'), 'success');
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
    const h = holidays.find(x => x.id === id); if (!h) return;
    const ok = await confirmDialog({ title: t('proj.holidayRemoveTitle'),
      body: t('proj.holidayRemoveBody', { date: fmtDateTR(h.date) + (h.note ? ' · ' + h.note : '') }),
      confirmLabel: t('proj.remove'), danger: true });
    if (!ok) return;
    try {
      await holApi.remove(id);
      holidays = holidays.filter(x => x.id !== id);
      render();
      toast(t('proj.holidayRemoved'), 'success');
    } catch (err) { toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
  }

  function bindEvents() {
    const bas = container.querySelector('#proj-bas'); if (bas) bas.addEventListener('change', (e) => { S.baslangic = e.target.value; render(); });
    container.querySelectorAll('input[name="proj-sen"]').forEach(r => r.addEventListener('change', () => { S.senaryo = r.value; render(); }));
    const toggle = (id) => { if (S.acik.has(id)) S.acik.delete(id); else S.acik.add(id); render(); };
    container.querySelectorAll('[data-steps]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); toggle(Number(b.dataset.steps)); }));
    container.querySelectorAll('[data-proj-row]').forEach(tr => tr.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, [data-hk]')) return;
      toggle(Number(tr.dataset.projRow));
    }));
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
