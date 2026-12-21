// ui.js — yeni tasarımın ortak parçaları (docs/yeni-tasarim-brief.md, "Ortak parçalar").
// Her parça bir DOM elemanı döner; metinler t() ile çağrı anında çözülür (dil değişince
// ekran kendini yeniden çizer). Stiller app.css "Yeni tasarım — ortak parçalar" bölümünde.
//
//   pageHead      başlık + tek cümle açıklama + sağda düğmeler
//   flowStrip     süreç şeridi (masaüstü) + telefonda tek satır özet
//   howBox        "Bu ekran nasıl okunur?" katlanır açıklama
//   counterFilter sayaç kartı = filtre sekmesi
//   stageBar      5 parçalı sipariş aşaması
//   progressBar   ince ilerleme çubuğu (HTML dizgesi)
//   rowMenu       satır "⋯" menüsü (klavye + Esc)
//   summaryBox    rapor özeti cümlesi
//   alertRow      sarı / kırmızı / mavi uyarı satırı
//   splitLayout   solda liste, sağda ayrıntı; telefonda liste seçici düğmeye döner
//   mobileCards   telefonda tablo yerine kartlar (≤600 px)

import { t } from './i18n.js';
import { esc } from './states.js';
import { icon } from './icons.js';

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
const lbl = (v) => (typeof v === 'function' ? v() : (v ?? ''));

const ICON = {
  info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  warn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
  chevron: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
};

/* ------------------------------------------------------------------ sayfa başlığı */

/**
 * @param {{ title:string, desc?:string, actions?:HTMLElement[] }} o
 *   desc düz metindir (kaçırılır). actions: hazır düğmeler (sırayla sağda).
 */
export function pageHead({ title, desc = '', actions = [] } = {}) {
  const head = el('div', 'module-head page-head');
  const left = el('div', 'page-head-text');
  left.appendChild(el('h2', '', esc(lbl(title))));
  if (desc) left.appendChild(el('p', 'page-desc', esc(lbl(desc))));
  head.appendChild(left);
  if (actions.length) {
    const right = el('div', 'page-acts');
    actions.forEach(a => a && right.appendChild(a));
    head.appendChild(right);
  }
  return head;
}

/* ------------------------------------------------------------------ süreç şeridi */

// Üç akış (brief: Ortak parçalar 2). key = menü yolu; Sevk, Satış Siparişleri ekranındadır.
const FLOWS = {
  production: { title: 'flow.process', aria: 'flow.ariaProduction', steps: [
    ['satis-siparisleri', 'flow.salesOrder'], ['orders', 'flow.prodOrder'], ['work-orders', 'flow.workOrder'],
    ['machine-plans', 'flow.plan'], ['production', 'flow.entry'], ['satis-siparisleri', 'flow.ship'],
  ]},
  purchasing: { title: 'flow.process', aria: 'flow.ariaPurchasing', steps: [
    ['purchase-requests', 'flow.request'], ['purchase-receipts', 'flow.receipt'], ['stok', 'flow.stock'],
  ]},
  definitions: { title: 'flow.definitions', aria: 'flow.definitions', steps: [
    ['product-codes', 'flow.codes'], ['product-trees', 'flow.trees'], ['work-centers', 'flow.wc'],
    ['routes', 'flow.routes'], ['capacities', 'flow.capacity'],
  ]},
};

/**
 * Süreç şeridi. Masaüstünde tam şerit, telefonda (≤600 px) tek satır özet; ikisi de çizilir,
 * CSS seçer.
 * @param {'production'|'purchasing'|'definitions'|{title:string, aria?:string,
 *          steps:Array<{label:string, sub?:string, href?:string, onClick?:Function}>}} flow
 *   Ad verilirse FLOWS'tan; nesne verilirse özel akış (çevrilmiş metinlerle; ör. bir ekranın
 *   sekmeleri — onClick verilen adım bağlantı yerine o işlevi çalıştırır).
 * @param {{ current:number|number[], hint?:string }} o
 *   current: bulunulan adım(lar), 1'den. hint: sağdaki "Buradasınız: …" (HTML; çağıran kaçırır).
 */
export function flowStrip(flow, { current, hint = '' } = {}) {
  let title, aria, steps;
  if (typeof flow === 'string') {
    const def = FLOWS[flow];
    title = t(def.title); aria = t(def.aria);
    steps = def.steps.map(([key, label]) => ({ label: t(label), href: '#' + key }));
  } else {
    title = flow.title; aria = flow.aria || flow.title; steps = flow.steps;
  }
  const cur = new Set([].concat(current));
  const wrap = el('div', 'flow-wrap');
  const link = (step, cls, html) => {
    const a = el('a', cls, html);
    a.href = step.href || '#';
    if (step.onClick) a.addEventListener('click', (e) => { e.preventDefault(); step.onClick(); });
    return a;
  };

  const nav = el('nav', 'flow');
  nav.setAttribute('aria-label', aria);
  nav.appendChild(el('span', 'flow-t', esc(title)));
  steps.forEach((step, i) => {
    const n = i + 1;
    const a = link(step, cur.has(n) ? 'cur' : '',
      `<span class="fn">${n}</span>${esc(step.label)}${step.sub ? ` <span class="flow-sub">${esc(step.sub)}</span>` : ''}`);
    if (cur.has(n)) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
    if (n < steps.length) nav.appendChild(el('span', 'fa', '→')).setAttribute('aria-hidden', 'true');
  });
  if (hint) nav.appendChild(el('span', 'flow-h', hint));
  wrap.appendChild(nav);

  // Telefon özeti: "Süreç · adım 3 / 6", aşama noktaları, önceki / sonraki bağlantı, ipucu.
  const first = Math.min(...cur);
  const m = el('nav', 'mflow');
  m.setAttribute('aria-label', aria);
  const dots = steps.map((_, i) => `<i class="${i + 1 < first ? 'd' : i + 1 === first ? 'c' : ''}"></i>`).join('');
  m.appendChild(el('div', 'mflow-r',
    `<span class="lbl">${esc(t('ui.stepOf', { title, i: first, n: steps.length }))}</span>` +
    `<span class="mflow-d" aria-hidden="true">${dots}</span>`));
  m.appendChild(el('div', 'mflow-c', esc(steps[first - 1].label)));
  const prev = steps[first - 2], next = steps[first];
  if (prev || next) {
    const row = el('div', 'mflow-n');
    row.appendChild(prev ? link(prev, '', '‹ ' + esc(prev.label)) : el('span'));
    if (next) row.appendChild(link(next, '', esc(next.label) + ' ›'));
    m.appendChild(row);
  }
  if (hint) m.appendChild(el('div', 'mflow-h', hint));
  wrap.appendChild(m);
  return wrap;
}

/* ------------------------------------------------------------------ açıklama kutusu */

/**
 * "Bu ekran nasıl okunur?" — kapalı gelir.
 * @param {string[]} items paragraflar (HTML; çağıran kaçırır)
 * @param {{ title?:string, open?:boolean }} o
 */
export function howBox(items, { title = '', open = false } = {}) {
  const d = el('details', 'how');
  if (open) d.open = true;
  d.appendChild(el('summary', '', ICON.info + esc(title || t('ui.how'))));
  const body = el('div', 'how-b');
  items.forEach(h => body.appendChild(el('div', '', h)));
  d.appendChild(body);
  return d;
}

/* ------------------------------------------------------------------ sayaç = filtre */

/**
 * Sayaç kartları aynı zamanda filtre sekmesidir. n null/undefined → "—" ve kart kapalı
 * (liste yüklenemedi: 0, "hiç yok" diye yanlış okunur).
 * @param {{ items:Array<{id:string,n:?number,label:string,desc?:string,tone?:'ok'|'wa'|'da'}>,
 *           active?:string, onChange?:(id:string)=>void }} o
 */
export function counterFilter({ items, active = '', onChange = null } = {}) {
  const box = el('div', 'counters');
  box.setAttribute('role', 'group');
  for (const it of items) {
    const b = el('button', 'counter' + (it.id === active ? ' on' : ''));
    b.type = 'button';
    b.dataset.id = it.id;
    b.setAttribute('aria-pressed', it.id === active ? 'true' : 'false');
    const missing = it.n == null;
    if (missing) b.disabled = true;
    b.innerHTML =
      `<span class="n${missing ? ' dash' : it.tone ? ' r-' + it.tone : ''}">${missing ? '—' : esc(fmtCount(it.n))}</span>` +
      `<span class="l">${esc(lbl(it.label))}</span>` +
      (it.desc ? `<span class="d">${esc(lbl(it.desc))}</span>` : '');
    b.addEventListener('click', () => {
      box.querySelectorAll('.counter').forEach(x => {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      onChange?.(it.id);
    });
    box.appendChild(b);
  }
  return box;
}
const fmtCount = (n) => (typeof n === 'number' ? n.toLocaleString('tr-TR') : String(n));

/* ------------------------------------------------------------------ aşama göstergesi */

/**
 * 5 parçalı sipariş aşaması: 1 Sipariş alındı · 2 İş emri açıldı · 3 Üretimde ·
 * 4 Üretim bitti · 5 Sevk edildi. Aşamayı ekran bugünkü durum + iş emri verisinden verir.
 * @param {number} stage 1–5
 * @param {{ sub?:string }} o  sub: etiketin yanında gri ek (düz metin)
 */
export function stageBar(stage, { sub = '' } = {}) {
  const s = Math.max(1, Math.min(5, Math.round(stage || 1)));
  const box = el('div', 'stage' + (s === 5 ? ' ok' : ''));
  const label = t('stage.' + s);
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', t('stage.aria', { i: s, label }));
  let bars = '';
  for (let i = 1; i <= 5; i++) bars += `<i class="${i < s ? 'd' : i === s ? 'c' : ''}"></i>`;
  box.innerHTML = `<span class="stage-b" aria-hidden="true">${bars}</span>` +
    `<span class="stage-l">${esc(label)}${sub ? ` <span class="text-muted">· ${esc(sub)}</span>` : ''}</span>`;
  return box;
}

/**
 * İnce ilerleme çubuğu — HTML dizgesi (tablo / liste şablonlarına gömülür). Yüzdeyi ÇAĞIRAN
 * hesaplar; burada yalnız çizim için 0–100'e kıstırılır.
 * @param {number} pct
 * @param {{ tone?:''|'ok'|'wa'|'da', attrs?:string }} o  attrs: hazır nitelik dizgesi (ör. hk(...))
 */
export function progressBar(pct, { tone = '', attrs = '' } = {}) {
  const w = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<span class="pbar${tone ? ' ' + tone : ''}" role="img" aria-label="${esc(t('ui.pct', { n: Math.round(w) }))}"${attrs}>` +
    `<i style="width:${w}%"></i></span>`;
}

/** Bugünkü veriden aşama: sevk → 5, bitti → 4, üretim başladı → 3, iş emri var → 2, yoksa 1. */
export function stageOf({ shipped = false, finished = false, started = false, hasWorkOrders = false } = {}) {
  return shipped ? 5 : finished ? 4 : started ? 3 : hasWorkOrders ? 2 : 1;
}

/* ------------------------------------------------------------------ satır ⋯ menüsü */

let openMenu = null;   // { pop, btn, cleanup }

function closeMenu(focusBtn = false) {
  if (!openMenu) return;
  const { pop, btn, cleanup } = openMenu;
  openMenu = null;
  cleanup();
  pop.remove();
  btn.setAttribute('aria-expanded', 'false');
  if (focusBtn) btn.focus();
}

/**
 * Satır işlemleri tek "⋯" düğmesinde. Satır tıklaması tetiklenmez (stopPropagation).
 * @param {Array<{label:string|Function, onClick:Function, danger?:boolean, disabled?:boolean, title?:string}>} items
 * @param {{ label?:string }} o  düğmenin ekran okuyucu etiketi
 */
export function rowMenu(items, { label = '' } = {}) {
  const btn = el('button', 'more', icon('more', 18));
  btn.type = 'button';
  btn.setAttribute('aria-label', label || t('ui.more'));
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (openMenu && openMenu.btn === btn) { closeMenu(); return; }
    closeMenu();
    openRowMenu(btn, items.filter(Boolean), e.detail === 0);
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); closeMenu(); openRowMenu(btn, items.filter(Boolean), true); }
  });
  return btn;
}

function openRowMenu(btn, items, focusFirst) {
  const pop = el('div', 'rmenu');
  pop.setAttribute('role', 'menu');
  for (const it of items) {
    const b = el('button', 'rmenu-i' + (it.danger ? ' danger' : ''), esc(lbl(it.label)));
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (it.disabled) { b.disabled = true; if (it.title) b.title = it.title; }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      it.onClick?.();
    });
    pop.appendChild(b);
  }
  document.body.appendChild(pop);

  // Yerleşim: düğmenin altına, sağ kenarı hizalı; sığmazsa üstüne. Görünür alana kıstırılır.
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let left = Math.min(r.right - w, window.innerWidth - w - 8);
  left = Math.max(8, left);
  let top = r.bottom + 4;
  if (top + h > window.innerHeight - 8 && r.top - h - 4 > 8) top = r.top - h - 4;
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';

  const enabled = () => [...pop.querySelectorAll('.rmenu-i:not(:disabled)')];
  const onKey = (e) => {
    const list = enabled();
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === 'Tab') closeMenu();
  };
  const onDown = (e) => { if (!pop.contains(e.target) && e.target !== btn) closeMenu(); };
  // hashchange / resize hedefi window'dur (Node değil; contains hata verir) → her durumda kapat.
  const onScroll = (e) => { if (!(e.target instanceof Node) || !pop.contains(e.target)) closeMenu(); };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);
  window.addEventListener('hashchange', onScroll);
  openMenu = { pop, btn, cleanup: () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    window.removeEventListener('hashchange', onScroll);
  }};
  btn.setAttribute('aria-expanded', 'true');
  if (focusFirst) enabled()[0]?.focus();
}

/* ------------------------------------------------------------------ özet, uyarı */

/** Rapor ekranının başındaki bir-iki cümlelik yorum. html: çağıran kaçırır.
 *  label: cümlenin üstünde küçük başlık (ör. "16.12.2026 · günlük özet"; düz metin). */
export function summaryBox(html, { label = '' } = {}) {
  const s = el('section', 'summary-box');
  if (label) s.appendChild(el('span', 'summary-lbl', esc(label)));
  s.appendChild(el('p', '', html));
  return s;
}

/**
 * Uyarı satırı. tone: 'wa' sarı · 'da' kırmızı · 'ac' mavi. html: çağıran kaçırır.
 * @param {{ tone?:'wa'|'da'|'ac', html:string, action?:{label:string, onClick:Function} }} o
 */
export function alertRow({ tone = 'wa', html, action = null } = {}) {
  const a = el('div', 'alert alert-' + tone);
  a.setAttribute('role', tone === 'da' ? 'alert' : 'status');
  a.innerHTML = (tone === 'ac' ? ICON.info : ICON.warn) + `<span>${html}</span>`;
  if (action) {
    const b = el('button', 'btn btn-sm', esc(lbl(action.label)));
    b.type = 'button';
    b.addEventListener('click', action.onClick);
    a.appendChild(b);
  }
  return a;
}

/* ------------------------------------------------------------------ liste + ayrıntı */

/**
 * Solda liste, sağda ayrıntı. ≤900 px'te liste gizlenir; yerine "Seçili · N kayıttan"
 * seçici düğmesi çıkar, dokununca liste açılır. Liste öğesi seçilince ekran close() çağırır.
 * @param {{ list:HTMLElement, detail:HTMLElement, aside?:HTMLElement }} o
 *   aside: listenin üstünde kalan araçlar (arama, sekme) — telefonda da görünür.
 * @returns {{ root:HTMLElement, setPicker:(title:string,total:number)=>void, close:()=>void }}
 */
export function splitLayout({ list, detail, aside = null } = {}) {
  const root = el('div', 'split-ld');
  const left = el('div', 'split-l');
  if (aside) left.appendChild(aside);
  const picker = el('button', 'split-pick');
  picker.type = 'button';
  picker.setAttribute('aria-expanded', 'false');
  picker.setAttribute('aria-label', t('ui.pick'));
  left.appendChild(picker);
  const listBox = el('div', 'split-list');
  listBox.appendChild(list);
  left.appendChild(listBox);
  const right = el('div', 'split-r');
  right.appendChild(detail);
  root.append(left, right);

  const close = () => { root.classList.remove('list-open'); picker.setAttribute('aria-expanded', 'false'); };
  picker.addEventListener('click', () => {
    const open = root.classList.toggle('list-open');
    picker.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  const setPicker = (title, total) => {
    picker.innerHTML = `<span class="split-pick-t"><span class="lbl">${esc(t('ui.selectedOf', { n: fmtCount(total) }))}</span>` +
      `<b>${esc(title || '—')}</b></span>${ICON.chevron}`;
  };
  setPicker('', 0);
  return { root, setPicker, close };
}

/* ------------------------------------------------------------------ telefonda kartlar */

/**
 * Tablo satırlarının kart hâli. ≤600 px'te görünür; aynı kutudaki .table-wrap gizlenir
 * (kutuya .has-cards sınıfı verilir). Hücre HTML'i tablodakiyle aynı render'dan gelir.
 * @param {Array} rows
 * @param {{ title:(row)=>string, sub?:(row)=>string, aside?:(row)=>string,
 *           fields?:Array<{label:string|Function, html:(row)=>string, wide?:boolean}>,
 *           menu?:(row)=>Array|null, onOpen?:(row)=>void, rowId?:(row)=>any,
 *           activeId?:string, rowClass?:(row)=>string }} spec  (HTML dönen işlevler kaçırılmış metin döner)
 */
export function mobileCards(rows, spec) {
  const list = el('div', 'mcards');
  for (const row of rows) {
    const card = el('div', 'mcard');
    const id = spec.rowId ? String(spec.rowId(row)) : '';
    if (id) card.dataset.id = id;
    if (id && id === spec.activeId) card.classList.add('sel');
    const rc = spec.rowClass?.(row); if (rc) card.classList.add(rc);
    const head = el('div', 'mcard-h');
    const sub = spec.sub ? spec.sub(row) : '';
    head.appendChild(el('div', 'mcard-t', spec.title(row) + (sub ? `<span class="sub">${sub}</span>` : '')));
    const aside = spec.aside ? spec.aside(row) : '';
    if (aside) head.appendChild(el('div', 'mcard-i', aside));
    const items = spec.menu ? spec.menu(row) : null;
    if (items && items.length) {
      const a = el('div', 'mcard-a');
      a.appendChild(rowMenu(items));
      head.appendChild(a);
    }
    card.appendChild(head);
    const fields = (spec.fields || []).map(f => [f, f.html(row)]).filter(([, h]) => h !== '' && h != null);
    if (fields.length) {
      const dl = el('dl', 'mcard-f');
      for (const [f, h] of fields) {
        const d = el('div', f.wide ? 'w' : '');
        d.innerHTML = `<dt>${esc(lbl(f.label))}</dt><dd>${h}</dd>`;
        dl.appendChild(d);
      }
      card.appendChild(dl);
    }
    if (spec.onOpen) {
      card.classList.add('mcard-open');
      card.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, select, textarea, label, summary, [data-hk]')) return;
        if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
        spec.onOpen(row);
      });
    }
    list.appendChild(card);
  }
  return list;
}
