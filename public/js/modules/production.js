// Üretim Girişi — yeni tasarım (21.12.2026, docs/yeni-tasarim-brief.md ekran 4; tuval
// UretimGirisi / UretimGirisiTablet / Mobil-UretimGirisi / UretimGirisiSalt). Önceki görünüm:
// v2 kartları (tasarim/Uretim-Girisi-v2.dc.html). Referans mantık: v78 viewUretimGirisi.
// Spec: docs/uretim-girisi-brief.md.
//
// Akış: tarih + vardiya seç → o güne Üretim Planı'nda atanmış işler TABLO satırı olarak gelir
// (kullanıcı iş emri SEÇMEZ — liste machine_plans'tan). Her satır bir üretim KAYDIDIR: kayıt
// yoksa boş satır; aynı vardiyada birden çok operatör kaydı varsa her biri ayrı satır
// (⋯ → "Başka operatör için satır ekle"). Satıra üretilen / fire / operatör; "+ Duruş" ya da
// ⋯ ile duruş ve not girilir. Her satır kendi Kaydet düğmesiyle kaydedilir (karar 21.12:
// toplu kayıt yok, onaylar satır satır). ≤900 px'te aynı satırlar makine kartı olarak çizilir
// (matchMedia; alanlar tek kopya kalsın diye CSS ile gizleme yapılmaz).
//
// Vardiya hedefi Çalışma Saatleri'nden süreye orantılı hesaplanır (core/capacity.js), kayda
// target_quantity olarak yazılır. Kayıt anahtarı (iş emri, tarih, vardiya, operatör) —
// migration 042; ProductionRepository::create() upsert yapar. Seçilen operatörün bu vardiyada
// başka bir kaydı varsa önce onay istenir. Hesaplar yeni tasarımda DEĞİŞMEDİ.
//
// i18n: bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir (tarih / vardiya / taslaklar
// closure'da korunur). Makine / ürün / operasyon adları sunucudan geldiği gibi basılır.

import { resource, request, ValidationError, ApiError, ConflictError } from '../core/api.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, getLang, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDuration, fmtDateTR, fmtPct } from '../core/format.js';
import { shiftRatio, shiftTarget, downtimeMinutes } from '../core/capacity.js';
import { hk, setHk } from '../core/hesapKutusu.js';
import { pageHead, flowStrip, howBox, rowMenu, alertRow, progressBar } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { setLeaveGuard } from '../core/leaveGuard.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const api = resource('production');
const SHIFTS = ['Sabah', 'Öğleden Sonra'];
const SHARED_FROM = '2026-12-24';   // ortak vardiya hedefi başlangıcı — BE ProductionRepository::SHARED_FROM ile aynı   // Mesai BE enum'unda var ama ekranda seçilmez (veride yok)
const NARROW = '(max-width: 900px)';         // bunun altında makine kartları

const DAY_NAMES = {
  tr: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

export async function viewProduction(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let products, centers, ops, operators, reasons, workOrders, plans, entries, wh;
  try {
    [products, centers, ops, operators, reasons, workOrders, plans, entries, wh] = await Promise.all([
      loadLookup('product-codes', mapProduct),
      loadLookup('work-centers', mapNamed),
      loadLookup('operations', mapNamed),
      loadLookup('operators', (o) => ({ id: o.id, code: o.badgeNo, name: o.fullName })),
      loadLookup('downtime-reasons', (r) => ({ id: r.id, name: r.name, isActive: r.isActive })),
      resource('work-orders').listAll().then(r => r.data),
      resource('machine-plans').listAll().then(r => r.data),
      api.listAll().then(r => r.data),
      request('/working-hours').then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewProduction(container) }));
    return;
  }

  const woById = new Map(workOrders.map(w => [w.id, w]));
  const reasonName = (id) => { const r = reasons.byId.get(id); return r ? r.name : ''; };

  // --- görünüm durumu (oturum boyu; render kapanışta korunur) ---
  const now = new Date();
  const autoShift = () => now.getHours() < 13 ? 'Sabah' : 'Öğleden Sonra';
  let date = todayISO();
  let shift = autoShift();
  let shiftManual = false;
  const drafts = new Map();     // satır anahtarı -> form taslağı
  const openX = new Map();      // satır anahtarı -> 'dt' | 'note' (duruş ve not bölümü açık)
  const errors = new Map();     // satır anahtarı -> { code, title, sol }
  const extraNew = new Set();   // plan anahtarı: kaydı olan işe ikinci operatör için boş satır
  const saving = new Set();     // satır anahtarı: kayıt sürüyor (Enter/düğme ikinci kez göndermesin)
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null;
  let cards = !!mq?.matches;
  const viewId = Symbol('ug');
  container.__ugView = viewId;

  // --- türetmeler ---
  const producedByWo = () => {
    const m = new Map();
    for (const e of entries) m.set(e.workOrderId, (m.get(e.workOrderId) || 0) + (e.actualQuantity || 0));
    return m;
  };
  // O gün + o vardiyaya ait, iş emri bağı olan planlar. İş emri silinmişse satır gösterilemez
  // (kalan/operasyon çözülemez) → atlanır.
  const dayPlans = () => plans
    .filter(p => p.date === date && p.workOrderId != null && woById.has(p.workOrderId))
    .sort((a, b) => centers.label(a.workCenterId).localeCompare(centers.label(b.workCenterId), 'tr'));
  // Bir iş emrinin bu tarih+vardiyadaki kayıtları (farklı operatörler → birden çok olabilir).
  const recordsFor = (woId, sh = shift) => entries
    .filter(e => e.workOrderId === woId && e.date === date && e.shift === sh)
    .sort((a, b) => a.id - b.id);

  const key = (plan) => plan.workOrderId + '|' + date + '|' + shift;
  const blankForm = () => ({ uretilen: '', fire: '', operatorId: '', downtimeStart: '', downtimeEnd: '', downtimeReasonId: '', note: '' });
  const recToForm = (r) => ({
    uretilen: r.actualQuantity == null ? '' : String(r.actualQuantity),
    fire: r.scrapQuantity == null ? '' : String(r.scrapQuantity),
    operatorId: r.operatorId != null ? String(r.operatorId) : '',
    downtimeStart: r.downtimeStart || '', downtimeEnd: r.downtimeEnd || '',
    downtimeReasonId: r.downtimeReasonId != null ? String(r.downtimeReasonId) : '',
    note: r.note || '',
  });
  const baseForm = (row) => row.rec ? recToForm(row.rec) : blankForm();
  const form = (row) => drafts.get(row.rk) || baseForm(row);
  const setDraft = (row, patch) => { drafts.set(row.rk, { ...form(row), ...patch }); };
  const differs = (d, b) => Object.keys(b).some(k => String(d[k] ?? '') !== String(b[k] ?? ''));
  const isDirty = (row) => {
    const d = drafts.get(row.rk);
    return !!d && differs(d, baseForm(row));
  };
  // Kaydedilmemiş satır sayısı — bütün tarih ve vardiyalar (taslak anahtarı: iş emri|tarih|
  // vardiya|kayıt id ya da "new"); kayıtla aynı olan taslak sayılmaz.
  const dirtyCount = () => {
    let n = 0;
    for (const [rk, d] of drafts) {
      const id = rk.slice(rk.lastIndexOf('|') + 1);
      const rec = id === 'new' ? null : entries.find(e => String(e.id) === id);
      if (differs(d, rec ? recToForm(rec) : blankForm())) n++;
    }
    return n;
  };
  const hasDt = (f) => !!(f.downtimeStart || f.downtimeEnd || f.downtimeReasonId);

  render();
  bindLang(container, render);
  // Kaydedilmemiş giriş varken başka sayfaya geçmek ya da sekmeyi kapatmak önce sorar
  // (eskiden girilen adetler uyarısız kayboluyordu).
  if (canWrite) setLeaveGuard(container, dirtyCount);
  // Telefon/tablet ↔ masaüstü geçişi: aynı taslaklarla gövde yeniden çizilir. Ekrandan çıkılınca
  // (ya da ekran yeniden açılınca) dinleyici kendini kaldırır.
  if (mq) {
    const onMq = () => {
      if (container.__ugView !== viewId || !container.querySelector('.ug-root')) { mq.removeEventListener('change', onMq); return; }
      cards = mq.matches;
      renderBody();
    };
    mq.addEventListener('change', onMq);
  }

  function render() {
    const lang = getLang();
    const isToday = date === todayISO();
    const dName = DAY_NAMES[lang === 'en' ? 'en' : 'tr'][new Date(date + 'T00:00:00').getDay()];

    const gunun = dayPlans();
    const totTarget = gunun.reduce((s, p) => s + (shiftTarget(wh, shift, p.targetQuantity) || 0), 0);
    const woIds = new Set(gunun.map(p => p.workOrderId));
    const totDone = entries
      .filter(e => e.date === date && e.shift === shift && woIds.has(e.workOrderId))
      .reduce((s, e) => s + (e.actualQuantity || 0), 0);
    const gunPct = totTarget > 0 ? Math.round(totDone / totTarget * 100) : 0;   // hesapKatalog: shiftHeaderPct
    // Sayım (hesap değil): bu vardiyada en az bir kaydı olan iş.
    const girilen = gunun.filter(p => recordsFor(p.workOrderId).length > 0).length;
    const shiftDone = (s) => gunun.length > 0 && gunun.every(p => recordsFor(p.workOrderId, s).length > 0);

    container.innerHTML = '';
    const root = el('div', 'ug-root');
    root.appendChild(pageHead({ title: t('menu.production'), desc: t('ug.desc') }));
    root.appendChild(flowStrip('production', { current: 5, hint: esc(t('ug.flowHint')) }));
    if (!canWrite) root.appendChild(alertRow({ tone: 'ac', html: `<b>${esc(t('ug.roTitle'))}</b> ${esc(t('ug.roBody'))}` }));

    const tools = el('div', 'toolbar ug-tools');
    tools.innerHTML = `
      <div class="ug-day">
        <button type="button" class="btn btn-sm btn-ico" data-day="-1" aria-label="${esc(t('ug.prevDay'))}" title="${esc(t('ug.prevDay'))}">${icon('prev')}</button>
        <input type="date" class="input mono" id="ug-date" value="${esc(date)}" aria-label="${esc(t('field.date'))}">
        <button type="button" class="btn btn-sm btn-ico" data-day="1" aria-label="${esc(t('ug.nextDay'))}" title="${esc(t('ug.nextDay'))}">${icon('next')}</button>
      </div>
      <span class="status-badge ${isToday ? 'accent' : 'neutral'}">${esc((isToday ? t('ug.todayBadge') + ' · ' : '') + dName)}</span>
      <div class="seg" role="radiogroup" aria-label="${esc(t('field.shift'))}">
        ${SHIFTS.map(s => `<label class="seg-opt"><input type="radio" name="ug-shift" value="${esc(s)}"${s === shift ? ' checked' : ''}>${esc(t('shift.' + s))}${shiftDone(s) ? ` <span class="seg-n">✓ ${esc(t('ug.shiftDone'))}</span>` : ''}</label>`).join('')}
      </div>
      <span class="ug-sp"></span>
      ${gunun.length ? `<span class="ug-sum"><b>${esc(t('ug.jobsN', { n: gunun.length }))}</b> ${esc(t('ug.jobsRest', { d: girilen, w: gunun.length - girilen }))}</span>
      <span class="status-badge ${pctTone(gunPct)} ug-pct"${hk('shiftHeaderPct', {
        done: totDone, target: totTarget, pct: gunPct, n: gunun.length, oran: fmtPct(shiftRatio(wh, shift) * 100),
        date, shift: t('shift.' + shift), shiftDb: shift })}>${esc(fmtPct(gunPct))}</span>` : ''}`;
    root.appendChild(tools);

    tools.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => changeDate(addDaysISO(date, Number(b.dataset.day)))));
    tools.querySelector('#ug-date').addEventListener('change', (e) => { if (e.target.value) changeDate(e.target.value); });
    tools.querySelector('.seg').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v || v === shift) return;
      shift = v; shiftManual = shift !== autoShift(); render();
    });

    root.appendChild(el('div', 'ug-body'));
    if (gunun.length) {
      root.appendChild(howBox([
        esc(t('ug.howTarget', { hint: shiftHint() })),
        esc(t('ug.howProgress')),
        esc(t('ug.howDowntime')),
        esc(t('ug.howRows')),
      ]));
    }
    container.appendChild(root);
    renderBody();
  }

  function changeDate(next) {
    date = next;
    // Vardiya seçimi kullanıcı elle değiştirmediyse bugüne dönünce saate göre kalsın.
    if (!shiftManual) shift = autoShift();
    render();
  }

  // Satırlar: her plan için kayıtları (operatör başına bir satır); kayıt yoksa ya da ikinci
  // operatör satırı istendiyse bir boş satır.
  function rowsOf(gunun) {
    const out = [];
    for (const plan of gunun) {
      const recs = recordsFor(plan.workOrderId);
      for (const rec of recs) out.push({ plan, rec, rk: key(plan) + '|' + rec.id, extra: false });
      if (!recs.length || extraNew.has(key(plan))) out.push({ plan, rec: null, rk: key(plan) + '|new', extra: recs.length > 0 });
    }
    return out;
  }

  function renderBody() {
    const host = container.querySelector('.ug-body');
    if (!host) return;
    host.innerHTML = '';
    const gunun = dayPlans();
    if (gunun.length === 0) {
      host.appendChild(emptyState({
        title: t('ug.emptyTitle'), message: t('ug.emptyBody'),
        actionLabel: t('ug.goPlan'), onAction: () => { location.hash = '#machine-plans'; },
      }));
      return;
    }
    const rows = rowsOf(gunun);
    if (cards) {
      const grid = el('div', 'ug-cards');
      for (const r of rows) grid.appendChild(buildRow(r));
      host.appendChild(grid);
      return;
    }
    const wrap = el('div', 'table-wrap ug-wrap');
    const table = el('table', 'table ug-t');
    table.innerHTML = `<thead><tr>
      <th scope="col">${esc(t('ug.colMachineJob'))}</th>
      <th scope="col" class="num">${esc(t('ug.colShiftTarget'))}</th>
      <th scope="col">${esc(t('ug.colWoProgress'))}</th>
      <th scope="col">${esc(t('ug.produced'))}</th>
      <th scope="col">${esc(t('ug.scrap'))}</th>
      <th scope="col">${esc(t('ug.operator'))}</th>
      <th scope="col" aria-label="${esc(t('ug.colActions'))}"></th>
    </tr></thead>`;
    for (const r of rows) table.appendChild(buildRow(r));
    wrap.appendChild(table);
    host.appendChild(wrap);
  }

  // ------- Satır (masaüstü: <tbody> grubu; dar ekran: makine kartı) -------
  function info(row) {
    const { plan, rec } = row;
    const wo = woById.get(plan.workOrderId);
    const produced = producedByWo().get(plan.workOrderId) || 0;
    // Bu kaydın kendi katkısını düşerek "kalan" (bu giriş olmasaydı ne kalırdı).
    const kalan = Math.max(0, (Number(wo.targetQuantity) || 0) - produced + (rec?.actualQuantity || 0));
    // Vardiya hedefi iş emrinde kalan miktarı aşmaz (18 Aralık; BE kayıtta aynı tavanı uygular,
    // migration 058). Kapasite 765, kalan 500 → hedef 500.
    const kapHedef = shiftTarget(wh, shift, plan.targetQuantity);
    let target = kapHedef == null ? null : (kalan > 0 ? Math.min(kapHedef, kalan) : kapHedef);
    // Ortak vardiya hedefi (23 Aralık; BE ProductionRepository::SHARED_FROM): aynı makinede bu
    // vardiyada birden fazla iş emri varsa kapasite paylaşılır, hepsine aynı verim. Kayıtlı
    // satırda BE'nin paylaştırdığı hedef gösterilir; boş satırda paylaşım kayıttan sonra yapılır.
    const ortakN = date >= SHARED_FROM
      ? new Set(dayPlans().filter(p => p.workCenterId === plan.workCenterId).map(p => p.workOrderId)).size : 1;
    if (ortakN >= 2 && rec?.targetQuantity != null) target = Number(rec.targetQuantity);
    // İş emri ilerlemesi (toplam): diğer kayıtlar + bu satırdaki (yazılırken canlı) miktar.
    const woHedef = Number(wo.targetQuantity) || 0;
    const digerUretim = produced - (rec?.actualQuantity || 0);
    return { wo, kalan, kapHedef, target, woHedef, digerUretim, ortakN };
  }

  function buildRow(row) {
    const x = info(row);
    const err = errors.get(row.rk);
    let box;
    if (cards) {
      // Tasarımın tablet kartı: ad + sağda vardiya hedefi · iş emri çubuğu · üç alan · durum ve ⋯ · Kaydet
      box = el('article', 'ug-card');
      box.innerHTML = `
        <div class="ug-card-h">
          <div class="ug-card-t">${nameHtml(row, x)}</div>
          <div class="ug-card-tg"><span class="mono ug-tv">${esc(targetVal(x))}</span><span class="ug-tl">${esc(t('ug.colShiftTarget'))}</span><span class="cell-sub">${esc(targetSub(row, x))}</span></div>
        </div>
        ${progHtml()}
        <div class="ug-card-in">
          <label class="ug-f"><span>${esc(t('ug.produced'))}</span>${qtyHtml(row, 'uretilen', err)}<span class="cell-sub r-wa ug-warn" hidden></span></label>
          <label class="ug-f"><span>${esc(t('ug.scrap'))}</span>${qtyHtml(row, 'fire')}</label>
          <label class="ug-f ug-f-op"><span>${esc(t('ug.operator'))}</span>${opHtml(row)}</label>
        </div>
        ${openX.has(row.rk) ? panelHtml(row) : ''}
        <div class="ug-act"></div>
        <div class="ug-savebar"></div>`;
      if (err) box.insertBefore(errEl(err), box.querySelector('.ug-act'));
    } else {
      box = el('tbody', 'ug-grp');
      box.innerHTML = `<tr class="ug-row">
        <td class="ug-c-m">${nameHtml(row, x)}</td>
        <td class="num">${targetHtml(row, x)}</td>
        <td>${progHtml()}</td>
        <td>${qtyHtml(row, 'uretilen', err)}<span class="cell-sub r-wa ug-warn" hidden></span></td>
        <td>${qtyHtml(row, 'fire')}</td>
        <td>${opHtml(row)}</td>
        <td><div class="ug-act"></div></td>
      </tr>${openX.has(row.rk) ? `<tr class="ug-x"><td colspan="7">${panelHtml(row)}</td></tr>` : ''}`;
      if (err) {
        const tr = el('tr', 'ug-msg');
        const td = el('td');
        td.colSpan = 7;
        td.appendChild(errEl(err));
        tr.appendChild(td);
        box.appendChild(tr);
      }
    }
    box.dataset.rk = row.rk;
    bindRow(box, row, x);
    return box;
  }

  function woLabel(wo) { return 'İE-' + (wo.woNo || '') + (wo.splitLabel ? '/' + wo.splitLabel : ''); }

  function nameHtml(row, x) {
    const prod = products.byId.get(row.plan.productCodeId);
    const sub = [
      esc(ops.label(x.wo.operationId)),
      `<span class="mono">${esc(woLabel(x.wo))}</span>`,
    ].filter(Boolean).join(' · ');
    // Malzeme: kod + tanım (23 Aralık — önce yalnız kod vardı, tanım ipucundaydı)
    const malz = prod?.code
      ? `<span class="cell-sub ug-mat"><span class="mono">${esc(prod.code)}</span>${prod.name ? ` <span class="ug-mat-n" title="${esc(prod.name)}">${esc(prod.name)}</span>` : ''}</span>`
      : '';
    return `<b class="ug-mname">${esc(centers.label(row.plan.workCenterId))}</b>${malz}<span class="cell-sub">${sub}</span><span class="ug-chips">${shiftDoneHtml(row)}${chipsHtml(row)}</span>`;
  }

  // Bu iş emrinin bugünkü girişi, vardiya vardiya (24 Aralık): "Sabah 191 adet ✓ · hedef 191 ·
  // günlük 500" (hedefin altındaysa sarı, ✓ yok). Açık vardiyaya giriş yoksa ama diğerine varsa
  // "Öğleden Sonra girilmedi · kalan 309" (kalan = günlük hedef − bugün girilen). Yalnız kayıtlı
  // girişler; adetler kayıttaki gerçek değerdir, hedefe göre bölünmez.
  function shiftDoneHtml(row) {
    const gunluk = Number(row.plan.targetQuantity) || 0;
    const bugun = entries.filter(e => e.workOrderId === row.plan.workOrderId && e.date === date && SHIFTS.includes(e.shift));
    if (!bugun.length) return '';
    const toplam = bugun.reduce((s, e) => s + (Number(e.actualQuantity) || 0), 0);
    const chip = (tone, txt, ipucu = '') =>
      `<span class="ug-chip ${tone}"><span class="ug-chip-b ug-chip-sh"${ipucu ? ` title="${esc(ipucu)}"` : ''}>${esc(txt)}</span></span>`;
    const out = [];
    let gunlukYazildi = false;
    for (const sh of SHIFTS) {
      const ad = t('shift.' + sh);
      const recs = bugun.filter(e => e.shift === sh);
      if (!recs.length) {
        if (sh !== shift) continue;
        const kalan = gunluk - toplam;
        out.push(chip('', gunluk <= 0 ? t('ug.woShiftNone', { s: ad })
          : kalan > 0 ? t('ug.woShiftNoneLeft', { s: ad, n: fmtTr(kalan) })
          : t('ug.woShiftNoneMet', { s: ad })));
        continue;
      }
      const adet = recs.reduce((s, e) => s + (Number(e.actualQuantity) || 0), 0);
      const hedefli = recs.filter(e => e.targetQuantity != null);
      const hedef = hedefli.reduce((s, e) => s + (Number(e.targetQuantity) || 0), 0);
      const alti = hedefli.length > 0 && adet < hedef;
      const parca = [t(alti ? 'ug.woShiftQtyLow' : 'ug.woShiftQty', { s: ad, n: fmtTr(adet) })];
      if (hedefli.length) parca.push(t('ug.woShiftTarget', { n: fmtTr(hedef) }));
      if (gunluk > 0 && !gunlukYazildi) { parca.push(t('ug.dailyN', { n: fmtTr(gunluk) })); gunlukYazildi = true; }
      const ipucu = recs.map(e => [fmtTr(e.actualQuantity), e.operatorId ? opLabel(e.operatorId) : ''].filter(Boolean).join(' · ')).join('\n');
      out.push(chip(alti ? 'wa' : 'ok', parca.join(' · '), ipucu));
    }
    return out.join('');
  }
  function opLabel(id) { const o = operators.rows.find(x => x.id === id); return o ? (o.name || o.code || '') : ''; }

  function chipsHtml(row) {
    const f = form(row);
    const out = [];
    if (hasDt(f)) {
      const m = downtimeMinutes(f.downtimeStart, f.downtimeEnd, wh);
      const txt = [t('ug.dtChip', { d: m > 0 ? fmtDuration(m) : '—' }), f.downtimeReasonId ? reasonName(Number(f.downtimeReasonId)) : '']
        .filter(Boolean).join(' · ');
      out.push(canWrite
        ? `<span class="ug-chip wa"><button type="button" class="ug-chip-b" data-open="dt">${esc(txt)}</button><button type="button" class="ug-chip-x" data-dt-clear aria-label="${esc(t('ug.dtRemoveAria'))}" title="${esc(t('ug.dtRemoveAria'))}">${icon('close', 12)}</button></span>`
        : `<span class="ug-chip wa"><span class="ug-chip-b">${esc(txt)}</span></span>`);
    }
    if (f.note) {
      const txt = t('ug.noteChip', { s: f.note });
      out.push(canWrite
        ? `<span class="ug-chip"><button type="button" class="ug-chip-b" data-open="note" title="${esc(f.note)}">${esc(txt)}</button></span>`
        : `<span class="ug-chip"><span class="ug-chip-b" title="${esc(f.note)}">${esc(txt)}</span></span>`);
    }
    return out.join('');
  }

  function targetVal(x) { return x.target == null ? '—' : fmtTr(x.target); }
  // Alt satır: hedef iş emrinde kalan adetle sınırlandıysa onu, yoksa günlük plan hedefini söyler.
  function targetSub(row, x) {
    if (x.ortakN >= 2) return t(row.rec ? 'ug.sharedTarget' : 'ug.sharedTargetNew', { n: x.ortakN });
    return (x.kapHedef != null && x.target != null && x.target < x.kapHedef)
      ? t('ug.remWork', { n: fmtTr(x.kalan) })
      : t('ug.dailyN', { n: fmtTr(row.plan.targetQuantity, '—') });
  }
  function targetHtml(row, x) {
    return `<span class="mono ug-tv">${esc(targetVal(x))}</span><span class="cell-sub">${esc(targetSub(row, x))}</span>`;
  }

  function progHtml() {
    return `<div class="ug-wp">${progressBar(0)}<span class="ug-wp-t"><span class="mono ug-wp-n"></span><span class="ug-wp-l"></span></span></div>`;
  }

  function qtyHtml(row, field, err) {
    const f = form(row);
    const cls = field === 'uretilen' ? 'ug-q' : 'ug-s';
    const invalid = field === 'uretilen' && err && /ug\.errNoQty|ug\.errNegative/.test(err.code);
    return `<input type="number" step="any" min="0" inputmode="decimal" class="input mono ${cls}" value="${esc(f[field])}" placeholder="${canWrite ? '0' : '—'}"` +
      ` aria-label="${esc(t(field === 'uretilen' ? 'ug.produced' : 'ug.scrap'))}"${invalid ? ' aria-invalid="true"' : ''}${canWrite ? '' : ' disabled'}>`;
  }

  function opts(list, sel, ph, label = labelOf) {
    return `<option value="">${esc(ph)}</option>` +
      list.map(o => `<option value="${esc(String(o.id))}"${String(o.id) === String(sel) ? ' selected' : ''}>${esc(label(o))}</option>`).join('');
  }

  function opHtml(row) {
    const f = form(row);
    return `<select class="input ug-op" aria-label="${esc(t('ug.operator'))}"${canWrite ? '' : ' disabled'}>${opts(operators.rows, f.operatorId, canWrite ? t('ug.selectPlaceholder') : '—', opName)}</select>`;
  }

  function panelHtml(row) {
    const f = form(row);
    const dis = canWrite ? '' : ' disabled';
    return `<div class="ug-xp">
      <div class="ug-xp-h"><b>${esc(t('ug.xpTitle'))}</b>
        <button type="button" class="btn btn-sm btn-ghost btn-ico ug-xp-x" aria-label="${esc(t('action.close'))}" title="${esc(t('action.close'))}">${icon('close')}</button></div>
      <div class="ug-xp-g">
        <label class="ug-f"><span>${esc(t('ug.dtStart'))}</span><input type="time" class="input mono ug-dts" value="${esc(f.downtimeStart)}"${dis}></label>
        <label class="ug-f"><span>${esc(t('ug.dtEnd'))}</span><input type="time" class="input mono ug-dte" value="${esc(f.downtimeEnd)}"${dis}></label>
        <div class="ug-f ug-f-dur"><span>${esc(t('ug.dtDuration'))}</span><b class="mono ug-dtd"></b></div>
        <label class="ug-f ug-f-w"><span>${esc(t('ug.downtimeReason'))}</span><select class="input ug-dtr"${dis}>${opts(reasons.rows.filter(r => r.isActive || String(r.id) === String(f.downtimeReasonId)), f.downtimeReasonId, t('ug.selectPlaceholder'))}</select></label>
        <label class="ug-f ug-f-w"><span>${esc(t('ug.note'))}</span><input type="text" class="input ug-note" value="${esc(f.note)}" placeholder="${esc(t('ug.notePlaceholder'))}"${dis}></label>
      </div>
      <p class="ug-xp-hint">${esc(t('ug.dtBreakNote'))}</p>
    </div>`;
  }

  function errEl(e) {
    const a = alertRow({ tone: 'da', html: `<b>${esc(e.title)}</b>${e.sol ? ' ' + esc(e.sol) : ''}` });
    a.classList.add('ug-err');
    return a;
  }

  // Satır sonu: değişiklik varsa Kaydet; yoksa kayıtlı satırda hedef durumu, boş satırda "+ Duruş".
  // Kartta Kaydet altta tam genişlik (ug-savebar).
  function actsHtml(row, x) {
    const dirty = canWrite && isDirty(row);
    if (dirty && !cards) {
      return `<button type="button" class="btn btn-sm btn-primary ug-save">${esc(row.rec ? t('ug.update') : t('ug.save'))}</button>`;
    }
    if (row.rec) {
      const reached = x.target != null && row.rec.actualQuantity >= x.target;
      return `<span class="ug-st ${reached ? 'r-ok' : 'r-wa'}">${esc(reached ? t('ug.badgeReached') : t('ug.badgeBelow'))}</span>`;
    }
    if (canWrite && !hasDt(form(row)) && !openX.has(row.rk)) {
      return `<button type="button" class="btn btn-sm btn-ghost ug-dtadd">${icon('plus', 14)}${esc(t('ug.dtShort'))}</button>`;
    }
    return '';
  }

  function menuItems(row) {
    const f = form(row);
    return [
      { label: hasDt(f) ? t('ug.dtEdit') : t('ug.dtAddMenu'), onClick: () => openPanel(row, 'dt') },
      { label: f.note ? t('ug.noteEdit') : t('ug.noteAdd'), onClick: () => openPanel(row, 'note') },
      row.rec && !extraNew.has(key(row.plan)) ? { label: t('ug.addOpRow'), onClick: () => addOpRow(row) } : null,
      isDirty(row) ? { label: t('ug.revert'), onClick: () => revert(row) } : null,
      row.extra ? { label: t('ug.removeRow'), onClick: () => removeExtra(row) } : null,
      row.rec ? { label: t('ug.deleteRecord'), danger: true, onClick: () => removeEntry(row.rec) } : null,
    ];
  }

  // Yazarken girdiler yeniden çizilmez (odak kaybolmasın); yalnız bağımlı parçalar tazelenir.
  function refresh(box, row, x) {
    paintProgress(box, row, x);
    paintWarn(box, row, x);
    paintDuration(box, row);
    const act = box.querySelector('.ug-act');
    act.innerHTML = actsHtml(row, x);
    if (canWrite) act.appendChild(rowMenu(menuItems(row), { label: t('ui.more') }));
    act.querySelector('.ug-save')?.addEventListener('click', () => save(row, box));
    act.querySelector('.ug-dtadd')?.addEventListener('click', () => openPanel(row, 'dt'));
    const bar = box.querySelector('.ug-savebar');
    if (bar) {
      bar.innerHTML = canWrite && isDirty(row)
        ? `<button type="button" class="btn btn-primary ug-save">${esc(row.rec ? t('ug.update') : t('ug.save'))}</button>` : '';
      bar.querySelector('.ug-save')?.addEventListener('click', () => save(row, box));
    }
    const chips = box.querySelector('.ug-chips');
    chips.innerHTML = shiftDoneHtml(row) + chipsHtml(row);
    chips.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openPanel(row, b.dataset.open)));
    chips.querySelector('[data-dt-clear]')?.addEventListener('click', () => {
      setDraft(row, { downtimeStart: '', downtimeEnd: '', downtimeReasonId: '' });
      errors.delete(row.rk);
      if (openX.get(row.rk) === 'dt') openX.delete(row.rk);
      rebuild(row);
    });
  }

  function bindRow(box, row, x) {
    refresh(box, row, x);
    if (!canWrite) return;
    const q = (s) => box.querySelector(s);
    const edit = (patch) => {
      setDraft(row, patch);
      if (errors.delete(row.rk)) {
        box.querySelector('.ug-msg')?.remove();
        box.querySelector('.ug-err')?.remove();
        q('.ug-q')?.removeAttribute('aria-invalid');
      }
      refresh(box, row, x);
    };
    const on = (sel, ev, field) => q(sel)?.addEventListener(ev, (e) => edit({ [field]: e.target.value }));
    on('.ug-q', 'input', 'uretilen');
    on('.ug-s', 'input', 'fire');
    on('.ug-op', 'change', 'operatorId');
    on('.ug-dts', 'input', 'downtimeStart');
    on('.ug-dte', 'input', 'downtimeEnd');
    on('.ug-dtr', 'change', 'downtimeReasonId');
    on('.ug-note', 'input', 'note');
    // Adet alanında Enter = bu satırı kaydet. Kayıt olay bittikten sonra başlar: aynı Enter
    // document'a yayılırken yeni açılan onay penceresini (Enter = onayla) tetiklemesin.
    for (const s of ['.ug-q', '.ug-s']) {
      q(s)?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (isDirty(row)) setTimeout(() => save(row, box), 0);
      });
    }
    q('.ug-xp-x')?.addEventListener('click', () => { openX.delete(row.rk); rebuild(row)?.querySelector('.ug-act .more, .ug-act button')?.focus(); });
  }

  function paintProgress(box, row, x) {
    const f = form(row);
    const v = f.uretilen === '' ? 0 : Number(f.uretilen);
    const toplam = x.digerUretim + (isFinite(v) ? v : 0);
    const pct = x.woHedef > 0 ? Math.min(100, Math.round(toplam / x.woHedef * 100)) : 0;   // hesapKatalog: woProgressEntry
    const kalanAdet = Math.max(0, x.woHedef - toplam);
    const wp = box.querySelector('.ug-wp');
    setHk(wp, 'woProgressEntry', { kayitli: x.digerUretim, bu: isFinite(v) ? v : 0, toplam, target: x.woHedef, pct,
      left: kalanAdet, label: woLabel(x.wo) });
    const bar = wp.querySelector('.pbar');
    bar.classList.toggle('ok', pct >= 100);
    bar.setAttribute('aria-label', t('ui.pct', { n: pct }));
    bar.querySelector('i').style.width = pct + '%';
    wp.querySelector('.ug-wp-n').textContent = fmtTr(toplam) + ' / ' + fmtTr(x.woHedef);
    wp.querySelector('.ug-wp-l').textContent = t('ug.leftN', { n: fmtTr(kalanAdet) });
  }

  function paintWarn(box, row, x) {
    const w = box.querySelector('.ug-warn');
    if (!w) return;
    const f = form(row);
    const v = f.uretilen === '' ? null : Number(f.uretilen);
    const over = v != null && isFinite(v) && v > x.kalan;   // engellemez; uyarı (meşru durum)
    w.hidden = !over;
    w.textContent = over ? t('ug.overShort', { n: fmtTr(x.kalan) }) : '';
    w.title = over ? t('ug.overWarn', { n: fmtTr(x.kalan) }) : '';
  }

  function paintDuration(box, row) {
    const d = box.querySelector('.ug-dtd');
    if (!d) return;
    const f = form(row);
    const m = downtimeMinutes(f.downtimeStart, f.downtimeEnd, wh);
    d.textContent = m > 0 ? fmtDuration(m) : '—';
    d.classList.toggle('r-wa', m > 0);
  }

  function rebuild(row) {
    const old = [...container.querySelectorAll('.ug-body [data-rk]')].find(n => n.dataset.rk === row.rk);
    if (!old) return null;
    const fresh = buildRow(row);
    old.replaceWith(fresh);
    return fresh;
  }

  function boxOf(rk) { return [...container.querySelectorAll('.ug-body [data-rk]')].find(n => n.dataset.rk === rk) || null; }

  function openPanel(row, what) {
    openX.set(row.rk, what);
    const box = rebuild(row);
    box?.querySelector(what === 'note' ? '.ug-note' : '.ug-dts')?.focus();
  }

  function addOpRow(row) {
    extraNew.add(key(row.plan));
    renderBody();
    boxOf(key(row.plan) + '|new')?.querySelector('.ug-q')?.focus();
  }

  function revert(row) {
    drafts.delete(row.rk); errors.delete(row.rk); openX.delete(row.rk);
    rebuild(row);
  }

  function removeExtra(row) {
    extraNew.delete(key(row.plan));
    drafts.delete(row.rk); errors.delete(row.rk); openX.delete(row.rk);
    renderBody();
  }

  // ------- Kaydetme + doğrulama -------
  // Satır başına tek kayıt: istek (ve onay pencereleri) sürerken gelen ikinci Enter/tıklama
  // yok sayılır. Operatörsüz kayıt sunucuda her seferinde yeni satır açtığı için çift gönderim
  // üretimi iki kez sayardı.
  async function save(row, box) {
    if (saving.has(row.rk)) return;
    saving.add(row.rk);
    try { await saveRow(row, box); } finally { saving.delete(row.rk); }
  }

  async function saveRow(row, box) {
    const { plan } = row;
    const k = row.rk;
    const f = form(row);
    const uretilenRaw = String(f.uretilen ?? '').trim();
    // Boş = 0 (referans kaydetUretimGirisi). 0 geçerli değer; operatör zorunlu değil.
    const uretilen = uretilenRaw === '' ? 0 : Number(uretilenRaw);
    const fire = String(f.fire ?? '').trim() === '' ? 0 : Number(f.fire);
    const operatorId = f.operatorId || '';
    const dtStart = f.downtimeStart || '';
    const dtEnd = f.downtimeEnd || '';
    const dtReason = f.downtimeReasonId || '';

    // Yalnız geçersiz sayı ve duruş tutarlılığı engeller (referans uyumu: 0 ve operatörsüz serbest).
    let err = null;
    if (!isFinite(uretilen)) err = { code: 'ug.errNoQty', title: t('ug.errNoQtyTitle'), sol: t('ug.errNoQtySol') };
    else if (uretilen < 0 || fire < 0) err = { code: 'ug.errNegative', title: t('ug.errNegative'), sol: '' };
    else if ((dtStart || dtEnd) && !(dtStart && dtEnd)) err = { code: 'ug.errDtHalf', title: t('ug.errDtHalfTitle'), sol: t('ug.errDtHalfSol') };
    else if (dtStart && dtEnd && toMin(dtEnd) <= toMin(dtStart)) err = { code: 'ug.errDtOrder', title: t('ug.errDtOrderTitle'), sol: t('ug.errDtOrderSol') };
    else if (dtStart && dtEnd && !dtReason) err = { code: 'ug.errDtReason', title: t('ug.errDtReasonTitle'), sol: t('ug.errDtReasonSol') };

    if (err) {
      errors.set(k, err);
      if (err.code.startsWith('ug.errDt')) openX.set(k, 'dt');   // hatalı alan görünsün
      rebuild(row);
      return;
    }
    // Adet 0 ve duruş girilmemiş → engelleme yok, onay iste (Kapasite Analizi bunu "boş satır" sayar).
    if (uretilen <= 0 && !dtStart && !dtEnd) {
      const ok = await confirmDialog({ title: t('ug.zeroConfirmTitle'), body: t('ug.zeroConfirmBody'), confirmLabel: t('action.confirm') });
      if (!ok) return;
    }
    // uretilen > kalan → engelleme YOK (uyarı satırda gösterildi); meşru durum.

    const body = {
      workOrderId: plan.workOrderId, date, shift,
      targetQuantity: shiftTarget(wh, shift, plan.targetQuantity),
      actualQuantity: uretilen, scrapQuantity: fire,
      operatorId: operatorId ? Number(operatorId) : null,
      downtimeStart: dtStart || null, downtimeEnd: dtEnd || null,
      downtimeReasonId: dtReason ? Number(dtReason) : null,
      note: String(f.note ?? '').trim(),
    };

    // Hedef kayıt: satır bir kaydı gösteriyorsa (rec) onun üzerine yazılır — operatör değişse
    // bile. (iş emri, tarih, vardiya, operatör) tekildir (migration 042): seçilen operatörün bu
    // vardiyada BAŞKA bir kaydı varsa onay alınır, o kayıt güncellenir ve bu satırın kaydı
    // silinir (tek satır kalır).
    const rec = row.rec;
    const dup = operatorId
      ? recordsFor(plan.workOrderId).find(e => String(e.operatorId) === String(operatorId) && (!rec || e.id !== rec.id))
      : null;
    if (dup) {
      const ok = await confirmDialog({
        title: t('ug.dupTitle'),
        body: t('ug.dupBody', { date: fmtDateTR(date), shift: t('shift.' + shift), n: fmtTr(dup.actualQuantity) }),
        confirmLabel: t('action.overwrite'),
      });
      if (!ok) return;
    }
    const hedef = dup || rec;   // güncellenecek kayıt (yoksa yeni)

    const btns = [...box.querySelectorAll('.ug-save')];
    btns.forEach(b => { b.disabled = true; b.textContent = t('action.saving'); });
    try {
      let data;
      if (hedef) {
        ({ data } = await api.update(hedef.id, { ...body, updatedAt: hedef.updatedAt }));
        const i = entries.findIndex(e => e.id === hedef.id);
        if (i >= 0) entries[i] = data; else entries.unshift(data);
        if (dup && rec && rec.id !== dup.id) {   // başka operatörün kaydına yazıldı → eskisini kaldır
          await api.remove(rec.id);
          const j = entries.findIndex(e => e.id === rec.id);
          if (j >= 0) entries.splice(j, 1);
        }
        toast(t('ug.updatedToast', { n: fmtTr(data.actualQuantity) }), 'success');
      } else {
        ({ data } = await api.create(body));   // BE upsert eder; anahtar çarpışmasında mevcut döner
        const i = entries.findIndex(e => e.id === data.id);
        if (i >= 0) entries[i] = data; else entries.unshift(data);
        toast(t('ug.savedToast', { n: fmtTr(data.actualQuantity) }), 'success');
      }
      drafts.delete(k); openX.delete(k); errors.delete(k);
      if (hedef) drafts.delete(key(plan) + '|' + hedef.id);   // üzerine yazılan satırın eski taslağı
      if (!rec) extraNew.delete(key(plan));                   // boş satır kayda dönüştü
      render();
    } catch (e) {
      btns.forEach(b => { b.disabled = false; b.textContent = hedef ? t('ug.update') : t('ug.save'); });
      if (e instanceof ValidationError) toast(t('err.VALIDATION'), 'danger');
      else if (e instanceof ConflictError) toast(t('err.STALE'), 'danger');
      else toast(e instanceof ApiError ? e.message : t('err.GENERIC'), 'danger');
    }
  }

  // ------- Silme -------
  async function removeEntry(e) {
    const wo = woById.get(e.workOrderId);
    const ok = await confirmDialog({
      title: t('ug.delTitle'),
      body: t('ug.delBody', {
        wo: wo ? wo.woNo : '#' + e.workOrderId, date: fmtDateTR(e.date), shift: t('shift.' + e.shift),
        op: e.operatorId != null ? (operators.byId.get(e.operatorId)?.name || operators.label(e.operatorId)) : t('ug.noOperator'), n: fmtTr(e.actualQuantity),
      }),
      confirmLabel: t('action.delete'), danger: true,
    });
    if (!ok) return;
    try {
      await api.remove(e.id);
      const i = entries.findIndex(x => x.id === e.id);
      if (i >= 0) entries.splice(i, 1);
      const k = e.workOrderId + '|' + e.date + '|' + e.shift + '|' + e.id;
      drafts.delete(k); openX.delete(k); errors.delete(k);
      toast(t('ug.deletedToast'), 'success');
      render();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
  }

  // ------- küçük yardımcılar -------
  function lang() { return getLang() === 'en' ? 'en' : 'tr'; }
  function labelOf(o) { return [o.code, o.name].filter(Boolean).join(' · ') || ('#' + o.id); }
  // Operatör seçiminde yalnız ad (sicil no listede gösterilmez — brief kuralı; ad yoksa sicil).
  function opName(o) { return o.name || o.code || ('#' + o.id); }
  function shiftHint() {
    const lg = lang();
    const [from, to] = shift === 'Sabah'
      ? [wh?.morningStart, wh?.morningEnd]
      : [wh?.afternoonStart, wh?.afternoonEnd];
    const pct = fmtPct(shiftRatio(wh, shift) * 100);
    const times = (from && to) ? ` (${from}–${to}, ${t('ug.breakDeducted')})` : '';
    return t('ug.shiftHint', { shift: t('shift.' + shift).toLocaleLowerCase(lg), pct }) + times;
  }
}

function el(tag, cls = '', html = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html) n.innerHTML = html;
  return n;
}
// "HH:MM" → dakika (doğrulama karşılaştırması için); boş → -1.
function toMin(hhmm) { if (!hhmm) return -1; const [h, m] = String(hhmm).split(':').map(Number); return (isFinite(h) && isFinite(m)) ? h * 60 + m : -1; }
// Vardiya yüzdesi rozeti: önceki renk eşikleri (≥90 yeşil, ≥60 sarı, altı kırmızı).
function pctTone(pct) { return pct >= 90 ? 'success' : pct >= 60 ? 'warn' : 'danger'; }
function todayISO() { const d = new Date(); return isoOf(d); }
function isoOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function addDaysISO(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoOf(d); }
