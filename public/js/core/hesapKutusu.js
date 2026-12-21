// hesapKutusu.js — "Nasıl hesaplandı" kutusu (docs/hesap-kutusu-brief.md, 21 Aralık).
//
// İlerleme çubuğu / yüzde öğesine hk(tür, değerler) ile nitelik eklenir; imleç üstüne
// gelince (dokunmatikte dokununca, klavyede odakla) kutu açılır: başlık, formül (gerçek
// sayılarla), veri kaynakları, notlar; yöneticiye (adminLevel ≥ 1) ek olarak alınan veriler
// ("Sayfa → Alan: hangi kayıtlar") ve genel formül (yuvarlama, sınırlar). Kod, tablo ya da
// dosya adı gösterilmez. Metinler core/hesapKatalog.js + i18n (hk.*).
//
// Kutular BUGÜNKÜ formülü anlatır. Bir formül değişirse katalog metni de güncellenir
// (hesap satırında "// hesapKatalog: <tür>" yorumu durur).

import { t, onLangChange } from './i18n.js';
import { esc } from './states.js';
import { fmtTr, fmtDateTR } from './format.js';
import { request } from './api.js';
import { KATALOG } from './hesapKatalog.js';

/**
 * Şablon dizgesine eklenecek nitelikler: data-hk, data-hk-v (JSON), tabindex.
 * { odak: false } → tabindex yok (öğe zaten bir <button> içindeyse; iç içe odak olmasın).
 */
export function hk(kind, vars = {}, { odak = true } = {}) {
  return ` data-hk="${esc(kind)}" data-hk-v="${esc(JSON.stringify(vars))}"${odak ? ' tabindex="0"' : ''}`;
}

/** DOM'dan güncellenen öğe için (ör. Üretim Girişi canlı ilerleme). Açıksa kutu tazelenir. */
export function setHk(el, kind, vars = {}) {
  if (!el) return;
  el.dataset.hk = kind;
  el.dataset.hkV = JSON.stringify(vars);
  if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
  if (acik === el) ciz();
}

// --- durum ---
let kutu = null;          // tek <div class="hk-box">
let acik = null;          // kutunun bağlı olduğu öğe
let zamanlayici = null;
let sonIsaretci = 'mouse';   // son pointerdown türü: 'mouse' | 'touch' | 'pen'
let yonetici = null;         // null = bilinmiyor; true/false
let yoneticiSoz = null;

function yoneticiMi() {
  if (!yoneticiSoz) {
    yoneticiSoz = request('/me')
      .then(r => { yonetici = Number(r?.data?.adminLevel || 0) >= 1; })
      .catch(() => { yonetici = false; });
  }
  return yoneticiSoz;
}

// Değerleri biçimle: sayı → tr-TR, YYYY-MM-DD → GG.AA.YYYY, diğer → olduğu gibi.
function bicimle(vars) {
  const out = {};
  for (const [k, v] of Object.entries(vars || {})) {
    if (typeof v === 'number') out[k] = fmtTr(v, '0');
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = fmtDateTR(v);
    else out[k] = v == null ? '—' : String(v);
  }
  // Ortak türetilmiş değer: üretim kayıtlarının kapsamı (rapor günü ya da tüm kayıtlar).
  out.kapsam = vars && vars.date ? t('hk.scope.upTo', { date: fmtDateTR(vars.date) }) : t('hk.scope.all');
  return out;
}

/** Bir türün kutu içeriği (HTML). Test için dışa açık. */
export function kutuHTML(kind, vars, teknik = false) {
  const k = KATALOG[kind];
  if (!k) return `<div class="hk-title">${esc(kind)}</div>`;
  const v = bicimle(vars);
  const p = `hk.${k.txt || kind}.`;   // txt: metni başka türle paylaş
  let h = `<div class="hk-title">${esc(t(p + 't', v))}</div>`;
  for (let i = 1; i <= (k.f || 1); i++) h += `<div class="hk-formula">${esc(t(p + 'f' + i, v))}</div>`;
  if (k.src && k.src.length) {
    h += `<div class="hk-label">${esc(t('hk.data'))}</div><ul class="hk-list">`
      + k.src.map(s => `<li>${esc(t('hk.src.' + s, v))}</li>`).join('') + '</ul>';
  }
  for (let i = 1; i <= (k.n || 0); i++) h += `<div class="hk-note">${esc(t(p + 'n' + i, v))}</div>`;
  if (teknik && (k.d || k.x)) {
    h += `<div class="hk-tech"><div class="hk-label">${esc(t('hk.tech'))}</div>`;
    if (k.d) {
      h += `<div class="hk-sublabel">${esc(t('hk.techData'))}</div><ul class="hk-list">`;
      for (let i = 1; i <= k.d; i++) h += `<li>${esc(t(p + 'd' + i, v))}</li>`;
      h += '</ul>';
    }
    if (k.x) {
      h += `<div class="hk-sublabel">${esc(t('hk.techFormula'))}</div>`;
      for (let i = 1; i <= k.x; i++) h += `<div class="hk-formula">${esc(t(p + 'x' + i, v))}</div>`;
    }
    h += '</div>';
  }
  return h;
}

function oku(el) {
  let vars = {};
  try { vars = JSON.parse(el.dataset.hkV || '{}'); } catch { vars = {}; }
  return { kind: el.dataset.hk, vars };
}

function kutuyuHazirla() {
  if (kutu) return kutu;
  kutu = document.createElement('div');
  kutu.className = 'hk-box';
  kutu.setAttribute('role', 'tooltip');
  kutu.id = 'hk-box';
  kutu.hidden = true;
  document.body.appendChild(kutu);
  return kutu;
}

function ciz() {
  if (!acik || !kutu) return;
  const { kind, vars } = oku(acik);
  kutu.innerHTML = kutuHTML(kind, vars, yonetici === true);
  yerlestir();
}

function yerlestir() {
  if (!acik || !kutu || kutu.hidden) return;
  const r = acik.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight, P = 8;
  kutu.style.left = '0px'; kutu.style.top = '0px';
  const w = kutu.offsetWidth, h = kutu.offsetHeight;
  let top = r.bottom + 6;
  if (top + h > H - P && r.top - h - 6 >= P) top = r.top - h - 6;
  top = Math.max(P, Math.min(top, H - h - P));
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(P, Math.min(left, W - w - P));
  kutu.style.left = Math.round(left) + 'px';
  kutu.style.top = Math.round(top) + 'px';
}

function ac(el) {
  clearTimeout(zamanlayici);
  kutuyuHazirla();
  if (acik && acik !== el) acik.removeAttribute('aria-describedby');
  acik = el;
  el.setAttribute('aria-describedby', 'hk-box');
  kutu.hidden = false;
  ciz();
  if (yonetici === null) yoneticiMi().then(() => { if (acik === el && yonetici) ciz(); });
}

function kapat() {
  clearTimeout(zamanlayici);
  if (acik) acik.removeAttribute('aria-describedby');
  acik = null;
  if (kutu) kutu.hidden = true;
}

let kuruldu = false;

/** Kabuk (index.html) açılışta bir kez çağırır. */
export function installHesapKutusu() {
  if (kuruldu) return;
  kuruldu = true;
  const hedef = (e) => (e.target instanceof Element ? e.target.closest('[data-hk]') : null);

  document.addEventListener('pointerdown', (e) => {
    sonIsaretci = e.pointerType || 'mouse';
    // Fareyle başka yere basılınca kutu kapanır (ekran yeniden çizilirse öğe DOM'dan düşer).
    if (acik && sonIsaretci !== 'touch' && !acik.contains(e.target)) kapat();
  }, true);

  // Fare / kalem: üzerine gelince ~120 ms sonra aç, çıkınca kapat.
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    if (acik && !acik.isConnected) kapat();
    const el = hedef(e);
    if (!el || el === acik) return;
    clearTimeout(zamanlayici);
    zamanlayici = setTimeout(() => ac(el), 120);
  });
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch') return;
    const el = hedef(e);
    if (!el) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    clearTimeout(zamanlayici);
    if (el === acik) kapat();
  });

  // Klavye: yalnız klavye odağı (:focus-visible) açar.
  document.addEventListener('focusin', (e) => {
    const el = hedef(e);
    if (el && el.matches(':focus-visible')) ac(el);
  });
  document.addEventListener('focusout', (e) => { if (hedef(e) === acik) kapat(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && acik) kapat(); });

  // Dokunma: yakalama aşamasında aç/kapat; satırın kendi tıklaması (detay aç) çalışmasın.
  document.addEventListener('click', (e) => {
    if (sonIsaretci !== 'touch') return;
    const el = hedef(e);
    if (el) {
      e.stopPropagation();
      e.preventDefault();
      if (acik === el) kapat(); else ac(el);
    } else if (acik && !(kutu && kutu.contains(e.target))) {
      kapat();
    }
  }, true);

  window.addEventListener('scroll', () => { if (acik) kapat(); }, true);
  window.addEventListener('resize', () => { if (acik) kapat(); });
  window.addEventListener('hashchange', kapat);
  onLangChange(kapat);
}
