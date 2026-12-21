// İş Merkezi ve Operasyonlar — yeni tasarım (Claude Design, ekran 12; docs/yeni-tasarim-brief.md).
// Eskiden iki sekme (workCenters.js / operations.js) idi; şimdi iki kısa liste tek sayfada yan yana
// (telefonda alt alta). Eski adresler aynen çalışır: #work-centers ve #operations aynı sayfayı açar;
// ?id= hangi listedeyse o satırı vurgular.
//
// Kayıt işlemleri eski modüllerdeki gibi: iş merkezi { name, isActive }, operasyon { name };
// güncellemede updatedAt (eşzamanlılık). Modül VERİ TUTMAZ — her kayıttan sonra liste yeniden çekilir.
// Operasyonların "Türkçe karşılığı" sütunu mevcut Terimler listesinden (terms: original →
// translation, operasyon adıyla birebir) OKUNUR — yeni alan yok; okunamazsa sütun "—" kalır.

import { resource } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast, flashRow } from '../core/toast.js';
import { confirmDialog, errorState, esc } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { pageHead, flowStrip, howBox, rowMenu } from '../core/ui.js';

const wcApi = resource('work-centers');
const opApi = resource('operations');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const LIMIT = 14;   // tasarım: ilk 14 satır, "tümünü göster" ile hepsi
// "Tümünü göster" durumu oturum boyu
const ALL = { wc: false, op: false };

export async function viewIsMerkeziOperasyon(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let centers, ops, terms;
  try {
    [centers, ops, terms] = await Promise.all([wcApi.listAll().then(r => r.data), opApi.listAll().then(r => r.data),
      resource('terms').listAll().then(r => r.data).catch(() => [])]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewIsMerkeziOperasyon(container, params) }));
    return;
  }
  // Odak: #work-centers?id=… ya da #operations?id=…
  const hashKey = (location.hash.slice(1).split('?')[0]) || 'work-centers';
  let focus = params?.id != null ? { list: hashKey === 'operations' ? 'op' : 'wc', id: String(params.id) } : null;
  if (focus) ALL[focus.list] = true;   // odak satırı ilk 14'ün dışında kalmasın
  let activeRow = null;                // çekmece açıkken işaretli satır ("list:id")

  // Operasyon adı → Türkçe karşılığı (Terimler; ürün ağacındaki "Tüketildiği Operasyon" ile aynı eşleme)
  const trOf = new Map(terms.filter(x => x.original && x.translation).map(x => [String(x.original).trim(), x.translation]));

  render();
  bindLang(container, render);

  function byName(a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'tr'); }

  function render() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.work-centers-operations'), desc: t('imo.desc') }));
    container.appendChild(flowStrip('definitions', { current: 3, hint: esc(t('flow.defHint')) }));
    const grid = el('div', 'imo-grid');
    grid.appendChild(panel('wc', [...centers].sort(byName)));
    grid.appendChild(panel('op', [...ops].sort(byName)));
    container.appendChild(grid);
    container.appendChild(howBox([t('imo.how1'), t('imo.howTr', { link: `<a href="#terms">${esc(t('menu.terms'))}</a>` }), t('imo.how2')], { title: t('imo.howTitle') }));

    if (focus) {
      const tr = container.querySelector(`[data-row="${focus.list}:${cssEsc(focus.id)}"]`);
      if (tr) { flashRow(tr); tr.scrollIntoView({ block: 'center' }); }
      focus = null;
    }
  }

  function panel(kind, rows) {
    const isWc = kind === 'wc';
    const sec = el('section', 'imo-pn');
    sec.dataset.list = kind;
    const add = el('button', 'btn btn-primary btn-sm', esc(t('imo.add')));
    add.type = 'button';
    add.setAttribute('aria-label', t(isWc ? 'wc.new' : 'op.new'));
    if (!canWrite) { add.disabled = true; add.title = t('common.readonlyHint'); }
    add.addEventListener('click', () => { if (canWrite) (isWc ? openWcForm : openOpForm)(null); });
    const head = el('div', 'imo-pn-h',
      `<h3>${esc(t(isWc ? 'imo.wcTitle' : 'imo.opTitle'))}</h3><span class="imo-pn-s">${esc(t(isWc ? 'imo.wcSub' : 'imo.opSub', { n: rows.length }))}</span><span class="ur-sp"></span>`);
    head.appendChild(add);
    sec.appendChild(head);

    if (rows.length === 0) {
      sec.appendChild(el('p', 'imo-empty', esc(t(isWc ? 'wc.empty' : 'op.empty'))));
      return sec;
    }
    // Odaklanacak satır (yeni eklenen / düzenlenen) ilk 14'ün dışındaysa liste açılır;
    // yoksa alfabetik sırada sona düşen yeni kayıt ne görünüyor ne vurgulanıyordu.
    if (!ALL[kind] && focus?.list === kind && rows.findIndex(r => String(r.id) === focus.id) >= LIMIT) ALL[kind] = true;
    const shown = ALL[kind] ? rows : rows.slice(0, LIMIT);
    const wrap = el('div', 'table-wrap');
    const table = el('table', 'table imo-t');
    table.innerHTML = `<thead><tr><th scope="col">${esc(t('field.name'))}</th><th scope="col">${esc(t(isWc ? 'field.status' : 'imo.colTr'))}</th><th scope="col"><span class="imo-sr">${esc(t('ui.more'))}</span></th></tr></thead>`;
    const tbody = el('tbody');
    for (const r of shown) {
      const tr = el('tr', activeRow === `${kind}:${r.id}` ? 'is-active' : '');
      tr.dataset.row = `${kind}:${r.id}`;
      const trName = isWc ? null : trOf.get(String(r.name || '').trim());
      tr.innerHTML = `<td>${esc(r.name)}</td>${isWc ? `<td><span class="status-badge ${r.isActive ? 'success' : 'neutral'}">${esc(r.isActive ? t('common.active') : t('common.inactive'))}</span></td>`
        : `<td class="${trName ? '' : 'text-muted'}">${esc(trName || '—')}</td>`}`;
      const act = el('td', 'imo-act');
      if (canWrite) {
        act.appendChild(rowMenu([
          { label: t('action.edit'), onClick: () => (isWc ? openWcForm : openOpForm)(r) },
          { label: t('action.delete'), danger: true, onClick: () => (isWc ? removeWc : removeOp)(r) },
        ], { label: t('imo.rowMenu', { name: r.name }) }));
      }
      tr.appendChild(act);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    sec.appendChild(wrap);
    if (rows.length > LIMIT) {
      const foot = el('div', 'imo-pn-f', `${esc(t('imo.shown', { a: shown.length, b: rows.length }))} · `);
      const b = el('button', 'btn btn-ghost btn-sm', esc(t(ALL[kind] ? 'imo.showLess' : 'imo.showAll')));
      b.type = 'button';
      b.addEventListener('click', () => { ALL[kind] = !ALL[kind]; render(); });
      foot.appendChild(b);
      sec.appendChild(foot);
    }
    return sec;
  }

  async function reload(kind, savedId) {
    if (kind === 'wc') centers = (await wcApi.listAll()).data;
    else ops = (await opApi.listAll()).data;
    if (savedId != null) focus = { list: kind, id: String(savedId) };
    render();
  }

  // --- iş merkezi: yeni / düzenle / sil (eski workCenters.js ile aynı alanlar ve yük) ---
  function openWcForm(row) {
    const editing = !!row;
    if (editing) { activeRow = `wc:${row.id}`; render(); }
    openDrawer({
      title: () => t(editing ? 'wc.editTitle' : 'wc.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : { isActive: 1 },
      fields: [
        { name: 'name', label: () => t('field.name'), type: 'text', required: true },
        { name: 'isActive', label: () => t('field.status'), type: 'bool' }
      ],
      onSubmit: async (v) => {
        const payload = { name: v.name, isActive: v.isActive };
        const { data } = editing
          ? await wcApi.update(row.id, { ...payload, updatedAt: v.updatedAt })
          : await wcApi.create(payload);
        return data;
      },
      onSaved: async (saved) => {
        toast(t('toast.saved'), 'success');
        activeRow = null;
        await reload('wc', saved.id);
      },
      onClose: () => { if (activeRow) { activeRow = null; render(); } }
    });
  }

  async function removeWc(row) {
    const ok = await confirmDialog({
      title: t('wc.deleteTitle'),
      body: t('common.deleteBody', { name: row.name }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try {
      await wcApi.remove(row.id);
      toast(t('toast.deleted'), 'success');
      await reload('wc');
    } catch (err) {
      toast(err.message, 'danger');
    }
  }

  // --- operasyon: yeni / düzenle / sil (eski operations.js ile aynı alan ve yük) ---
  function openOpForm(row) {
    const editing = !!row;
    if (editing) { activeRow = `op:${row.id}`; render(); }
    openDrawer({
      title: () => t(editing ? 'op.editTitle' : 'op.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : {},
      fields: [
        { name: 'name', label: () => t('field.name'), type: 'text', required: true }
      ],
      onSubmit: async (v) => {
        const payload = { name: v.name };
        const { data } = editing
          ? await opApi.update(row.id, { ...payload, updatedAt: v.updatedAt })
          : await opApi.create(payload);
        return data;
      },
      onSaved: async (saved) => {
        toast(t('toast.saved'), 'success');
        activeRow = null;
        await reload('op', saved.id);
      },
      onClose: () => { if (activeRow) { activeRow = null; render(); } }
    });
  }

  async function removeOp(row) {
    const ok = await confirmDialog({
      title: t('op.deleteTitle'),
      body: t('common.deleteBody', { name: row.name }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try {
      await opApi.remove(row.id);
      toast(t('toast.deleted'), 'success');
      await reload('op');
    } catch (err) {
      toast(err.message, 'danger');
    }
  }
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
