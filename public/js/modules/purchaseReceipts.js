// Satın Alma Girişleri — yeni tasarım (docs/yeni-tasarim-brief.md ekran 19).
//
// Başlık + "+ Giriş Kaydet", süreç şeridi (2), arama + "son giriş en üstte · n giriş", tablo
// Tarih · Malzeme · Gelen · Bağlı istek · Giriş kalite · ⋯ (telefonda kart). Bir giriş bir
// satın alma isteğine bağlıdır; malzeme ve birim oradan gelir (bu tablo tutmaz).
// "Bağlı istek" altı: isteğin bu girişle nerede olduğu ("tamamı geldi" / "3. giriş · toplam …").
// Giriş kalite: girişi kapsayan ilk kalite kaydı (_purchase.js; Stok Durumu ile aynı eşleme).
// Hesap yok; istek durumu kuralı Satın Alma İstekleri'ndeki gibi (gelen ≥ istenen = tamamı geldi).

import { resource } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, mapProduct } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtDateTR } from '../core/format.js';
import { pageHead, flowStrip, howBox, rowMenu, mobileCards } from '../core/ui.js';
import { mapInspections, qcOf, qcHtml, fmtNum } from './_purchase.js';

const api = resource('purchase-receipts');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

export async function viewPurchaseReceipts(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products;
  try { products = await loadLookup('product-codes', mapProduct); }
  catch (err) { container.innerHTML = ''; container.appendChild(errorState({ message: err.message, err, onRetry: () => viewPurchaseReceipts(container) })); return; }

  let rows = [];                 // girişler
  let reqById = new Map();       // satın alma istekleri
  let byReq = new Map();         // istek → girişler (tarih sırası)
  let inspMap = null;            // null = kalite kayıtları okunamadı
  let loadErr = null;
  let search = '';

  // ---------------------------------------------------------------- veri
  async function reload() {
    try {
      const [g, r, ins] = await Promise.all([
        api.listAll(),
        resource('purchase-requests').listAll(),
        resource('incoming-inspections').listAll().then(x => x.data, () => null),
      ]);
      rows = g.data;
      reqById = new Map(r.data.map(x => [x.id, x]));
      byReq = new Map();
      for (const x of rows) {
        if (!byReq.has(x.purchaseRequestId)) byReq.set(x.purchaseRequestId, []);
        byReq.get(x.purchaseRequestId).push(x);
      }
      for (const list of byReq.values()) list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.id - b.id);
      inspMap = ins ? mapInspections(ins) : null;
      loadErr = null;
    } catch (err) { loadErr = err; }
    render();
  }

  // ---------------------------------------------------------------- biçim
  const dash = () => t('common.dash');
  const reqOf = (g) => reqById.get(g.purchaseRequestId) || null;
  const unitOf = (g) => reqOf(g)?.unit || '';
  const qty = (n, g) => fmtNum(n) + (unitOf(g) ? ' ' + unitOf(g) : '');
  const matCode = (r) => r?.materialCodeId ? (products.byId.get(r.materialCodeId)?.code || '#' + r.materialCodeId) : '';
  const matName = (r) => r ? (r.materialDescription || products.byId.get(r.materialCodeId)?.name || '') : '';
  function sub(html, cls = '') { return html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : ''; }
  function matHtml(g) {
    const r = reqOf(g);
    const code = matCode(r);
    return (code ? `<span class="mono prc-b">${esc(code)}</span>` : `<span class="cell-empty">${esc(t('common.notSelected'))}</span>`) +
      sub(esc(matName(r))) + (g.note ? sub(esc(t('prc.noteOf', { note: g.note })), 'prc-note') : '');
  }
  // İsteğin bu girişle durumu: tek giriş → "tamamı geldi" / "%x geldi"; çok giriş → "n. giriş"
  // (+ son girişte "tamamı geldi" ya da "toplam …").
  function reqLine(g) {
    const r = reqOf(g);
    const list = byReq.get(g.purchaseRequestId) || [g];
    const i = list.indexOf(g) + 1, n = list.length;
    const sum = list.reduce((s, x) => s + (Number(x.quantity) || 0), 0);
    const istenen = Number(r?.quantity) || 0;
    const tamam = istenen > 0 && sum >= istenen;
    const parts = [];
    if (n > 1) parts.push(t('pr.recN', { n: i }));
    if (i === n) {
      if (tamam) parts.push(t('prc.allIn'));
      else if (n > 1) parts.push(t('prc.totalOf', { q: qty(sum, g) }));
      else if (istenen > 0) parts.push(t('pr.pctGot', { pct: Math.round(sum / istenen * 100) }));
    }
    return parts.join(' · ');
  }
  function reqHtml(g) {
    if (!reqOf(g)) return `<span class="mono">#${esc(String(g.purchaseRequestId))}</span>`;
    return `<a class="mono prc-rl" href="#purchase-requests?id=${g.purchaseRequestId}">#${esc(String(g.purchaseRequestId))}</a>` + sub(esc(reqLine(g)));
  }
  const qcCell = (g) => qcHtml(qcOf(inspMap, g.id));

  function menuItems(g) {
    return [
      reqOf(g) ? { label: t('prc.openReq'), onClick: () => { location.hash = `#purchase-requests?id=${g.purchaseRequestId}`; } } : null,
      canWrite ? { label: t('action.edit'), onClick: () => openForm(g) } : null,
      canWrite ? { label: t('action.delete'), danger: true, onClick: () => remove(g) } : null,
    ].filter(Boolean);
  }
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  // ---------------------------------------------------------------- çizim
  function newButton() {
    const b = el('button', 'btn btn-primary', esc(t('prc.newBtn')));
    b.type = 'button';
    b.id = 'prc-new';
    if (!canWrite) { b.disabled = true; b.title = t('common.readonlyHint'); }
    else b.addEventListener('click', () => openForm(null));
    return b;
  }

  function render() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.purchase-receipts'), desc: t('prc.desc'), actions: [newButton()] }));
    container.appendChild(flowStrip('purchasing', { current: 2, hint: esc(t('prc.flowHint')) }));
    if (loadErr) {
      container.appendChild(errorState({ title: t('prc.loadErr'), message: loadErr.message, err: loadErr, onRetry: () => reload() }));
      return;
    }
    if (!rows.length) {
      container.appendChild(emptyState({ title: t('prc.emptyT'), message: t('prc.emptyB'),
        actionLabel: canWrite ? t('prc.newBtn') : '', onAction: canWrite ? () => openForm(null) : null }));
      return;
    }
    const tools = el('div', 'toolbar ss-tools');
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="prc-search" placeholder="${esc(t('prc.searchPh'))}" aria-label="${esc(t('prc.searchPh'))}" value="${esc(search)}"></div>
      <span class="ur-sp"></span><span class="ss-sum" id="prc-sum"></span>`;
    container.appendChild(tools);
    container.appendChild(el('div', '', null)).id = 'prc-list';
    container.appendChild(howBox([
      `<b>${esc(t('prc.how1T'))}</b> ${esc(t('prc.how1'))}`,
      `<b>${esc(t('pr.qc'))}</b>: ${esc(t('prc.how2'))}`,
    ]));
    const inp = tools.querySelector('#prc-search');
    inp.addEventListener('input', () => { search = inp.value; paint(); });
    paint();
  }

  function visible() {
    const q = search.trim().toLocaleLowerCase('tr');
    const list = !q ? rows : rows.filter(g => {
      const r = reqOf(g);
      return [matCode(r), matName(r), r?.supplier, g.note, '#' + g.purchaseRequestId, g.date ? fmtDateTR(g.date) : '']
        .filter(Boolean).join(' ').toLocaleLowerCase('tr').includes(q);
    });
    // Son giriş en üstte.
    return list.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id);
  }

  function paint() {
    const list = visible();
    container.querySelector('#prc-sum').textContent = [t('prc.sortNew'), t('prc.sumN', { n: list.length })].join(' · ');
    const host = container.querySelector('#prc-list');
    host.innerHTML = '';
    if (!list.length) {
      host.appendChild(emptyState({ title: t('prc.emptyQ', { q: search.trim() }),
        actions: [{ label: t('pr.clearSearch'), onClick: () => { search = ''; render(); } }] }));
      return;
    }
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table prc-t">
      <thead><tr>
        <th scope="col">${esc(t('field.date'))}</th><th scope="col">${esc(t('field.material'))}</th>
        <th scope="col" class="num">${esc(t('pr.received'))}</th><th scope="col">${esc(t('prc.reqCol'))}</th>
        <th scope="col">${esc(t('pr.qc'))}</th><th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>
      </tr></thead>
      <tbody>${list.map(g => `<tr data-id="${g.id}"${canWrite ? ' class="row-click"' : ''}>
        <td class="mono">${esc(g.date ? fmtDateTR(g.date) : dash())}</td>
        <td>${matHtml(g)}</td>
        <td class="num mono">${g.quantity == null ? esc(dash()) : esc(qty(g.quantity, g))}</td>
        <td>${reqHtml(g)}</td>
        <td>${qcCell(g)}</td>
        <td class="actions"></td></tr>`).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const g = rows.find(x => x.id === Number(tr.dataset.id));
      const items = menuItems(g);
      if (items.length) tr.querySelector('.actions').appendChild(rowMenu(items, { label: t('prc.menuAria', { date: g.date ? fmtDateTR(g.date) : '#' + g.id }) }));
      if (canWrite) tr.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, [data-hk], .actions')) return;
        if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
        openForm(g);
      });
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(list, {
      rowId: (g) => g.id,
      title: (g) => `<span class="mono">${esc(g.date ? fmtDateTR(g.date) : dash())}</span>`,
      fields: [
        { label: () => t('field.material'), html: (g) => matHtml(g), wide: true },
        { label: () => t('pr.received'), html: (g) => `<span class="mono">${g.quantity == null ? esc(dash()) : esc(qty(g.quantity, g))}</span>` },
        { label: () => t('prc.reqCol'), html: (g) => reqHtml(g) },
        { label: () => t('pr.qc'), html: (g) => qcCell(g), wide: true },
      ],
      menu: (g) => menuItems(g),
      onOpen: canWrite ? (g) => openForm(g) : null,
    }));
    host.appendChild(box);
  }

  // ---------------------------------------------------------------- form (değişmedi)
  function openForm(row) {
    const editing = !!row;
    // İstek seçici: "#id — kod" (bağlı istekte malzeme yoksa "seçilmedi").
    const reqRows = [...reqById.values()].map(r => ({ id: r.id, code: '#' + r.id, name: products.label(r.materialCodeId) }));
    const source = async ({ search: s = '' } = {}) => {
      const q = String(s).trim().toLocaleLowerCase('tr');
      const rowsF = !q ? reqRows : reqRows.filter(x => (x.code + ' ' + x.name).toLocaleLowerCase('tr').includes(q));
      return { rows: rowsF, total: rowsF.length };
    };
    const requestFk = new FkSelect({ source, rows: reqRows, value: row?.purchaseRequestId ?? null, placeholder: t('prc.selectRequest') });
    openDrawer({
      title: () => t(editing ? 'prc.editTitle' : 'prc.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.save'),
      values: editing ? { ...row } : {},
      fields: [
        { name: 'purchaseRequestId', label: () => t('prc.request'), type: 'fk', fk: requestFk, required: true,
          help: () => t('prc.requestHelp') },
        { name: 'date', label: () => t('field.date'), type: 'date' },
        { name: 'quantity', label: () => t('field.quantity'), type: 'number', step: 'any' },
        { name: 'note', label: () => t('field.note'), type: 'textarea' }
      ],
      onSubmit: async (v) => (editing ? await api.update(row.id, { ...v, updatedAt: row.updatedAt }) : await api.create(v)).data,
      onSaved: async (saved) => {
        toast(t(editing ? 'prc.updated' : 'prc.saved'), 'success');
        await reload();
        const n = container.querySelector(`tr[data-id="${saved.id}"]`);
        if (n) n.classList.add('row-flash');
      },
    });
  }

  async function remove(row) {
    const ok = await confirmDialog({ title: t('prc.deleteTitle'), body: t('prc.deleteBody'), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await api.remove(row.id); toast(t('prc.deleted'), 'success'); await reload(); }
    catch (err) { toast(err.message, 'danger'); }
  }

  // Yardımcılar (const) tanımlandıktan sonra ilk çizim (TDZ).
  await reload();
  bindLang(container, render);
}
