// table.js — liste bileseni. Sutun tanimindan tablo uretir; arama + sayfalama +
// satir aksiyonlari (Duzenle/Sil). Salt okuma kullanicida aksiyonlar devre disi + ipucu.
//
// Veriyi bir kez `load()` ile alir; arama ve sayfalama ISTEMCI tarafinda (backend
// arama parametresi almiyor; master tablolar kucuk). reload() cache'i tazeler.

import { skeleton, emptyState, errorState, esc } from './states.js';
import { flashRow } from './toast.js';
import { t, onLangChange } from './i18n.js';
import { rowMenu, mobileCards, pageHead, counterFilter } from './ui.js';

// Etiketler string ya da () => string olabilir — modüller t()'yi geçirip dile göre çevirir.
const lbl = (v) => (typeof v === 'function' ? v() : (v ?? ''));

export class DataTable {
  /**
   * @param {HTMLElement} container
   * @param {{
   *   title: string,
   *   columns: Array<{key?:string, label:string, render?:Function, className?:string}>,
   *   load: () => Promise<Array>,
   *   rowId?: Function, pageSize?: number, searchable?: boolean,
   *   searchText?: (row)=>string, canWrite?: boolean,
   *   addLabel?: string, onAdd?: Function, onEdit?: Function, onDelete?: Function,
   *   emptyMessage?: string,
   *   rowClass?: (row)=>string,   // <tr>'e eklenecek sinif (or. uyari seridi)
   *   flagFilter?: { test:(row)=>boolean, label:(n:number)=>string },
   *                               // toolbar'da tiklanabilir sayac; yalnizca isaretli satirlar
   *   facetFilter?: { values:string[], get:(row)=>string, label?:(v)=>string }
   *                               // tablo ustunde coklu-secim cipleri; secili degerler suzer
   *   card?: true | { title?, sub?, aside?, fields? }
   *                               // telefonda (≤600 px) tablo yerine kart (core/ui.js mobileCards).
   *                               // true: ilk sütun başlık, diğerleri alan listesi. Sütunda
   *                               // cardHide:true o alanı kartta gizler.
   *   rowClickEdit?: boolean      // satıra tıklamak Düzenle'yi açar (varsayılan: onEdit varsa ve
   *                               // yazma yetkisi varsa açık; expandOnRowClick'te kapalı)
   *   desc?: string|Function      // yeni tasarım başlığı (core/ui.js pageHead: başlık + açıklama)
   *   intro?: () => Node          // başlığın altına (ör. flowStrip süreç şeridi)
   *   counter?: { items: Array<{id, label, desc?, tone?, test?:(row)=>boolean}>, initial?: string }
   *                               // sayaç = filtre (core/ui.js counterFilter); test'siz öğe "Tümü"
   *   searchPlaceholder?: string|Function
   * }} opts
   *
   * Yeni tasarım (docs/yeni-tasarim-brief.md, kural 5): satır işlemleri (rowActions, Düzenle,
   * Sil) tek "⋯" menüsünde; satırda tekrar etmez.
   */
  constructor(container, opts) {
    this.c = container;
    this.o = Object.assign({
      rowId: (r) => r.id, pageSize: 50, searchable: true, canWrite: true,
      searchText: (r) => Object.values(r).join(' ')
    }, opts);
    this.all = null;
    this.search = '';
    this.page = 1;
    this.activeId = null;
    // Çapraz bağlantı odağı: ilk yüklemeden sonra bu id'li satıra git (sayfayı ayarla,
    // genişlet, vurgula). Bir kez uygulanır; dil değişiminde tekrarlanmaz.
    this._focusId = this.o.focusId != null ? String(this.o.focusId) : null;
    this.expanded = new Set();   // genişletilmiş satır id'leri (opts.expand verilmişse)
    this.flagActive = false;     // flagFilter sayacı açık mı (yalnızca işaretli satırlar)
    this.facetActive = new Set();// facetFilter'da seçili değerler (boşsa: hepsi)
    this.counterActive = this.o.counter ? (this.o.counter.initial ?? this.o.counter.items[0]?.id) : null;
    // Dil değişince yalnızca ETİKETLER yeniden çizilir (veri + sayfa/arama/filtre korunur).
    this._unsub = onLangChange(() => this.relabel());
    this.render();
  }

  /** Dil değişimi: bu tablo hâlâ ekrandaysa yeniden çiz (this.all dolu -> load atlanır,
   *  durum korunur); başka modüle geçilmişse aboneliği bırak. */
  relabel() {
    if (this._headEl && this._headEl.isConnected && this.c.contains(this._headEl)) this.render();   // isConnected: bkz. bindLang
    else this._unsub?.();
  }

  async render() {
    this.c.innerHTML = '';
    this._headEl = this.head();
    this.c.appendChild(this._headEl);
    if (this.o.intro) { const n = this.o.intro(); if (n) this.c.appendChild(n); }
    if (this.o.counter) { this.counterHost = el('div', 'counter-host'); this.c.appendChild(this.counterHost); }
    if (this.o.searchable) this.c.appendChild(this.toolbar());
    if (this.o.facetFilter) { this.facetHost = el('div', 'facet-bar'); this.c.appendChild(this.facetHost); }
    this.body = document.createElement('div');
    this.c.appendChild(this.body);

    this.body.appendChild(skeleton(8));
    if (this.all === null) {
      try { this.all = await this.o.load(); }
      catch (err) {
        this.body.innerHTML = '';
        this.body.appendChild(errorState({ message: err.message, err, onRetry: () => this.reload() }));
        return;
      }
    }
    if (this._focusId != null) this._prepareFocus(this._focusId);
    this.paint();
    if (this._focusId != null) { this._flashFocus(this._focusId); this._focusId = null; }
  }

  /** Odak satırını içeren sayfayı seç + (varsa) genişlet + aktif işaretle (paint ÖNCESİ). */
  _prepareFocus(id) {
    id = String(id);
    const rows = this.filtered();
    const idx = rows.findIndex(r => String(this.o.rowId(r)) === id);
    if (idx < 0) return;
    this.page = Math.floor(idx / this.o.pageSize) + 1;
    this.activeId = id;
    if (this.o.expand) this.expanded.add(id);
  }

  /** Odak satırını vurgula + görünüme kaydır (paint SONRASI). */
  _flashFocus(id) {
    const tr = this.body?.querySelector(`tbody tr[data-id="${cssEsc(String(id))}"]`);
    if (tr) { flashRow(tr); tr.scrollIntoView({ block: 'center' }); }
  }

  /** Sunucudan tazeler (create/update/delete sonrasi). */
  async reload() { this.all = null; await this.render(); }

  markActive(id) {
    this.activeId = id == null ? null : String(id);
    this.body?.querySelectorAll('tbody tr').forEach(tr =>
      tr.classList.toggle('is-active', tr.dataset.id === this.activeId));
  }

  flash(id) {
    const tr = this.body?.querySelector(`tbody tr[data-id="${cssEsc(String(id))}"]`);
    flashRow(tr);
  }

  // --- parcalar ---
  head() {
    if (this.o.desc) {   // yeni tasarım başlığı: başlık + açıklama + ekleme düğmesi sağda
      this.addBtn = null;
      const acts = [];
      if (this.o.addLabel && this.o.onAdd) {
        const b = el('button', 'btn btn-primary', esc(lbl(this.o.addLabel)));
        b.type = 'button';
        if (!this.o.canWrite) { b.disabled = true; b.title = t('common.readonlyHint'); }
        else b.addEventListener('click', () => this.o.onAdd());
        acts.push(b);
        this.addBtn = b;
      }
      return pageHead({ title: lbl(this.o.title), desc: lbl(this.o.desc), actions: acts });
    }
    const head = el('div', 'module-head');
    const left = el('div');
    left.appendChild(el('h2', '', esc(lbl(this.o.title))));
    if (this.o.subtitle) {
      const sub = el('div', 'text-muted', esc(lbl(this.o.subtitle)));
      sub.style.cssText = 'font-size:13.5px; margin-top:6px;';
      left.appendChild(sub);
    }
    head.appendChild(left);
    this.addBtn = null;
    if (this.o.addLabel && this.o.onAdd) {
      const b = el('button', 'btn btn-primary', esc(lbl(this.o.addLabel)));
      if (!this.o.canWrite) { b.disabled = true; b.title = t('common.readonlyHint'); }
      else b.addEventListener('click', () => this.o.onAdd());
      head.appendChild(b);
      this.addBtn = b;
    }
    return head;
  }

  toolbar() {
    const bar = el('div', 'toolbar');
    const wrap = el('div', 'search');
    const inp = document.createElement('input');
    inp.className = 'input';
    inp.type = 'search';
    inp.placeholder = lbl(this.o.searchPlaceholder) || t('action.search');
    inp.setAttribute('aria-label', inp.placeholder);
    inp.value = this.search;
    let deb;
    inp.addEventListener('input', () => {
      clearTimeout(deb);
      deb = setTimeout(() => { this.search = inp.value; this.page = 1; this.paint(); }, 180);
    });
    wrap.appendChild(inp);
    bar.appendChild(wrap);
    if (this.o.flagFilter) { this.flagHost = el('span', 'flag-host'); bar.appendChild(this.flagHost); }
    return bar;
  }

  // Bayrak sayacı (or. "N kayıtta malzeme seçilmemiş"). Sayım güncel this.all
  // üzerinden; tıklanınca this.flagActive değişir ve yalnızca işaretli satırlar süzülür.
  renderFlag() {
    if (!this.o.flagFilter || !this.flagHost) return;
    this.flagHost.innerHTML = '';
    const n = (this.all || []).filter(r => this.o.flagFilter.test(r)).length;
    if (n === 0) { this.flagActive = false; return; }   // işaretli satır yoksa sayaç gizli
    const chip = el('button', 'flag-chip' + (this.flagActive ? ' on' : ''), esc(this.o.flagFilter.label(n)));
    chip.type = 'button';
    chip.addEventListener('click', () => { this.flagActive = !this.flagActive; this.page = 1; this.paint(); });
    this.flagHost.appendChild(chip);
  }

  // Facet filtresi (çoklu seçim): tablonun üstünde değer başına tıklanabilir çip;
  // seçili değer(ler) varsa yalnızca eşleşen satırlar gösterilir (or. sipariş durumu).
  renderFacets() {
    if (!this.o.facetFilter || !this.facetHost) return;
    const f = this.o.facetFilter;
    this.facetHost.innerHTML = '';
    for (const v of f.values) {
      const on = this.facetActive.has(v);
      const chip = el('button', 'facet-chip' + (on ? ' on' : ''), esc(f.label ? f.label(v) : v));
      chip.type = 'button';
      chip.addEventListener('click', () => {
        if (this.facetActive.has(v)) this.facetActive.delete(v); else this.facetActive.add(v);
        this.page = 1; this.paint();
      });
      this.facetHost.appendChild(chip);
    }
    if (this.facetActive.size) {
      const clear = el('button', 'facet-clear', esc(t('action.clear')));
      clear.type = 'button';
      clear.addEventListener('click', () => { this.facetActive.clear(); this.page = 1; this.paint(); });
      this.facetHost.appendChild(clear);
    }
  }

  // Sayaç = filtre: sayılar güncel this.all'dan; tıklanınca this.counterActive değişir.
  renderCounter() {
    if (!this.o.counter || !this.counterHost) return;
    this.counterHost.innerHTML = '';
    const items = this.o.counter.items.map(it => ({
      id: it.id, label: it.label, desc: it.desc, tone: it.tone,
      n: (this.all || []).filter(r => (it.test ? it.test(r) : true)).length,
    }));
    this.counterHost.appendChild(counterFilter({ items, active: this.counterActive,
      onChange: (id) => { this.counterActive = id; this.page = 1; this.paint(); } }));
  }

  _counterTest() {
    if (!this.o.counter) return null;
    return this.o.counter.items.find(it => it.id === this.counterActive)?.test || null;
  }

  filtered() {
    let rows = this.all;
    const ct = this._counterTest();
    if (ct) rows = rows.filter(ct);
    if (this.flagActive && this.o.flagFilter) rows = rows.filter(r => this.o.flagFilter.test(r));
    if (this.o.facetFilter && this.facetActive.size) {
      rows = rows.filter(r => this.facetActive.has(this.o.facetFilter.get(r)));
    }
    const q = this.search.trim().toLocaleLowerCase('tr');
    if (q) rows = rows.filter(r => this.o.searchText(r).toLocaleLowerCase('tr').includes(q));
    return rows;
  }

  paint() {
    this.renderFlag();   // sayacı güncelle (this.all değişmiş/filtre değişmiş olabilir)
    this.renderFacets(); // facet çiplerini (seçili durumla) yeniden çiz
    this.renderCounter();
    this.body.innerHTML = '';
    const rows = this.filtered();

    // Liste TAMAMEN boşken sağ üstteki ekleme butonunu gizle — boş hal kartındaki
    // buton (daha görünür, yönlendirici) yeterli. Arama sonucu boşsa (kayıt var)
    // üstteki buton kalır.
    if (this.addBtn) this.addBtn.style.display = this.all.length === 0 ? 'none' : '';

    if (rows.length === 0) {
      if (this.all.length === 0) {
        this.body.appendChild(emptyState({
          title: t('common.noRecords'),
          message: lbl(this.o.emptyMessage) || t('common.emptyHint'),
          actionLabel: this.o.canWrite ? lbl(this.o.addLabel) : '',
          onAction: this.o.canWrite ? this.o.onAdd : null
        }));
        return;
      }
      // Kayıt var ama arama / filtre yüzünden görünmüyor: nedenini söyle, tek tıkla genişlet.
      const filtered = this.flagActive || this.facetActive.size > 0 || !!this._counterTest();
      const actions = [];
      if (filtered) actions.push({ label: t('ui.showAll'), primary: true, onClick: () => {
        this.flagActive = false; this.facetActive.clear(); this.page = 1;
        if (this.o.counter) this.counterActive = (this.o.counter.items.find(it => !it.test) || this.o.counter.items[0]).id;
        this.paint();
      }});
      if (this.search.trim()) actions.push({ label: t('ui.clearSearch'), primary: !filtered, onClick: () => {
        this.search = ''; this.page = 1;
        const inp = this.c.querySelector('.toolbar .search input'); if (inp) inp.value = '';
        this.paint();
      }});
      this.body.appendChild(emptyState({
        title: t('common.noResults'),
        message: this.search.trim() ? t('common.noResultsFor', { q: this.search }) : t('ui.noResultsFiltered'),
        actions
      }));
      return;
    }

    const pageSize = this.o.pageSize;
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    if (this.page > pages) this.page = pages;
    const start = (this.page - 1) * pageSize;
    const slice = rows.slice(start, start + pageSize);
    const hasActions = this.o.onEdit || this.o.onDelete || (this.o.rowActions && this.o.rowActions.length);
    const hasExpand = !!this.o.expand;
    this._colCount = this.o.columns.length + (hasActions ? 1 : 0) + (hasExpand ? 1 : 0);

    const wrap = el('div', 'table-wrap');
    const table = document.createElement('table');
    table.className = 'table';
    table.innerHTML = `<thead><tr>${hasExpand ? '<th class="expander"></th>' : ''}${
      this.o.columns.map(c => `<th>${esc(lbl(c.label))}</th>`).join('')
    }${hasActions ? '<th></th>' : ''}</tr></thead>`;

    const tbody = document.createElement('tbody');
    for (const row of slice) {
      const id = String(this.o.rowId(row));
      const tr = document.createElement('tr');
      tr.dataset.id = id;
      if (id === this.activeId) tr.classList.add('is-active');
      if (this.o.rowClass) { const rc = this.o.rowClass(row); if (rc) tr.classList.add(rc); }
      // Satıra tıklayınca genişlet (or. sipariş no). Buton/bağlantı/aksiyon tıklamaları hariç
      // (chevron da butondur -> kendi handler'ı çalışır, burada atlanır: çift toggle olmaz).
      if (hasExpand && this.o.expandOnRowClick) {
        tr.classList.add('row-expandable');
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, .actions')) return;
          if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id);
          this.paint();
        });
      }
      if (this._rowClickEdit()) {
        tr.classList.add('row-click');
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select, textarea, label, summary, [data-hk], .actions')) return;
          if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
          this.o.onEdit(row);
        });
      }
      if (hasExpand) tr.appendChild(this.expanderCell(id, row));
      for (const col of this.o.columns) {
        const td = document.createElement('td');
        if (col.className) td.className = col.className;
        if (col.render) td.innerHTML = col.render(row);
        else td.textContent = row[col.key] ?? '';
        tr.appendChild(td);
      }
      if (hasActions) tr.appendChild(this.actionsCell(row));
      tbody.appendChild(tr);
      if (hasExpand && this.expanded.has(id)) tbody.appendChild(this.detailRow(row));
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    this.body.appendChild(wrap);
    if (this.o.card) {
      this.body.classList.add('has-cards');
      this.body.appendChild(this.cards(slice));
    }
    this.body.appendChild(this.pager(rows.length, start, slice.length, pages));
  }

  /** Satıra tıklamak Düzenle'yi açar mı? */
  _rowClickEdit() {
    if (!this.o.onEdit || !this.o.canWrite) return false;
    if (this.o.rowClickEdit === false) return false;
    if (this.o.expand && this.o.expandOnRowClick) return false;
    return true;
  }

  /** Satır ⋯ menüsünün öğeleri: rowActions (her zaman etkin) + Düzenle + Sil. */
  menuItems(row) {
    const ro = !this.o.canWrite;
    const items = (this.o.rowActions || []).map(a => ({ label: a.label, onClick: () => a.onClick(row) }));
    if (this.o.onEdit) items.push({ label: t('action.edit'), onClick: () => this.o.onEdit(row),
      disabled: ro, title: ro ? t('common.readonlyHint') : '' });
    if (this.o.onDelete) items.push({ label: t('action.delete'), danger: true, onClick: () => this.o.onDelete(row),
      disabled: ro, title: ro ? t('common.readonlyHint') : '' });
    return items;
  }

  /** Telefon kartları (≤600 px'te tablonun yerine). */
  cards(slice) {
    const c = this.o.card === true ? {} : this.o.card;
    const cols = this.o.columns;
    const cell = (col, row) => (col.render ? col.render(row) : esc(row[col.key] ?? ''));
    const spec = {
      rowId: (r) => this.o.rowId(r),
      activeId: this.activeId,
      rowClass: this.o.rowClass,
      title: c.title || ((r) => cell(cols[0], r)),
      sub: c.sub,
      aside: c.aside,
      fields: c.fields || cols.slice(1).filter(col => !col.cardHide)
        .map(col => ({ label: col.label, html: (r) => cell(col, r), wide: !!col.cardWide })),
      menu: (this.o.onEdit || this.o.onDelete || (this.o.rowActions || []).length) ? (r) => this.menuItems(r) : null,
    };
    if (this._rowClickEdit()) spec.onOpen = (r) => this.o.onEdit(r);
    else if (this.o.expand) spec.onOpen = (r) => {
      const id = String(this.o.rowId(r));
      if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id);
      this.paint();
    };
    const list = mobileCards(slice, spec);
    // Genişletilmiş satırın ayrıntısı kartın altına (tablodakinin ayrı bir kopyası).
    if (this.o.expand) {
      for (const card of list.children) {
        if (!this.expanded.has(card.dataset.id)) continue;
        const row = slice.find(r => String(this.o.rowId(r)) === card.dataset.id);
        const x = document.createElement('div');
        x.className = 'mcard-x';
        const content = this.o.expand(row);
        if (typeof content === 'string') x.innerHTML = content; else if (content) x.appendChild(content);
        card.appendChild(x);
      }
    }
    return list;
  }

  // Genişletme (chevron) hücresi — Ürün Ağaçları'ndaki .tree-toggle deseni.
  expanderCell(id, row) {
    const td = el('td', 'expander');
    const b = el('button', 'tree-toggle', this.expanded.has(id) ? '▾' : '▸');
    b.addEventListener('click', () => {
      if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id);
      this.paint();
    });
    td.appendChild(b);
    return td;
  }

  detailRow(row) {
    const tr = el('tr', 'detail-row');
    const td = el('td', 'detail-cell');
    td.colSpan = this._colCount;
    const content = this.o.expand(row);
    if (typeof content === 'string') td.innerHTML = content;
    else if (content) td.appendChild(content);
    tr.appendChild(td);
    return tr;
  }

  // rowActions: Edit/Delete'ten bağımsız, HER ZAMAN etkin ekstra satır eylemleri (ör. Excel'e
  // aktar — salt-okuma güvenli). {label, onClick}. Hepsi "⋯" menüsünde (menuItems).
  actionsCell(row) {
    const td = el('td', 'actions');
    td.appendChild(rowMenu(this.menuItems(row)));
    return td;
  }

  pager(total, start, shown, pages) {
    const p = el('div', 'pager');
    p.appendChild(el('span', 'text-muted',
      total ? t('table.range', { start: start + 1, end: start + shown, total }) : '0'));
    p.appendChild(el('span', 'grow'));
    const prev = el('button', 'btn btn-secondary btn-sm', t('action.prev'));
    const next = el('button', 'btn btn-secondary btn-sm', t('action.next'));
    prev.disabled = this.page <= 1;
    next.disabled = this.page >= pages;
    prev.addEventListener('click', () => { this.page--; this.paint(); });
    next.addEventListener('click', () => { this.page++; this.paint(); });
    p.append(prev, el('span', 'text-muted', ' ' + t('table.page', { page: this.page, pages }) + ' '), next);
    return p;
  }
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
function cssEsc(s) { return s.replace(/["\\]/g, '\\$&'); }
