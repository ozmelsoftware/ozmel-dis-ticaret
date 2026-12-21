// Ürün Ağaçları — yeni tasarım (Claude Design, ekran 14; docs/yeni-tasarim-brief.md).
// Açılır/kapanır ağaç tablosu: Parça · Miktar · Birim · Tip · ⋯ (Alt parça ekle / Düzenle / Sil).
// Üst satır (ürün) vurgulu; kapalı satırda "· N parça". "Tümünü daralt / aç". Telefonda aynı
// satırlar girintili liste olur (CSS). Öz-referanslı; parentId kendi tablosundan seçilir.
// i18n: özel görünüm — bindLang render()'ı veri çekmeden yeniden çağırır (search/açık
// düğümler/aktif kayıt korunur, closure'da). Drawer kendi relabel'ıyla (drawer.js) çevrilir.
//
// GÖSTERİM: miktar en çok 4 ondalık (tam değer satırın title'ında ve düzenleme formunda);
// birimde "pcs" → "adet" yalnız EKRANDA (veri değişmez). Kayıt/silme/form değişmedi.
//
// 9 Aralık referansı: "Tüketildiği Operasyon" (consumedOperation) — bu düğümün malzemesi
// hangi operasyonda tüketilir (boş = rotanın ilk adımı). Stok hesabı kullanır (stok.js).
// Değer operasyon ADI olarak saklanır; listede olmayan eski değer (ör. "Kaynak") korunur.

import { resource } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast, flashRow } from '../core/toast.js';
import { confirmDialog, errorState, esc } from '../core/states.js';
import { loadLookup } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { pageHead, flowStrip, howBox, rowMenu } from '../core/ui.js';
import { icon } from '../core/icons.js';

const mapProductFull = (r) => ({ id: r.id, code: r.code, name: r.name, unit: r.unit, type: r.type });

const api = resource('product-trees');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

export async function viewProductTrees(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, nodes, operations = [], terms = [];
  try {
    products = await loadLookup('product-codes', mapProductFull);
    nodes = (await api.listAll()).data;
    // Tüketildiği Operasyon seçenekleri — okunamazsa form serbest değeri yine korur.
    [operations, terms] = await Promise.all([
      resource('operations').listAll().then(r => r.data).catch(() => []),
      resource('terms').listAll().then(r => r.data).catch(() => []),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewProductTrees(container) }));
    return;
  }

  const byId = new Map(nodes.map(n => [n.id, n]));
  const childrenOf = (pid) => nodes.filter(n => (n.parentId ?? null) === pid);
  const rootNodes = () => nodes.filter(n => n.parentId == null || !byId.has(n.parentId));
  const collapsed = new Set();
  let search = '';
  let activeId = null;

  const pc = (n) => products.byId.get(n.productCodeId) || {};
  const nodeMatches = (n) => {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return true;
    return [pc(n).code, n.description].some(s => (s || '').toLocaleLowerCase('tr').includes(q));
  };
  const subtreeMatches = (n) => nodeMatches(n) || childrenOf(n.id).some(subtreeMatches);

  render();
  bindLang(container, render);   // dil değişince yeniden çiz (search/açık düğümler korunur)

  function render() {
    container.innerHTML = '';
    const add = el('button', 'btn btn-primary', esc(t('tree.new')));
    add.type = 'button';
    add.id = 'pt-add';
    if (!canWrite) { add.disabled = true; add.title = t('common.readonlyHint'); }
    container.appendChild(pageHead({ title: t('menu.product-trees'), desc: t('tree.desc'), actions: [add] }));
    container.appendChild(flowStrip('definitions', { current: 2, hint: esc(t('flow.defHint')) }));

    // Araç çubuğu: arama · tip açıklaması · tümünü daralt/aç
    const parents = nodes.filter(n => childrenOf(n.id).length);
    const allClosed = parents.length > 0 && parents.every(n => collapsed.has(n.id));
    const bar = el('div', 'toolbar pt-bar',
      `<div class="search"><input class="input" type="search" id="pt-search" placeholder="${esc(t('tree.search'))}" aria-label="${esc(t('tree.search'))}" value="${esc(search)}"></div>
       <span class="ur-sp"></span>
       <div class="pt-lg">${typeTag('Ürün')} ${esc(t('tree.lgU'))} · ${typeTag('Yarı Mamül')} ${esc(t('tree.lgY'))} · ${typeTag('Hammadde')} ${esc(t('tree.lgH'))}</div>
       <button type="button" class="btn btn-secondary btn-sm" id="pt-collapse"${parents.length ? '' : ' disabled'}>${esc(t(allClosed ? 'tree.expandAll' : 'tree.collapseAll'))}</button>`);
    container.appendChild(bar);

    const wrap = el('div', 'table-wrap pt-wrap');
    const table = el('table', 'table pt-t');
    table.innerHTML = `<thead><tr><th scope="col">${esc(t('tree.colNode'))}</th><th scope="col" class="num">${esc(t('field.quantity'))}</th>
      <th scope="col">${esc(t('field.unit'))}</th><th scope="col">${esc(t('field.type'))}</th><th scope="col"><span class="pt-sr">${esc(t('ui.more'))}</span></th></tr></thead>`;
    const body = el('tbody');
    const visibleRoots = rootNodes().filter(subtreeMatches);
    if (visibleRoots.length === 0) {
      body.innerHTML = `<tr class="pt-none"><td colspan="5" class="text-muted">${esc(search ? t('tree.noMatch') : t('tree.empty'))}</td></tr>`;
    } else {
      for (const r of visibleRoots) renderNode(body, r, 0);
    }
    table.appendChild(body);
    wrap.appendChild(table);
    container.appendChild(wrap);
    container.appendChild(howBox([t('tree.how1'), t('tree.how2'), t('tree.how3')], { title: t('ui.how') }));

    const searchEl = container.querySelector('#pt-search');
    searchEl.addEventListener('input', () => { search = searchEl.value; render(); const s2 = container.querySelector('#pt-search'); s2.focus();
      s2.setSelectionRange(s2.value.length, s2.value.length); });
    container.querySelector('#pt-collapse').addEventListener('click', () => {
      if (allClosed) collapsed.clear();
      else nodes.forEach(n => { if (childrenOf(n.id).length) collapsed.add(n.id); });
      render();
      container.querySelector('#pt-collapse')?.focus();
    });
    if (canWrite) add.addEventListener('click', () => openForm(null, null));
  }

  // Alt parça sayısı (tüm alt düzeyler) — kapalı satırda "· N parça"
  function descCount(id) {
    return childrenOf(id).reduce((sum, c) => sum + 1 + descCount(c.id), 0);
  }

  function renderNode(body, node, depth) {
    if (search && !subtreeMatches(node)) return;
    const kids = childrenOf(node.id);
    const isOpen = search ? true : !collapsed.has(node.id);
    const p = pc(node);
    const code = p.code || '#' + node.productCodeId;
    const d = Math.min(depth, 8);
    const row = el('tr', `pt-row pt-d${d}${depth === 0 ? ' top' : ''}${String(node.id) === String(activeId) ? ' is-active' : ''}`);
    row.dataset.id = node.id;
    const cnt = (!isOpen && kids.length)
      ? ` <span class="pt-cnt">· ${esc(t(depth === 0 ? 'tree.parts' : 'tree.subParts', { n: descCount(node.id) }))}</span>` : '';
    const tog = kids.length
      ? `<button type="button" class="pt-tg" aria-expanded="${isOpen}" aria-label="${esc(t(isOpen ? 'tree.collapseNode' : 'tree.expandNode', { code }))}">${icon('next', 14)}</button>`
      : '<span class="pt-sp"></span>';
    const q = qty(node.unitQuantity);
    row.innerHTML = `
      <td class="pt-c-part"><div class="pt-b">${tog}<span class="pt-tx"><span class="mono pt-code">${esc(code)}</span> <span class="pt-nm">${esc(node.description || p.name || '')}</span>${cnt}</span></div></td>
      <td class="num mono pt-c-qty"${q.full ? ` title="${esc(q.full)}"` : ''}>${esc(q.text)}</td>
      <td class="pt-c-unit">${esc(unitLabel(p.unit))}</td>
      <td class="pt-c-type">${p.type ? typeTag(p.type) : '<span class="text-muted">—</span>'}</td>
      <td class="pt-c-act"></td>`;

    if (kids.length) row.querySelector('.pt-tg').addEventListener('click', () => {
      if (collapsed.has(node.id)) collapsed.delete(node.id); else collapsed.add(node.id); render();
      container.querySelector(`.pt-row[data-id="${node.id}"] .pt-tg`)?.focus();
    });
    if (canWrite) {
      row.querySelector('.pt-c-act').appendChild(rowMenu([
        { label: t('tree.addChild'), onClick: () => openForm(null, node.id) },
        { label: t('action.edit'), onClick: () => openForm(node, null) },
        { label: t('action.delete'), danger: true, onClick: () => remove(node) },
      ], { label: t('tree.rowMenu', { code }) }));
    }
    body.appendChild(row);

    if (isOpen) for (const c of kids) renderNode(body, c, depth + 1);
  }

  function openForm(row, presetParentId) {
    const editing = !!row;
    activeId = editing ? row.id : null; markActive();

    const productFk = new FkSelect({ source: products.source, rows: products.rows, value: row?.productCodeId ?? null, placeholder: t('tree.selectProduct') });
    const materialFk = new FkSelect({ source: products.source, rows: products.rows, value: row?.materialCodeId ?? null, placeholder: t('tree.selectMaterial') });
    const parentRows = nodes.filter(n => !editing || n.id !== row.id)
      .map(n => ({ id: n.id, code: pc(n).code || '', name: n.description || '' }));
    const parentFk = new FkSelect({
      source: async () => ({ rows: parentRows, total: parentRows.length }), rows: parentRows,
      value: editing ? (row.parentId ?? null) : (presetParentId ?? null), placeholder: t('tree.selectParent')
    });

    openDrawer({
      title: () => t(editing ? 'tree.editTitle' : (presetParentId ? 'tree.addChildTitle' : 'tree.newTitle')),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : { parentId: presetParentId ?? null },
      fields: [
        { name: 'secId', type: 'section', label: () => t('tree.secId') },
        { name: 'productCodeId', label: () => t('field.product'), type: 'fk', fk: productFk, required: true },
        { name: 'description', label: () => t('field.description'), type: 'text' },
        { name: 'parentId', label: () => t('field.parentNode'), type: 'fk', fk: parentFk, help: () => t('tree.parentHelp') },
        { name: 'secMat', type: 'section', label: () => t('tree.secMat') },
        { name: 'materialCodeId', label: () => t('tree.materialField'), type: 'fk', fk: materialFk },
        { name: 'materialDescription', label: () => t('tree.materialDesc'), type: 'text' },
        { name: 'consumedOperation', label: () => t('tree.consumedOp'), type: 'select', options: consumedOpOptions(row?.consumedOperation), help: () => t('tree.consumedOpHelp') },
        { name: 'secMeasures', type: 'section', label: () => t('tree.secMeasures') },
        { name: 'unitQuantity', label: () => t('field.unitQuantity'), type: 'number', step: 'any' },
        { name: 'outerDiameter', label: () => t('field.outerDiameter'), type: 'number', step: 'any' },
        { name: 'innerDiameter', label: () => t('field.innerDiameter'), type: 'number', step: 'any' },
        { name: 'materialLength', label: () => t('field.materialLength'), type: 'number', step: 'any' },
        { name: 'materialWeight', label: () => t('field.materialWeight'), type: 'number', step: 'any' },
        { name: 'partLength', label: () => t('tree.partLength'), type: 'number', step: 'any' },
        { name: 'cutLoss', label: () => t('tree.cutLoss'), type: 'number', step: 'any' },
        { name: 'supplierCutLength', label: () => t('tree.supplierCutLength'), type: 'number', step: 'any' },
        { name: 'secRev', type: 'section', label: () => t('tree.secRev') },
        { name: 'revision', label: () => t('field.revision'), type: 'text' },
        { name: 'revisionDate', label: () => t('field.revisionDate'), type: 'date' }
      ],
      onSubmit: async (v) => (editing ? await api.update(row.id, v) : await api.create(v)).data,
      onSaved: async (saved) => {
        toast(t('toast.saved'), 'success');
        await reloadNodes();
        activeId = saved.id;
        render();
        flashRow(container.querySelector(`.pt-row[data-id="${saved.id}"]`));
      },
      onClose: () => { activeId = null; markActive(); }
    });
  }

  // Operasyon adları (tekil, sıralı); Terimler'de karşılığı varsa yanında gösterilir.
  function consumedOpOptions(current) {
    const tr = new Map(terms.filter(x => x.original && x.translation).map(x => [x.original, x.translation]));
    const names = [...new Set(operations.map(o => o.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
    if (current && !names.includes(current)) names.unshift(current);
    return [{ value: '', label: t('tree.consumedOpFirst') },
      ...names.map(n => ({ value: n, label: tr.get(n) && tr.get(n) !== n ? `${n} — ${tr.get(n)}` : n }))];
  }

  function markActive() {
    container.querySelectorAll('.pt-row').forEach(r =>
      r.classList.toggle('is-active', String(r.dataset.id) === String(activeId)));
  }

  async function reloadNodes() {
    nodes = (await api.listAll()).data;
    byId.clear(); nodes.forEach(n => byId.set(n.id, n));
  }

  async function remove(node) {
    const ok = await confirmDialog({
      title: t('tree.deleteTitle'),
      body: t('tree.deleteBody', { name: pc(node).code || node.productCodeId }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try { await api.remove(node.id); toast(t('toast.deleted'), 'success'); await reloadNodes(); render(); }
    catch (err) { toast(err.message, 'danger'); }
  }
}

// Miktar: en çok 4 ondalık (tr-TR); yuvarlandıysa tam değer title'da
function qty(v) {
  if (v == null || v === '' || !isFinite(Number(v))) return { text: '—', full: '' };
  const n = Number(v);
  const text = n.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
  const full = n.toLocaleString('tr-TR', { maximumFractionDigits: 12 });
  return { text, full: full !== text ? full : '' };
}
// Birim: "pcs"/"pc" ekranda "adet" (veri değişmez); diğerleri olduğu gibi
function unitLabel(u) {
  if (!u) return '—';
  return /^(pcs?|adet)$/i.test(String(u).trim()) ? t('tree.unitPcs') : u;
}
// Tip etiketi: BE değeri TR (Ürün / Yarı Mamül / Hammadde); ekranda dile göre (mt.*)
function typeTag(v) {
  const cls = v === 'Ürün' ? 'u' : v === 'Yarı Mamül' ? 'y' : v === 'Hammadde' ? 'h' : '';
  const k = 'mt.' + v; const s = t(k);
  return `<span class="mt-tag${cls ? ' ' + cls : ''}">${esc(s === k ? v : s)}</span>`;
}
function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
