// report.js — Üretim Raporu ve Verimlilik ekranlarının paylaştığı parçalar:
// dönem şeridi (günlük/haftalık/aylık + gezinme), renk eşiği, KPI kartı.
// Tarih hesabı yerel yapılır (toISOString YOK). Metinler t() ile; ur.* şerit
// anahtarları (daily/weekly/monthly/prev/next/today) iki ekran arasında ortaktır.

import { t, getLang } from './i18n.js';
import { esc } from './states.js';
import { fmtDateTR } from './format.js';
import { icon } from './icons.js';

export const DAY_NAMES = () => getLang() === 'en'
  ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  : ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
export const MONTHS = () => getLang() === 'en'
  ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  : ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

// --- yerel tarih yardımcıları (toISOString YOK; hafta başı Pazartesi) ---
export function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
export function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
export function mondayOf(d) { const x = startOfDay(d); const off = (x.getDay() + 6) % 7; x.setDate(x.getDate() - off); return x; }
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function fmtISO(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// Renk eşiği: ≥eşik success · ≥eşik−20 warning · altı danger. null → '' (nötr).
export function thresholdClass(pct, threshold) {
  if (pct == null) return '';
  return pct >= threshold ? 'success' : pct >= threshold - 20 ? 'warning' : 'danger';
}

// KPI kartı — etiket + değer(+renk sınıfı) + alt satır. value/detail esc'lenir.
// attrs: kutuya eklenecek nitelikler (ör. hesap kutusu — core/hesapKutusu.js hk()).
export function kpiCard({ title, value, cls = '', detail = '', style = '', attrs = '' }) {
  return `<div class="kpi"${attrs}><div class="kpi-title">${esc(title)}</div>
    <div class="kpi-value ${cls}"${style ? ` style="${style}"` : ''}>${esc(value)}</div>
    <div class="kpi-detail">${esc(detail)}</div></div>`;
}

// Gösterge şeridi (yeni tasarım) — etiket + değer (+ton: ok|wa|da|ac) + alt satır.
// label/value/detail kaçırılır; attrs: kutuya eklenecek nitelikler (ör. hk()).
export function kpiStrip(items) {
  return `<div class="kstrip">${items.map(k => `<div class="kstrip-i"${k.attrs || ''}>
    <span class="kstrip-l">${esc(k.label)}</span>
    <span class="kstrip-v${k.tone ? ' r-' + k.tone : ''}">${esc(k.value)}</span>
    ${k.detail ? `<span class="kstrip-d">${esc(k.detail)}</span>` : ''}</div>`).join('')}</div>`;
}

// Dönem şeridi — mod (günlük/haftalık/aylık) + çapa durumunu kapsar. Örneği MODÜL
// düzeyinde bir kez oluşturun; ekrana dönünce seçili dönem korunur.
export function createPeriodStrip(initialMod = 'gunluk') {
  let MOD = initialMod;   // 'gunluk' | 'haftalik' | 'aylik'
  let ANCHOR = null;      // ISO tarih; null → bugün

  function dates() {
    const anchor = ANCHOR ? parseISO(ANCHOR) : startOfDay(new Date());
    if (MOD === 'gunluk') return [fmtISO(anchor)];
    if (MOD === 'haftalik') { const b = mondayOf(anchor); return Array.from({ length: 7 }, (_, i) => fmtISO(addDays(b, i))); }
    const y = anchor.getFullYear(), m = anchor.getMonth();
    const n = new Date(y, m + 1, 0).getDate();
    return Array.from({ length: n }, (_, i) => fmtISO(new Date(y, m, i + 1)));
  }
  function shift(dir) {
    const anchor = ANCHOR ? parseISO(ANCHOR) : startOfDay(new Date());
    if (MOD === 'gunluk') anchor.setDate(anchor.getDate() + dir);
    else if (MOD === 'haftalik') anchor.setDate(anchor.getDate() + dir * 7);
    else anchor.setMonth(anchor.getMonth() + dir);
    ANCHOR = fmtISO(anchor);
  }
  function title(ds) {
    if (MOD === 'gunluk') { const d = parseISO(ds[0]); return `${fmtDateTR(ds[0])} · ${DAY_NAMES()[d.getDay()]}`; }
    if (MOD === 'haftalik') return `${fmtDateTR(ds[0])} — ${fmtDateTR(ds[ds.length - 1])}`;
    const d = parseISO(ds[0]); return `${MONTHS()[d.getMonth()]} ${d.getFullYear()}`;
  }
  function barHTML(ds) {
    const today = fmtISO(new Date());
    const now = ds.includes(today);
    const modes = [['gunluk', t('ur.daily')], ['haftalik', t('ur.weekly')], ['aylik', t('ur.monthly')]];
    const nowKey = MOD === 'gunluk' ? 'ur.isToday' : MOD === 'haftalik' ? 'ur.isThisWeek' : 'ur.isThisMonth';
    return `
      <div class="toolbar ur-bar">
        <div class="seg" role="radiogroup" aria-label="${esc(t('ur.periodAria'))}">${modes.map(([id, label]) =>
          `<label class="seg-opt"><input type="radio" name="ur-mod" value="${id}"${MOD === id ? ' checked' : ''}>${esc(label)}</label>`).join('')}</div>
        <span class="ur-sp"></span>
        <div class="ur-nav">
          <button type="button" class="btn btn-secondary btn-sm btn-ico" data-nav="prev" aria-label="${esc(t('ur.prev'))}" title="${esc(t('ur.prev'))}">${icon('prev', 16)}</button>
          <span class="ur-period mono">${esc(title(ds))}</span>
          <button type="button" class="btn btn-secondary btn-sm btn-ico" data-nav="next" aria-label="${esc(t('ur.next'))}" title="${esc(t('ur.next'))}">${icon('next', 16)}</button>
        </div>
        ${now ? `<span class="status-badge accent ur-now">${esc(t(nowKey))}</span>`
          : `<button type="button" class="btn btn-ghost btn-sm" data-nav="today">${esc(t('ur.today'))}</button>`}
      </div>`;
  }
  // container.innerHTML barHTML(...) içerdikten sonra çağır; her yeniden çizimde tazele.
  function bind(container, onChange) {
    container.querySelectorAll('input[name="ur-mod"]').forEach(r =>
      r.addEventListener('change', () => { MOD = r.value; onChange(); }));
    container.querySelector('[data-nav="prev"]')?.addEventListener('click', () => { shift(-1); onChange(); });
    container.querySelector('[data-nav="next"]')?.addEventListener('click', () => { shift(1); onChange(); });
    container.querySelector('[data-nav="today"]')?.addEventListener('click', () => { ANCHOR = null; onChange(); });
  }

  return { get mod() { return MOD; }, dates, title, barHTML, bind };
}
