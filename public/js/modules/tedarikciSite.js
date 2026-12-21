// Tedarikçi & Site — yeni tasarım (docs/yeni-tasarim-brief.md ekran 20).
//
// Başlık + "+ Yeni Site", arama + "n site · m ülke", tablo 4 sütun: Tedarikçi · site (altında
// şehir, ülke · site kodu), Trigo sorumlusu, Kalite mühendisi (SQE), Kalite müdürü (SQM) — kişi
// adı + altında e-posta bağlantısı; ⋯ menüsü Düzenle / Sil (telefonda kart). Altta kısaltmaların
// açıklaması (SQE, SQM, Trigo RE). Satır tedarikçi adına göre sıralı (eski sütun sıralaması yok).
// Not: eski tasarımdaki "VİNFAST SQE/SQM" müşteriye özel — sözlükte SQE/SQM olarak bırakıldı.
//
// Arama girişi odağı korunsun diye kabuk bir kez çizilir; liste + sayaç paint() ile tazelenir.

import { resource } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { pageHead, rowMenu, mobileCards } from '../core/ui.js';

const api = resource('sites');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const SEARCH_FIELDS = ['supplier', 'trigoRE', 'sqe', 'sqeEmail', 'sqm', 'sqmEmail', 'country', 'city', 'siteCode'];

export async function viewTedarikciSite(container) {
  let rows = [];
  let loadErr = null;
  let search = '';

  async function reload() {
    try { rows = (await api.listAll()).data; loadErr = null; }
    catch (err) { loadErr = err; }
    render();
  }

  // ---------------------------------------------------------------- biçim
  const dash = () => t('common.dash');
  function sub(html) { return html ? `<span class="cell-sub">${html}</span>` : ''; }
  function placeLine(s) {
    const where = [s.city, s.country].filter(Boolean).join(', ');
    const code = s.siteCode ? t('site.codeOf', { code: s.siteCode }) : '';
    return [where, code].filter(Boolean).join(' · ');
  }
  const supplierHtml = (s) => `<b>${esc(s.supplier || dash())}</b>` + sub(esc(placeLine(s)));
  const mailto = (e) => `<a class="site-ml" href="mailto:${esc(e)}">${esc(e)}</a>`;
  // Kişi: ad + e-posta; ad yok ama e-posta varsa "isim girilmemiş"; ikisi de yoksa "—".
  function personHtml(name, email) {
    if (!name && !email) return `<span class="text-muted">${esc(dash())}</span>`;
    return (name ? esc(name) : `<span class="text-muted">${esc(t('site.noName'))}</span>`) + (email ? sub(mailto(email)) : '');
  }
  const trigoHtml = (s) => s.trigoRE ? esc(s.trigoRE) : `<span class="text-muted">${esc(dash())}</span>`;

  function menuItems(s) {
    return canWrite ? [
      { label: t('action.edit'), onClick: () => openForm(s) },
      { label: t('action.delete'), danger: true, onClick: () => remove(s) },
    ] : [];
  }
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  // ---------------------------------------------------------------- çizim
  function newButton() {
    const b = el('button', 'btn btn-primary', esc(t('site.new')));
    b.type = 'button';
    b.id = 'site-add';
    if (!canWrite) { b.disabled = true; b.title = t('common.readonlyHint'); }
    else b.addEventListener('click', () => openForm(null));
    return b;
  }

  function defsPanel() {
    const d = el('section', 'site-defs');
    d.setAttribute('aria-label', t('site.defsAria'));
    d.innerHTML = [
      [t('site.sqe'), t('site.dSqeT'), t('site.dSqe')],
      [t('site.sqm'), t('site.dSqmT'), t('site.dSqm')],
      [t('site.trigoRE'), t('site.dTrigoT'), t('site.dTrigo')],
    ].map(([k, b, p]) => `<div><span class="site-defs-k">${esc(k)}</span><p><b>${esc(b)}</b> — ${esc(p)}</p></div>`).join('');
    return d;
  }

  function render() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.sites'), desc: t('site.desc'), actions: [newButton()] }));
    if (loadErr) {
      container.appendChild(errorState({ title: t('site.loadErr'), message: loadErr.message, err: loadErr, onRetry: () => reload() }));
      return;
    }
    if (!rows.length) {
      container.appendChild(emptyState({ title: t('site.emptyT'), message: t('site.emptyB'),
        actionLabel: canWrite ? t('site.new') : '', onAction: canWrite ? () => openForm(null) : null }));
      container.appendChild(defsPanel());
      return;
    }
    const tools = el('div', 'toolbar ss-tools');
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="site-search" placeholder="${esc(t('site.searchPlaceholder'))}" aria-label="${esc(t('site.searchPlaceholder'))}" value="${esc(search)}"></div>
      <span class="ur-sp"></span><span class="ss-sum" id="site-count"></span>`;
    container.appendChild(tools);
    container.appendChild(el('div', '', null)).id = 'site-list';
    container.appendChild(defsPanel());
    const inp = tools.querySelector('#site-search');
    inp.addEventListener('input', () => { search = inp.value; paint(); });
    paint();
  }

  function visibleRows() {
    const q = search.trim().toLocaleLowerCase('tr');
    const list = q ? rows.filter(s => SEARCH_FIELDS.some(k => (s[k] || '').toLocaleLowerCase('tr').includes(q))) : rows.slice();
    return list.sort((a, b) => (a.supplier || '').localeCompare(b.supplier || '', 'tr', { numeric: true })
      || (a.city || '').localeCompare(b.city || '', 'tr', { numeric: true }) || a.id - b.id);
  }

  function paint() {
    const list = visibleRows();
    const countries = new Set(list.map(s => s.country).filter(Boolean)).size;
    container.querySelector('#site-count').textContent = search.trim()
      ? t('site.sumF', { shown: list.length, total: rows.length })
      : t('site.sum', { sites: list.length, countries });
    const host = container.querySelector('#site-list');
    host.innerHTML = '';
    if (!list.length) {
      host.appendChild(emptyState({ title: t('site.emptyQ', { q: search.trim() }),
        actions: [{ label: t('pr.clearSearch'), onClick: () => { search = ''; render(); } }] }));
      return;
    }
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table site-t">
      <thead><tr>
        <th scope="col">${esc(t('site.cSupplier'))}</th><th scope="col">${esc(t('site.cTrigo'))}</th>
        <th scope="col">${esc(t('site.cSqe'))}</th><th scope="col">${esc(t('site.cSqm'))}</th>
        <th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>
      </tr></thead>
      <tbody>${list.map(s => `<tr data-id="${s.id}"${canWrite ? ' class="row-click"' : ''}>
        <td>${supplierHtml(s)}</td><td>${trigoHtml(s)}</td>
        <td>${personHtml(s.sqe, s.sqeEmail)}</td><td>${personHtml(s.sqm, s.sqmEmail)}</td>
        <td class="actions"></td></tr>`).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const s = rows.find(x => x.id === Number(tr.dataset.id));
      const items = menuItems(s);
      if (items.length) tr.querySelector('.actions').appendChild(rowMenu(items, { label: t('site.menuAria', { name: s.supplier || '#' + s.id }) }));
      if (canWrite) tr.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, .actions')) return;
        if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
        openForm(s);
      });
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(list, {
      rowId: (s) => s.id,
      title: (s) => supplierHtml(s),
      fields: [
        { label: () => t('site.cTrigo'), html: (s) => trigoHtml(s) },
        { label: () => t('site.cSqe'), html: (s) => personHtml(s.sqe, s.sqeEmail), wide: true },
        { label: () => t('site.cSqm'), html: (s) => personHtml(s.sqm, s.sqmEmail), wide: true },
      ],
      menu: (s) => menuItems(s),
      onOpen: canWrite ? (s) => openForm(s) : null,
    }));
    host.appendChild(box);
  }

  // ---------------------------------------------------------------- form (değişmedi)
  function openForm(row) {
    const editing = !!row;
    openDrawer({
      title: () => t(editing ? 'site.editTitle' : 'site.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : {},
      fields: [
        { name: 'supplier', label: () => t('site.supplier'), type: 'text', required: true },
        { name: 'trigoRE', label: () => t('site.trigoRE'), type: 'text' },
        { name: 'sqe', label: () => t('site.sqe'), type: 'text' },
        { name: 'sqeEmail', label: () => t('site.sqeEmail'), type: 'email' },
        { name: 'sqm', label: () => t('site.sqm'), type: 'text' },
        { name: 'sqmEmail', label: () => t('site.sqmEmail'), type: 'email' },
        { name: 'country', label: () => t('site.country'), type: 'text' },
        { name: 'city', label: () => t('site.city'), type: 'text' },
        { name: 'siteCode', label: () => t('site.siteCode'), type: 'text' },
      ],
      onSubmit: async (v) => {
        const payload = {
          supplier: v.supplier, trigoRE: v.trigoRE, sqe: v.sqe, sqeEmail: v.sqeEmail,
          sqm: v.sqm, sqmEmail: v.sqmEmail, country: v.country, city: v.city, siteCode: v.siteCode,
        };
        const { data } = editing
          ? await api.update(row.id, { ...payload, updatedAt: v.updatedAt })
          : await api.create(payload);
        return data;
      },
      onSaved: async (saved) => {
        toast(t('toast.saved'), 'success');
        await reload();
        const n = container.querySelector(`tr[data-id="${saved?.id}"]`);
        if (n) n.classList.add('row-flash');
      },
    });
  }

  async function remove(row) {
    const ok = await confirmDialog({
      title: t('site.deleteTitle'),
      body: t('site.deleteBody', { name: row.supplier }),
      confirmLabel: t('action.delete'), danger: true,
    });
    if (!ok) return;
    try {
      await api.remove(row.id);
      toast(t('toast.deleted'), 'success');
      await reload();
    } catch (err) {
      toast(err.message, 'danger');
    }
  }

  // Yardımcılar (const) tanımlandıktan sonra ilk çizim (TDZ).
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  await reload();
  bindLang(container, render);
}
