// Yönetim Raporu — üst yönetime gün sonu raporu (docs/yonetim-raporu-brief.md, 17 Aralık).
//
// Adres: #yonetim-raporu?gun=YYYY-MM-DD&bolum=tum|uretim|siparis|hazir|stok|gonder[&goster=u,s,k]
// (18 Aralık: 'hazir' = Sevke Hazır — üretimi bitmiş, sevk edilmemiş siparişler; 'tum'da
// Sipariş İlerleme ile birlikte görünür. Günlük Üretim: planlı + o gün giriş yapılan plan
// dışı iş emirleri, bugün kapananlar işaretli, satır açılınca vardiya/operatör/duruş/not.)
// — e-posta / WhatsApp linkleri doğrudan o günün raporuna gelir (girişten sonra da;
// session.js/login.html hedefi saklar). 'tum' (varsayılan): üç bölüm tek sayfada alt alta;
// 'goster' alıcının seçtiği bölümleri süzer (u=üretim, s=sipariş, k=stok).
// WhatsApp (17 Aralık, Oytun): mesaj = başlık + o günün tam rapor linki (özet satırı yok).
//
//   Günlük Üretim / Sipariş İlerleme → BE özeti (GET management-report): e-postayla AYNI rakam.
//   Stok Durumu → core/stokModel.js (Stok ekranıyla aynı hesap); "gün sonu" = seçilen günün
//                 sonuna kadarki üretim, satınalma girişi ve sayım düzeltmeleri.
//   Gönder & Alıcılar → e-posta (sunucudan, POST management-report), WhatsApp paylaş (wa.me,
//                 "Gönder"e kullanıcı basar), alıcı yönetimi, gönderim günlüğü.

import { resource, request, ApiError, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO, parseISO, addDays } from '../core/report.js';
import { formatPhone } from '../core/phone.js';
import { loadStokData, createStokModel } from '../core/stokModel.js';
import { hk } from '../core/hesapKutusu.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const BOLUMLER = ['tum', 'uretim', 'siparis', 'hazir', 'stok', 'gonder'];
const GOSTER = { u: 'uretim', s: 'siparis', k: 'stok' };
const recApi = resource('report-recipients');

export async function viewYonetimRaporu(container, params = {}) {
  const bugun = fmtISO(new Date());
  const gun = /^\d{4}-\d{2}-\d{2}$/.test(params.gun || '') ? params.gun : bugun;
  const bolum = BOLUMLER.includes(params.bolum) ? params.bolum : 'tum';
  const goster = String(params.goster || 'u,s,k').split(',').map(x => GOSTER[x.trim()]).filter(Boolean);
  const gorunen = goster.length ? goster : Object.values(GOSTER);
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let ozet, meta, recipients = [], dispatches = [], people = [];
  try {
    const r = await request('/management-report?date=' + gun);
    ozet = r.data; meta = r.meta || {};
    if (bolum === 'gonder') {
      [recipients, dispatches, people] = await Promise.all([
        recApi.listAll().then(x => x.data),
        request('/report-dispatches?limit=30').then(x => x.data),
        // Görev Takibi kişileri (ad, telefon, e-posta) — alıcı olarak tek tıkla eklenir.
        resource('task-people').listAll().then(x => x.data).catch(() => []),
      ]);
    }
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewYonetimRaporu(container, params) }));
    return;
  }

  // Stok modeli: yalnız Stok bölümü ya da WhatsApp metni (eksiye düşen sayısı) için, tembel.
  let stok = null;
  async function stokModel() {
    if (stok) return stok;
    const data = await loadStokData();
    const kadar = (d) => !d || String(d).slice(0, 10) <= gun;   // gün sonu: o güne kadarki hareketler
    stok = createStokModel({
      ...data,
      production: data.production.filter(p => kadar(p.date)),
      receipts: data.receipts.filter(r => kadar(r.date)),
      adjustments: data.adjustments.filter(a => kadar(a.date)),
    });
    return stok;
  }
  if (bolum === 'stok' || (bolum === 'tum' && gorunen.includes('stok'))) {
    try { await stokModel(); } catch (err) {
      container.innerHTML = '';
      container.appendChild(errorState({ message: err.message, onRetry: () => viewYonetimRaporu(container, params) }));
      return;
    }
  }

  const gosterParam = bolum === 'tum' && params.goster ? `&goster=${encodeURIComponent(params.goster)}` : '';
  const git = (g, b) => { location.hash = `#yonetim-raporu?gun=${g}&bolum=${b}${b === 'tum' ? gosterParam : ''}`; };
  const linkOf = (b, gs = '') => new URL(`index.html#yonetim-raporu?gun=${gun}&bolum=${b}${gs ? '&goster=' + gs : ''}`, meta.appUrl || location.href).href;

  render();
  bindLang(container, render);

  function render() {
    const tab = (id, key) => `<button class="btn ${bolum === id ? 'btn-primary' : 'btn-ghost'}" data-bolum="${id}">${esc(t(key))}</button>`;
    container.innerHTML = `
      <div class="module-head"><div>
        <h2>${esc(t('yr.title'))}</h2>
        <div class="text-muted" style="font-size:13.5px; margin-top:6px;">${esc(t('yr.subtitle'))}</div>
      </div></div>
      <div class="panel yr-noprint"><div class="panel-body" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <button class="btn btn-ghost" id="yr-prev">← ${esc(t('yr.prevDay'))}</button>
        <input type="date" class="input" id="yr-gun" value="${esc(gun)}" style="width:auto;">
        <button class="btn btn-ghost" id="yr-next"${gun >= bugun ? ' disabled' : ''}>${esc(t('yr.nextDay'))} →</button>
        <span style="flex:1;"></span>
        <button class="btn btn-ghost" id="yr-print">⎙ ${esc(t('yr.print'))}</button>
      </div></div>
      <div class="panel yr-noprint"><div class="panel-body" style="display:flex; gap:8px; flex-wrap:wrap;">
        ${tab('tum', 'yr.tabAll')}${tab('uretim', 'yr.tabProduction')}${tab('siparis', 'yr.tabOrders')}${tab('hazir', 'yr.tabReady')}${tab('stok', 'yr.tabStock')}${tab('gonder', 'yr.tabSend')}
      </div></div>
      <div class="yr-print-head">${esc(t('yr.title'))} · ${esc(fmtDateTR(gun))}</div>
      <div id="yr-body"></div>`;
    const body = container.querySelector('#yr-body');
    const bas = (key) => `<h3 class="yr-section">${esc(t(key))}</h3>`;
    if (bolum === 'tum') body.innerHTML = [
      gorunen.includes('uretim') ? bas('yr.tabProduction') + htmlUretim() : '',
      gorunen.includes('siparis') ? bas('yr.tabOrders') + htmlSiparis() : '',
      gorunen.includes('siparis') ? bas('yr.tabReady') + htmlHazir() : '',
      gorunen.includes('stok') ? bas('yr.tabStock') + htmlStok() : '',
    ].join('');
    else if (bolum === 'uretim') body.innerHTML = htmlUretim();
    else if (bolum === 'siparis') body.innerHTML = htmlSiparis();
    else if (bolum === 'hazir') body.innerHTML = htmlHazir();
    else if (bolum === 'stok') body.innerHTML = htmlStok();
    else renderGonder(body);

    container.querySelectorAll('[data-bolum]').forEach(b => b.addEventListener('click', () => git(gun, b.dataset.bolum)));
    container.querySelector('#yr-gun').addEventListener('change', (e) => { if (e.target.value) git(e.target.value, bolum); });
    container.querySelector('#yr-prev').addEventListener('click', () => git(fmtISO(addDays(parseISO(gun), -1)), bolum));
    container.querySelector('#yr-next').addEventListener('click', () => git(fmtISO(addDays(parseISO(gun), 1)), bolum));
    container.querySelector('#yr-print').addEventListener('click', () => window.print());
    // Günlük Üretim: satır aç/kapa (o günün kayıtları)
    body.querySelectorAll('[data-yr-tog]').forEach(tr => tr.addEventListener('click', () => {
      const det = body.querySelector(`[data-yr-det="${tr.dataset.yrTog}"]`);
      if (!det) return;
      const acik = det.hidden;
      det.hidden = !acik;
      tr.classList.toggle('yr-open', acik);
      const ok = tr.querySelector('.yr-caret'); if (ok) ok.textContent = acik ? '▾' : '▸';
    }));
  }

  // ---------- 1) Günlük Üretim ----------
  function htmlUretim() {
    const { totals: tt, rows } = ozet.production;
    const kutu = (label, val, sub = '', renk = 'var(--color-text)', attrs = '') => `<div class="yr-kpi"${attrs}>
      <div class="yr-kpi-l">${esc(label)}</div><div class="yr-kpi-v" style="color:${renk};">${esc(val)}</div>${sub ? `<div class="yr-kpi-s">${esc(sub)}</div>` : ''}</div>`;
    const kpis = `<div class="yr-kpis">
      ${kutu(t('yr.kPlanned'), fmtTr(tt.planned), t('yr.kPlannedSub', { n: fmtTr(tt.dayTarget) }))}
      ${kutu(t('shift.Sabah'), fmtTr(tt.sabah))}
      ${kutu(t('shift.Öğleden Sonra'), fmtTr(tt.ogle))}
      ${kutu(t('yr.kEntered'), fmtTr(tt.entered), t('yr.kEnteredSub', { p: tt.pct }), pctRenk(tt.pct),
        hk('dayTotalPct', { girilen: tt.plannedEntered, hedef: tt.dayTarget, pct: tt.pct, toplam: tt.entered,
          plansiz: Math.max(0, tt.entered - tt.plannedEntered), date: gun }))}
      ${kutu(t('yr.kClosed'), fmtTr(tt.closed || 0), tt.unplanned ? t('yr.kClosedSub', { n: fmtTr(tt.unplanned) }) : '', tt.closed ? 'var(--color-success)' : 'var(--color-text)')}
    </div>`;
    if (!rows.length) return kpis + `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('yr.noProduction'))}</div></div>`;
    const tire = '<span class="text-muted">—</span>';
    const rozet = (txt, cls) => `<span class="status-badge ${cls}" style="font-size:11px; padding:1px 6px; margin-left:6px;">${esc(txt)}</span>`;
    const KOLON = 9;
    const detay = (r, i) => {
      if (!r.entries.length) return '';
      const kay = r.entries.map(e => `<tr>
        <td>${esc(t('shift.' + e.shift))}</td>
        <td>${e.operator ? esc(e.operator) : tire}</td>
        <td class="mono yr-r">${esc(fmtTr(e.qty))}</td>
        <td class="mono yr-r">${e.scrap ? esc(fmtTr(e.scrap)) : tire}</td>
        <td>${e.dtStart ? `<span class="mono">${esc(e.dtStart)}–${esc(e.dtEnd || '')}</span>${e.reason ? `<div class="yr-sub" style="color:var(--color-danger);">${esc(e.reason)}</div>` : ''}` : tire}</td>
        <td style="white-space:pre-wrap;">${e.note ? esc(e.note) : tire}</td>
      </tr>`).join('');
      return `<tr class="yr-det" data-yr-det="${i}" hidden><td colspan="${KOLON}" style="background:var(--color-neutral-100, #f6f8fa); padding:8px 12px 12px 34px;">
        <table class="table yr-det-t"><thead><tr>
          <th>${esc(t('field.shift'))}</th><th>${esc(t('ug.operator'))}</th><th class="yr-r">${esc(t('ug.produced'))}</th>
          <th class="yr-r">${esc(t('ug.scrap'))}</th><th>${esc(t('yr.cDowntime'))}</th><th>${esc(t('yr.cNote'))}</th>
        </tr></thead><tbody>${kay}</tbody></table></td></tr>`;
    };
    const satir = (r, i) => {
      const durus = r.entries.some(e => e.dtStart), not = r.entries.some(e => e.note);
      const isaret = (durus ? `<span title="${esc(t('yr.hasDowntime'))}" style="margin-left:6px; color:var(--color-danger);">⏸</span>` : '')
        + (not ? `<span title="${esc(t('yr.hasNote'))}" style="margin-left:4px;">💬</span>` : '');
      const acilir = r.entries.length > 0;
      return `<tr${acilir ? ` data-yr-tog="${i}" style="cursor:var(--imlec-el);"` : ''}${r.closedToday ? ' class="yr-closed"' : ''}>
      <td style="width:22px; color:var(--color-neutral-600);">${acilir ? '<span class="yr-caret">▸</span>' : ''}</td>
      <td>${esc(r.center || '—')}</td>
      <td><div style="white-space:nowrap;"><span class="mono">İE-${esc(r.woNo)}</span>${r.closedToday ? rozet(t('yr.closedToday'), 'success') : ''}${!r.planned ? rozet(t('yr.unplanned'), 'neutral') : ''}${isaret}</div>
        <div class="yr-sub">${esc([r.product, r.operation].filter(Boolean).join(' · '))}</div></td>
      <td class="mono yr-r">${r.dayTarget != null ? esc(fmtTr(r.dayTarget)) : tire}</td>
      <td class="mono yr-r">${r.sabah ? esc(fmtTr(r.sabah)) : tire}</td>
      <td class="mono yr-r">${r.ogle ? esc(fmtTr(r.ogle)) : tire}</td>
      <td class="mono yr-r"><b>${esc(fmtTr(r.gun))}</b>${r.dayPct != null ? `<div class="yr-sub" style="color:${pctRenk(r.dayPct)};"${hk('dayPct', {
        gun: r.gun, sabah: r.sabah, ogle: r.ogle, diger: r.diger, hedef: r.dayTarget, pct: r.dayPct, date: gun, label: 'İE-' + r.woNo })}>%${r.dayPct}</div>` : ''}</td>
      <td><div${hk('woProgressDay', { done: r.woDone, target: r.woTarget, pct: r.pct, left: r.left, date: gun, label: 'İE-' + r.woNo })}>${bar(r.pct)}<div class="yr-sub mono">${esc(fmtTr(r.woDone))} / ${esc(fmtTr(r.woTarget))}</div></div></td>
      <td class="mono yr-r">${r.left > 0 ? esc(fmtTr(r.left)) : `<span style="color:var(--color-success);">✓</span>`}</td>
    </tr>` + detay(r, i);
    };
    return kpis + `<div class="text-muted yr-noprint" style="font-size:12.5px; margin:0 0 8px;">${esc(t('yr.prodHint'))}</div>
      <div class="panel"><div class="table-wrap" style="overflow-x:auto;"><table class="table">
      <thead><tr>
        <th></th><th>${esc(t('yr.cMachine'))}</th><th>${esc(t('yr.cWo'))}</th>
        <th class="yr-r">${esc(t('yr.cDayTarget'))}</th><th class="yr-r">${esc(t('shift.Sabah'))}</th>
        <th class="yr-r">${esc(t('shift.Öğleden Sonra'))}</th><th class="yr-r">${esc(t('yr.cDayTotal'))}</th>
        <th style="min-width:150px;">${esc(t('yr.cWoProgress'))}</th><th class="yr-r">${esc(t('yr.cLeft'))}</th>
      </tr></thead><tbody>${rows.map(satir).join('')}</tbody></table></div></div>`;
  }

  // ---------- Sevke Hazır (üretimi bitmiş, sevk edilmemiş siparişler) ----------
  function htmlHazir() {
    const h = ozet.ready || { count: 0, qty: 0, list: [] };
    const gec = h.list.filter(x => x.late).length;
    const kpis = `<div class="yr-kpis">
      <div class="yr-kpi"><div class="yr-kpi-l">${esc(t('yr.kReady'))}</div><div class="yr-kpi-v" style="color:${h.count ? 'var(--color-success)' : 'var(--color-text)'};">${esc(fmtTr(h.count))}</div></div>
      <div class="yr-kpi"><div class="yr-kpi-l">${esc(t('yr.kReadyQty'))}</div><div class="yr-kpi-v">${esc(fmtTr(h.qty))}</div></div>
      <div class="yr-kpi"><div class="yr-kpi-l">${esc(t('yr.kReadyLate'))}</div><div class="yr-kpi-v" style="color:${gec ? 'var(--color-danger)' : 'var(--color-text)'};">${esc(fmtTr(gec))}</div></div>
    </div>`;
    if (!h.list.length) return kpis + `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('yr.noReady'))}</div></div>`;
    const rows = h.list.map(x => `<tr>
      <td class="mono"><b>${esc(x.orderNo)}</b>${x.salesOrderNo && x.salesOrderNo !== x.orderNo ? `<div class="yr-sub">${esc(x.salesOrderNo)}</div>` : ''}</td>
      <td>${esc(x.customer || '—')}</td>
      <td class="mono">${esc(x.product || '—')}</td>
      <td class="mono yr-r">${esc(fmtTr(x.qty))}</td>
      <td class="mono">${x.finishedDate ? esc(fmtDateTR(x.finishedDate)) : '—'}</td>
      <td class="mono"${x.late ? ' style="color:var(--color-danger);"' : ''}>${x.due ? esc(fmtDateTR(x.due)) : '—'}${x.late ? `<div class="yr-sub" style="color:var(--color-danger);">${esc(t('yr.lateTag'))}</div>` : ''}</td>
    </tr>`).join('');
    return kpis + `<div class="text-muted" style="font-size:12.5px; margin:0 0 10px;">${esc(t('yr.readyHint'))}</div>
      <div class="panel"><div class="table-wrap" style="overflow-x:auto;"><table class="table"><thead><tr>
        <th>${esc(t('yr.cOrder'))}</th><th>${esc(t('yr.cCustomer'))}</th><th>${esc(t('yr.cProduct'))}</th>
        <th class="yr-r">${esc(t('yr.cQty'))}</th><th>${esc(t('yr.cFinished'))}</th><th>${esc(t('yr.cDue'))}</th>
      </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  // ---------- 2) Sipariş İlerleme (pano küçük) ----------
  function htmlSiparis() {
    const o = ozet.orders;
    const kpis = `<div class="yr-kpis">
      <div class="yr-kpi"><div class="yr-kpi-l">${esc(t('yr.kOpenOrders'))}</div><div class="yr-kpi-v">${esc(fmtTr(o.count))}</div></div>
      <div class="yr-kpi"${hk('orderAvgPct', { toplam: o.list.reduce((s, x) => s + (Number(x.pct) || 0), 0), n: o.list.length, pct: o.avgPct })}><div class="yr-kpi-l">${esc(t('yr.kAvg'))}</div><div class="yr-kpi-v" style="color:${pctRenk(o.avgPct)};">%${o.avgPct}</div></div>
      <div class="yr-kpi"><div class="yr-kpi-l">${esc(t('yr.kLate'))}</div><div class="yr-kpi-v" style="color:${o.late ? 'var(--color-danger)' : 'var(--color-text)'};">${esc(fmtTr(o.late))}</div></div>
    </div>`;
    if (!o.list.length) return kpis + `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('sr.panoEmpty'))}</div></div>`;
    const ikon = (s) => {
      const [g, c] = s.pct >= 100 ? ['✓', 'var(--color-success)'] : s.pct > 0 ? ['◐', 'var(--color-accent)'] : ['○', 'var(--color-neutral-500)'];
      // done/target BE'den (21 Aralık); eski yanıtta yoksa yalnız yüzde
      const kv = { done: s.done ?? null, target: s.target ?? null, pct: s.pct, date: gun, label: s.operation,
        left: s.target != null ? Math.max(0, (Number(s.target) || 0) - (Number(s.done) || 0)) : null };
      return `<span class="yr-step"${hk('woProgressDay', kv)}><b style="color:${c};">${g}</b> ${esc(s.operation)}${s.pct > 0 && s.pct < 100 ? ` <span class="mono">${s.pct}</span>` : ''}</span>`;
    };
    return kpis + `<div class="panel"><div class="panel-body" style="display:flex; flex-direction:column; gap:12px;">${o.list.map(x => `
      <div class="yr-order">
        <div style="display:flex; align-items:baseline; gap:10px; flex-wrap:wrap;">
          <b class="mono">${esc(x.orderNo)}</b>
          ${x.late ? `<span class="yr-late">${esc(t('sr.panoLate'))}</span>` : ''}
          ${x.noWorkOrders ? `<span class="yr-sub" style="color:var(--color-warning);">${esc(t('sr.panoWaiting'))}</span>` : ''}
          <span class="yr-sub">${esc([x.customer, x.product, t('sr.metaQty', { n: fmtTr(x.qty) }), t('sr.metaDue', { date: x.due ? fmtDateTR(x.due) : '—' })].filter(Boolean).join(' · '))}</span>
          <span style="margin-left:auto;" class="mono"${hk('orderStepsPct', adimSay(x, gun))}><b style="color:${pctRenk(x.pct)};">%${x.pct}</b></span>
        </div>
        <div${hk('orderStepsPct', adimSay(x, gun))}>${bar(x.pct, true)}</div>
        ${x.steps.length ? `<div class="yr-steps">${x.steps.map(ikon).join('')}</div>` : ''}
      </div>`).join('')}</div></div>`;
  }

  // ---------- 3) Stok Durumu ----------
  function htmlStok() {
    const kat = stok.kategoriler();
    const tablo = (baslikKey, codes) => {
      if (!codes.length) return '';
      const rows = codes.map(code => {
        const s = stok.hammaddeSatiri(code);
        const birim = s.kgBazli ? t('stok.kg') : t('stok.piece');
        return `<tr${s.mevcut < 0 ? ' class="yr-neg"' : ''}>
          <td class="mono"><b>${esc(code)}</b></td><td>${esc(stok.descOf(code))}</td>
          <td class="mono yr-r" style="${s.mevcut < 0 ? 'color:var(--color-danger);' : ''}">${esc(fmtTr(s.mevcut))} ${esc(birim)}</td>
          <td class="mono yr-r">${s.satin.toplam > 0 ? esc(fmtTr(s.satin.toplam) + ' ' + birim) : '<span class="text-muted">—</span>'}</td>
          <td class="mono yr-r">${s.gerekli.toplam > 0 ? esc(fmtTr(s.gerekli.toplam) + ' ' + birim) : '<span class="text-muted">—</span>'}</td>
          <td class="mono yr-r"><b style="color:${s.kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)'};">${esc(fmtTr(s.kalan))} ${esc(birim)}</b></td>
        </tr>`;
      }).join('');
      return `<div class="panel"><div class="panel-body" style="font-weight:600;">${esc(t(baslikKey))} (${codes.length})</div>
        <div class="table-wrap" style="overflow-x:auto;"><table class="table"><thead><tr>
          <th>${esc(t('stok.colCode'))}</th><th>${esc(t('stok.colDesc'))}</th>
          <th class="yr-r">${esc(t('stok.colCurrent'))}</th><th class="yr-r">${esc(t('stok.colPurchase'))}</th>
          <th class="yr-r">${esc(t('stok.colNeeded'))}</th><th class="yr-r">${esc(t('stok.colRemain'))}</th>
        </tr></thead><tbody>${rows}</tbody></table></div></div>`;
    };
    const yari = kat['Yarı Mamül'];
    const yariTablo = !yari.length ? '' : `<div class="panel"><div class="panel-body" style="font-weight:600;">${esc(t('stok.tabSemi'))} (${yari.length})</div>
      <div class="table-wrap" style="overflow-x:auto;"><table class="table"><thead><tr>
        <th>${esc(t('stok.colCode'))}</th><th class="yr-r">${esc(t('stok.colSemiProduced'))}</th>
        <th class="yr-r">${esc(t('stok.colSemiNeeded'))}</th><th class="yr-r">${esc(t('stok.colRemain'))}</th>
      </tr></thead><tbody>${yari.map(code => { const y = stok.yariMamulSatiri(code); return `<tr>
        <td class="mono"><b>${esc(code)}</b></td>
        <td class="mono yr-r">${esc(fmtTr(y.uretilen))}</td>
        <td class="mono yr-r">${y.gerekli.toplam > 0 ? esc(fmtTr(y.gerekli.toplam)) : '<span class="text-muted">—</span>'}</td>
        <td class="mono yr-r"><b style="color:${y.kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)'};">${esc(fmtTr(y.kalan))}</b></td>
      </tr>`; }).join('')}</tbody></table></div></div>`;
    return `<div class="text-muted" style="font-size:12.5px; margin:0 0 10px;">${esc(t('yr.stockHint', { date: fmtDateTR(gun) }))}</div>`
      + tablo('stok.tabRaw', kat['Hammadde']) + tablo('stok.tabBought', kat['Satınalınan Malzeme']) + yariTablo;
  }

  // ---------- 4) Gönder & Alıcılar ----------
  function renderGonder(body) {
    const emailAlici = recipients.filter(r => r.isActive && r.viaEmail && r.email);
    const waAlici = recipients.filter(r => r.isActive && r.viaWhatsapp && r.phone);
    // E-posta ayarı yoksa (17 Aralık, Oytun: yalnız WhatsApp) e-posta düğmesi, uyarısı ve
    // günlüğü gösterilmez; ayar yapılınca kendiliğinden görünür.
    const mailVar = !!meta.mailConfigured;
    const evet = (b) => b ? '✓' : '<span class="text-muted">—</span>';
    body.innerHTML = `
      <div class="panel"><div class="panel-body">
        <div style="font-weight:600;">${esc(t('yr.sendTitle', { date: fmtDateTR(gun) }))}</div>
        ${mailVar ? `<div class="text-muted" style="font-size:12.5px; margin:4px 0 12px;">${esc(t('yr.sendHint'))}</div>` : '<div style="height:10px;"></div>'}
        ${mailVar ? `<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          ${canWrite ? `<button class="btn btn-primary" id="yr-mail"${!emailAlici.length ? ' disabled' : ''}>✉ ${esc(t('yr.sendEmail', { n: emailAlici.length }))}</button>` : ''}
          <span class="text-muted" style="font-size:12.5px;">${esc(t('yr.autoHint'))}</span>
        </div>` : ''}
        ${!waAlici.length ? `<div class="text-muted" style="font-size:13px;">${esc(t('yr.noWaRecipients'))}</div>` : ''}
        ${waAlici.length ? `<div style="margin-top:${mailVar ? 14 : 0}px; font-size:13px; font-weight:600;">${esc(t('yr.waTitle'))}</div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:6px;">${waAlici.map(r =>
            `<button class="btn btn-ghost btn-sm" data-wa="${r.id}" style="border-color:#25d366; color:#128c7e;">🟢 ${esc(r.name)}</button>`).join('')}
            <button class="btn btn-ghost btn-sm" id="yr-copy">⧉ ${esc(t('yr.copyText'))}</button></div>` : ''}
      </div></div>

      <div class="panel"><div class="panel-body" style="display:flex; align-items:center; gap:10px;">
        <div style="font-weight:600;">${esc(t('yr.recipients'))} (${recipients.length})</div>
        ${canWrite ? `<button class="btn btn-primary btn-sm" id="yr-add" style="margin-left:auto;">+ ${esc(t('yr.addRecipient'))}</button>` : ''}
      </div>
      ${recipients.length ? `<div class="table-wrap" style="overflow-x:auto;"><table class="table"><thead><tr>
        <th>${esc(t('yr.rName'))}</th><th>${esc(t('yr.rEmail'))}</th><th>${esc(t('yr.rPhone'))}</th>
        <th style="text-align:center;">✉</th><th style="text-align:center;">WA</th>
        <th style="text-align:center;">${esc(t('yr.tabProduction'))}</th><th style="text-align:center;">${esc(t('yr.tabOrders'))}</th><th style="text-align:center;">${esc(t('yr.tabStock'))}</th>
        <th style="text-align:center;">${esc(t('yr.rActive'))}</th>${canWrite ? '<th></th>' : ''}
      </tr></thead><tbody>${recipients.map(r => `<tr${r.isActive ? '' : ' style="opacity:.55;"'}>
        <td>${esc(r.name)}${r.note ? `<div class="yr-sub">${esc(r.note)}</div>` : ''}</td>
        <td>${esc(r.email || '—')}</td><td class="mono">${esc(r.phone ? formatPhone(r.phone) : '—')}</td>
        <td style="text-align:center;">${evet(r.viaEmail)}</td><td style="text-align:center;">${evet(r.viaWhatsapp)}</td>
        <td style="text-align:center;">${evet(r.repProduction)}</td><td style="text-align:center;">${evet(r.repOrders)}</td><td style="text-align:center;">${evet(r.repStock)}</td>
        <td style="text-align:center;">${evet(r.isActive)}</td>
        ${canWrite ? `<td style="text-align:right; white-space:nowrap;"><button class="btn btn-ghost btn-sm" data-edit="${r.id}">${esc(t('action.edit'))}</button>
          <button class="btn btn-ghost btn-sm" data-del="${r.id}" style="color:var(--color-danger);">${esc(t('action.delete'))}</button></td>` : ''}
      </tr>`).join('')}</tbody></table></div>` : `<div class="panel-body text-muted" style="padding-top:0;">${esc(t('yr.noRecipients'))}</div>`}
      </div>

      ${canWrite ? htmlKisiler() : ''}

      ${mailVar || dispatches.length ? `<div class="panel"><div class="panel-body" style="font-weight:600;">${esc(t('yr.log'))}</div>
      ${dispatches.length ? `<div class="table-wrap" style="overflow-x:auto;"><table class="table"><thead><tr>
        <th>${esc(t('yr.lWhen'))}</th><th>${esc(t('yr.lDay'))}</th><th>${esc(t('yr.lTrigger'))}</th><th>${esc(t('yr.rEmail'))}</th><th>${esc(t('yr.lStatus'))}</th>
      </tr></thead><tbody>${dispatches.map(d => `<tr>
        <td class="mono" style="white-space:nowrap;">${esc(fmtDateTR(d.createdAt.slice(0, 10)))} ${esc(d.createdAt.slice(11, 16))}</td>
        <td class="mono">${esc(fmtDateTR(d.reportDate))}</td>
        <td>${esc(d.trigger === 'otomatik' ? t('yr.trAuto') : t('yr.trManual'))}</td>
        <td>${esc(d.address)}</td>
        <td>${d.status === 'gönderildi' ? `<span style="color:var(--color-success);">✓ ${esc(t('yr.stSent'))}</span>`
          : `<span style="color:var(--color-danger);" title="${esc(d.error || '')}">✗ ${esc(t('yr.stError'))}</span><div class="yr-sub">${esc(d.error || '')}</div>`}</td>
      </tr>`).join('')}</tbody></table></div>` : `<div class="panel-body text-muted" style="padding-top:0;">${esc(t('yr.noLog'))}</div>`}
      </div>` : ''}`;

    body.querySelector('#yr-mail')?.addEventListener('click', sendEmail);
    body.querySelector('#yr-add')?.addEventListener('click', () => openRecipient(null));
    body.querySelectorAll('[data-person]').forEach(b => b.addEventListener('click', () => addFromPerson(people.find(p => p.id === Number(b.dataset.person)), b)));
    body.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => openRecipient(recipients.find(r => r.id === Number(b.dataset.edit)))));
    body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => removeRecipient(recipients.find(r => r.id === Number(b.dataset.del)))));
    body.querySelectorAll('[data-wa]').forEach(b => b.addEventListener('click', async () => {
      const r = recipients.find(x => x.id === Number(b.dataset.wa));
      const metin = await whatsappText(r);
      window.open('https://wa.me/' + encodeURIComponent(r.phone) + '?text=' + encodeURIComponent(metin), '_blank', 'noopener');
    }));
    body.querySelector('#yr-copy')?.addEventListener('click', async () => {
      const metin = await whatsappText({ repProduction: true, repOrders: true, repStock: true });
      try { await navigator.clipboard.writeText(metin); toast(t('yr.copied'), 'success'); }
      catch { window.prompt(t('yr.copyText'), metin); }
    });
  }

  // Görev Takibi kişileri: henüz alıcı olmayanlar (telefon / e-posta / ad eşleşmesi yoksa).
  // (function bildirimi: render() bu satırlardan önce çağrılıyor — const olsaydı TDZ.)
  function rakam(x) { return String(x || '').replace(/\D+/g, ''); }
  function aliciMi(p) {
    return recipients.some(r =>
      (p.phone && rakam(r.phone) === rakam(p.phone)) ||
      (p.email && r.email && r.email.toLowerCase() === p.email.toLowerCase()) ||
      r.name.trim().toLocaleLowerCase('tr') === String(p.name || '').trim().toLocaleLowerCase('tr'));
  }
  function htmlKisiler() {
    const aday = people.filter(p => (p.phone || p.email) && !aliciMi(p));
    if (!people.length) return '';
    return `<div class="panel"><div class="panel-body">
      <div style="font-weight:600;">${esc(t('yr.fromPeople'))}</div>
      <div class="text-muted" style="font-size:12.5px; margin:4px 0 10px;">${esc(t('yr.fromPeopleHint'))}</div>
      ${aday.length ? `<div style="display:flex; gap:8px; flex-wrap:wrap;">${aday.map(p => `
        <button class="btn btn-ghost btn-sm" data-person="${p.id}">+ ${esc(p.name)}${p.phone ? ` <span class="mono" style="color:var(--color-neutral-600);">${esc(formatPhone(p.phone))}</span>` : ''}</button>`).join('')}</div>`
        : `<div class="text-muted" style="font-size:13px;">${esc(t('yr.fromPeopleAll'))}</div>`}
    </div></div>`;
  }
  async function addFromPerson(p, btn) {
    if (!p) return;
    if (btn) btn.disabled = true;
    try {
      await recApi.create({ name: p.name, email: p.email || '', phone: p.phone || '',
        viaEmail: !!p.email, viaWhatsapp: !!p.phone, repProduction: true, repOrders: true, repStock: true, isActive: true });
      toast(t('yr.personAdded', { name: p.name }), 'success');
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); return;
    }
    await viewYonetimRaporu(container, { gun, bolum: 'gonder' });
  }

  async function sendEmail() {
    const n = recipients.filter(r => r.isActive && r.viaEmail && r.email).length;
    const ok = await confirmDialog({ title: t('yr.sendEmail', { n }), body: t('yr.sendConfirm', { date: fmtDateTR(gun), n }), confirmLabel: t('yr.send') });
    if (!ok) return;
    const btn = container.querySelector('#yr-mail');
    if (btn) { btn.disabled = true; btn.textContent = t('yr.sending'); }
    try {
      const r = await request('/management-report', { method: 'POST', body: { date: gun } });
      const d = r.data;
      toast(d.failed ? t('yr.sentPartial', { ok: d.sent, bad: d.failed }) : t('yr.sentOk', { n: d.sent }), d.failed ? 'danger' : 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
    await viewYonetimRaporu(container, { gun, bolum: 'gonder' });
  }

  // WhatsApp mesajı (17 Aralık): başlık + o günün tam rapor linki; link alıcının seçtiği
  // bölümleri gösterir. Tıklayan giriş yapar, doğrudan o günün raporu açılır.
  async function whatsappText(r) {
    const gs = [r.repProduction && 'u', r.repOrders && 's', r.repStock && 'k'].filter(Boolean);
    return `*${t('yr.waHead', { date: fmtDateTR(gun) })}*\n${linkOf('tum', gs.length && gs.length < 3 ? gs.join(',') : '')}`;
  }

  function openRecipient(r) {
    const yeni = !r;
    openDrawer({
      title: () => yeni ? t('yr.addRecipient') : t('yr.editRecipient'),
      submitLabel: () => t('action.save'),
      values: r ? { ...r, viaEmail: r.viaEmail ? 1 : 0, viaWhatsapp: r.viaWhatsapp ? 1 : 0, repProduction: r.repProduction ? 1 : 0,
        repOrders: r.repOrders ? 1 : 0, repStock: r.repStock ? 1 : 0, isActive: r.isActive ? 1 : 0 }
        : { name: '', email: '', phone: '', viaEmail: 1, viaWhatsapp: 0, repProduction: 1, repOrders: 1, repStock: 1, isActive: 1, note: '' },
      fields: [
        { name: 'name', label: () => t('yr.rName'), type: 'text', required: true },
        { name: 'email', label: () => t('yr.rEmail'), type: 'text', placeholder: () => 'ad@ozmel.com' },
        { name: 'phone', label: () => t('yr.rPhone'), type: 'phone', help: () => t('yr.rPhoneHelp') },
        { name: 'viaEmail', label: () => t('yr.rViaEmail'), type: 'bool' },
        { name: 'viaWhatsapp', label: () => t('yr.rViaWa'), type: 'bool' },
        { name: 'repProduction', label: () => t('yr.tabProduction'), type: 'bool' },
        { name: 'repOrders', label: () => t('yr.tabOrders'), type: 'bool' },
        { name: 'repStock', label: () => t('yr.tabStock'), type: 'bool' },
        { name: 'isActive', label: () => t('yr.rActive'), type: 'bool' },
        { name: 'note', label: () => t('yr.rNote'), type: 'text' },
      ],
      onSubmit: async (v) => {
        const b = { ...v };
        for (const k of ['viaEmail', 'viaWhatsapp', 'repProduction', 'repOrders', 'repStock', 'isActive']) b[k] = !!Number(v[k]);
        return yeni ? (await recApi.create(b)).data : (await recApi.update(r.id, { ...b, updatedAt: r.updatedAt })).data;
      },
      onSaved: async () => { toast(t('toast.saved'), 'success'); await viewYonetimRaporu(container, { gun, bolum: 'gonder' }); },
    });
  }

  async function removeRecipient(r) {
    if (!r) return;
    const ok = await confirmDialog({ title: t('yr.delTitle'), body: t('yr.delBody', { name: r.name }), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await recApi.remove(r.id); toast(t('toast.deleted'), 'success'); }
    catch (err) { toast(err instanceof ValidationError || err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
    await viewYonetimRaporu(container, { gun, bolum: 'gonder' });
  }
}

// Sipariş % kutusu: biten iş emri / iş emri sayısı (BE ManagementReport::summary ile aynı kural).
// Eski yanıtta adımın done/target'ı yoksa yüzdeden (≥ 100) sayılır.
function adimSay(x, gun) {
  const n = x.steps.length;
  const done = x.steps.filter(s => (s.target != null
    ? (Number(s.target) > 0 && Number(s.done) >= Number(s.target)) : s.pct >= 100)).length;
  return { done, n, pct: x.pct, date: gun, orderNo: x.orderNo };
}

function pctRenk(p) { return p >= 100 ? 'var(--color-success)' : p >= 50 ? 'var(--color-accent-800, var(--color-accent))' : p > 0 ? 'var(--color-warning)' : 'var(--color-neutral-600)'; }
function bar(p, kalin = false) {
  const renk = p >= 100 ? 'var(--color-success)' : p > 0 ? 'var(--color-accent)' : 'var(--color-neutral-300)';
  return `<span class="yr-bar" style="height:${kalin ? 10 : 7}px;"><i style="width:${Math.max(0, Math.min(100, p))}%; background:${renk};"></i></span>`;
}
