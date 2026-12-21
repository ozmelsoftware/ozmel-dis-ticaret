// Kullanıcı Yönetimi — v2 modülü. Yetki kullanıcı başına (17 Aralık): 'editor' = yazma
// (her şeyi girer/düzenler, kullanıcıları yönetir), 'viewer' = salt okuma (tüm ekranları
// görür, hiçbir şey değiştiremez; BE tüm yazma uçlarında 403 READ_ONLY). Modül bazlı matris
// yok. Kimlik kaynağı v1 ile paylaşılan `users`/`sessions` tablolarıdır (login.php ortak;
// v1 şemasında da role ENUM('editor','viewer')). Yetki değişince kullanıcının oturumu kapanır.
// Kendi yetkini değiştiremez, son yazma yetkiliyi salt okumaya çekemezsin (BE kuralı).
//
// Kullanıcı yönetimi (056 admin_level): yalnız yöneticiler (1) ve sistem admini (2) kullanıcı
// açar / düzenler; herkes yalnız kendinden düşük seviyedekilere (ve kendi ad/şifresine)
// dokunur; yönetici atamayı yalnız sistem admini yapar. Diğerleri listeyi yalnız görür.
//
// 17 Aralık: kullanıcı adı değiştirilebilir, kullanıcı kaldırılabilir (onaylı; kendini ve son
// yazma yetkiliyi kaldıramazsın). Geçici durdurma için Pasif hâlâ var. Ortak DataTable yerine
// özel liste. Yeni tasarım (ekran 24): Kişi · Yetki · Yönetici · Durum; ⋯ menüsünde Düzenle,
// Şifre sıfırla, Pasife al / Aktif et, Kaldır; "Yetkiler ne demek?".
// i18n: bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir. Kullanıcı adı/ad soyad veri.

import { resource, request } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { pageHead, howBox, rowMenu, mobileCards } from '../core/ui.js';

const api = resource('users');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const seviyeKey = ['', 'us.adminLevel1', 'us.adminLevel2'];

export async function viewUsers(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let rows, ben = { id: null, adminLevel: 0 };
  try {
    [rows, ben] = await Promise.all([
      api.listAll().then(r => r.data),
      request('/me').then(r => r.data).catch(() => ({ id: null, adminLevel: 0 })),
    ]);
  }
  catch (err) { container.innerHTML = ''; container.appendChild(errorState({ title: t('us.loadErr'), message: err.message, err, onRetry: () => viewUsers(container) })); return; }

  const benSeviye = Number(ben.adminLevel || 0);
  const yonetebilir = canWrite && benSeviye >= 1;   // kullanıcı açma / düzenleme
  const dokunabilir = (u) => yonetebilir && (u.id === ben.id || Number(u.adminLevel || 0) < benSeviye);

  // Yeni tasarım (ekran 24): Kişi · Yetki · Yönetici · Durum · ⋯. Arama kalktı (kısa liste).
  const roleBadge = (u) => u.role === 'editor'
    ? `<span class="status-badge accent">${esc(t('us.roleEditor'))}</span>`
    : `<span class="status-badge neutral">${esc(t('us.roleViewer'))}</span>`;
  const adminTag = (u) => u.adminLevel ? `<span class="tag tag-neutral">${esc(t(seviyeKey[u.adminLevel] || 'us.adminLevel1'))}</span>` : `<span class="text-muted">${esc(t('common.dash'))}</span>`;
  const stateTxt = (u) => u.isActive ? esc(t('common.active')) : `<span class="text-muted">${esc(t('common.inactive'))}</span>`;
  const who = (u) => `<b class="us-n">${esc(u.displayName || '')}</b>${u.id === ben.id ? ` <span class="text-muted us-me">${esc(t('us.you'))}</span>` : ''}`;
  const sorted = () => rows.slice().sort((a, b) => (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0)
    || (a.id === ben.id ? -1 : b.id === ben.id ? 1 : 0)
    || Number(b.adminLevel || 0) - Number(a.adminLevel || 0)
    || String(a.displayName || '').localeCompare(String(b.displayName || ''), 'tr'));

  function menuOf(u) {
    if (!dokunabilir(u)) return [];
    const kendi = u.id === ben.id;
    const items = [
      { label: t('action.edit'), onClick: () => openEdit(u) },
      { label: t('us.resetPw'), onClick: () => openReset(u) },
    ];
    if (!kendi) {
      items.push({ label: t(u.isActive ? 'us.deactivate' : 'us.activate'), onClick: () => toggleActive(u) });
      items.push({ label: t('us.remove'), danger: true, onClick: () => removeUser(u) });
    }
    return items;
  }

  function render() {
    container.innerHTML = '';
    const acts = [];
    if (yonetebilir) {
      const add = el('button', 'btn btn-primary', esc(t('us.newBtn')));
      add.type = 'button';
      add.id = 'us-add';
      add.addEventListener('click', () => openCreate());
      acts.push(add);
    }
    container.appendChild(pageHead({ title: t('menu.users'), desc: t('us.desc'), actions: acts }));
    if (!rows.length) {
      container.appendChild(emptyState({ title: t('us.emptyTitle'), message: t('us.empty'),
        actionLabel: yonetebilir ? t('us.newBtn') : '', onAction: yonetebilir ? () => openCreate() : null }));
      return;
    }
    const list = sorted();
    const box = el('div', 'has-cards');
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table us-t"><thead><tr>
      <th scope="col">${esc(t('us.cPerson'))}</th><th scope="col">${esc(t('us.role'))}</th>
      <th scope="col">${esc(t('us.cAdmin'))}</th><th scope="col">${esc(t('field.status'))}</th>
      ${yonetebilir ? `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>` : ''}</tr></thead>
      <tbody>${list.map(u => `<tr data-id="${u.id}"${u.isActive ? '' : ' class="us-off"'}>
        <td>${who(u)}<span class="cell-sub mono">${esc(u.username || '')}</span></td>
        <td>${roleBadge(u)}</td><td>${adminTag(u)}</td><td>${stateTxt(u)}</td>
        ${yonetebilir ? '<td class="actions"></td>' : ''}</tr>`).join('')}</tbody></table>`;
    if (yonetebilir) tw.querySelectorAll('tr[data-id]').forEach(tr => {
      const u = list.find(x => x.id === Number(tr.dataset.id));
      const items = menuOf(u);
      if (items.length) tr.querySelector('.actions').appendChild(rowMenu(items, { label: t('us.menuAria', { name: u.displayName || u.username }) }));
    });
    box.appendChild(tw);
    box.appendChild(mobileCards(list, {
      rowId: (u) => u.id,
      rowClass: (u) => u.isActive ? '' : 'us-off',
      title: (u) => who(u),
      sub: (u) => `<span class="mono">${esc(u.username || '')}</span>`,
      fields: [
        { label: () => t('us.role'), html: roleBadge },
        { label: () => t('us.cAdmin'), html: adminTag },
        { label: () => t('field.status'), html: stateTxt },
      ],
      menu: yonetebilir ? menuOf : null,
    }));
    container.appendChild(box);
    container.appendChild(el('p', 'text-muted us-hint', esc(t(yonetebilir ? 'us.menuHint' : 'us.onlyAdmins'))));
    container.appendChild(howBox([
      `<span class="status-badge accent">${esc(t('us.roleEditor'))}</span> ${esc(t('us.how1'))}`,
      `<span class="status-badge neutral">${esc(t('us.roleViewer'))}</span> ${esc(t('us.how2'))}`,
      `<span class="tag tag-neutral">${esc(t('us.adminLevel1'))}</span> ${esc(t('us.how3'))}`,
    ], { title: t('us.howTitle') }));
  }

  async function reload() {
    try { rows = (await api.listAll()).data; } catch (err) { toast(err.message, 'danger'); }
    render();
  }

  async function toggleActive(u) {
    if (u.isActive) {
      const ok = await confirmDialog({ title: t('us.deactivateTitle'), body: t('us.deactivateBody', { name: u.displayName, user: u.username }),
        confirmLabel: t('us.deactivate'), danger: true });
      if (!ok) return;
    }
    try {
      await api.update(u.id, { displayName: u.displayName, isActive: !u.isActive, updatedAt: u.updatedAt });
      toast(t(u.isActive ? 'us.deactivated' : 'us.activated', { name: u.displayName }), 'success');
    } catch (err) {
      const msg = err && err.fields && Object.keys(err.fields).length ? Object.values(err.fields)[0] : (err && err.message);
      toast(msg || t('err.GENERIC'), 'danger');
    }
    await reload();
  }

  function openCreate() {
    openDrawer({
      title: () => t('us.newTitle'),
      submitLabel: () => t('action.add'),
      values: { role: 'viewer', adminLevel: '0' },
      fields: [
        { name: 'displayName', label: () => t('field.nameSurname'), type: 'text', required: true },
        { name: 'username', label: () => t('us.usernameField'), type: 'text', required: true,
          help: () => t('us.usernameHelp') },
        { name: 'password', label: () => t('field.password'), type: 'password', required: true, help: () => t('us.pwHelp') },
        roleField(),
        ...(benSeviye >= 2 ? [adminField()] : []),
      ],
      onSubmit: async (v) => (await api.create({ displayName: v.displayName, username: v.username, password: v.password,
        role: v.role || 'viewer', ...(benSeviye >= 2 ? { adminLevel: Number(v.adminLevel || 0) } : {}) })).data,
      onSaved: async () => { toast(t('us.added'), 'success'); await reload(); }
    });
  }

  function openEdit(u) {
    const kendi = u.id === ben.id;
    openDrawer({
      title: () => t('us.editTitle'),
      submitLabel: () => t('action.update'),
      values: { ...u, adminLevel: String(u.adminLevel || 0) },
      fields: [
        { name: 'secId', type: 'section', label: `${u.username}` },
        { name: 'displayName', label: () => t('field.nameSurname'), type: 'text', required: true },
        { name: 'username', label: () => t('us.usernameField'), type: 'text', required: true, help: () => t('us.usernameChangeHelp') },
        // Kendi hesabında yalnız ad (yetki / durum / yöneticilik BE'de de kilitli).
        ...(kendi ? [] : [{ name: 'isActive', label: () => t('common.active'), type: 'bool', help: () => t('us.activeHelp') }, roleField()]),
        ...(!kendi && benSeviye >= 2 ? [adminField()] : []),
      ],
      onSubmit: async (v) => (await api.update(u.id, {
        displayName: v.displayName,
        username: v.username,
        ...(kendi ? {} : { isActive: v.isActive, role: v.role }),
        ...(!kendi && benSeviye >= 2 ? { adminLevel: Number(v.adminLevel || 0) } : {}),
        updatedAt: v.updatedAt,
      })).data,
      onSaved: async () => { toast(t('us.updated'), 'success'); await reload(); }
    });
  }

  function roleField() {
    return { name: 'role', label: () => t('us.role'), type: 'select', required: true, help: () => t('us.roleHelp'),
      options: [{ value: 'editor', label: t('us.roleEditor') }, { value: 'viewer', label: t('us.roleViewer') }] };
  }

  async function removeUser(u) {
    const ok = await confirmDialog({
      title: t('us.removeTitle'),
      body: t('us.removeBody', { name: u.displayName, user: u.username }),
      confirmLabel: t('us.remove'), danger: true,
    });
    if (!ok) return;
    try {
      await api.remove(u.id);
      toast(t('us.removed', { name: u.displayName }), 'success');
    } catch (err) {
      const msg = err && err.fields && Object.keys(err.fields).length ? Object.values(err.fields)[0] : (err && err.message);
      toast(msg || t('err.GENERIC'), 'danger');
    }
    await reload();
  }

  function adminField() {
    return { name: 'adminLevel', label: () => t('us.adminField'), type: 'select', help: () => t('us.adminHelp'),
      options: [{ value: '0', label: t('us.adminNone') }, { value: '1', label: t('us.adminLevel1') }] };
  }

  function openReset(u) {
    openDrawer({
      title: () => t('us.resetTitle'),
      submitLabel: () => t('us.resetSubmit'),
      values: {},
      fields: [
        { name: 'sec', type: 'section', label: `${u.displayName} · ${u.username}` },
        { name: 'password', label: () => t('us.newPw'), type: 'password', required: true, help: () => t('us.newPwHelp') }
      ],
      onSubmit: async (v) => (await request(`/users/${u.id}?op=sifre`, { method: 'POST', body: { password: v.password } })).data,
      onSaved: async () => { toast(t('us.pwUpdated'), 'success'); }
    });
  }

  render();
  bindLang(container, render);   // dil değişince yeniden çiz (veri closure'da)
}

function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
