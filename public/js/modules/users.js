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
// özel liste (Düzenle + Şifre sıfırla + Kaldır).
// i18n: özel görünüm — bindLang ile dil değişince VERİ ÇEKMEDEN yeniden çizilir
// (arama korunur). Kullanıcı adı/ad soyad veri, çevrilmez.

import { resource, request } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';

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
  catch (err) { container.innerHTML = ''; container.appendChild(errorState({ message: err.message, onRetry: () => viewUsers(container) })); return; }

  const benSeviye = Number(ben.adminLevel || 0);
  const yonetebilir = canWrite && benSeviye >= 1;   // kullanıcı açma / düzenleme
  const dokunabilir = (u) => yonetebilir && (u.id === ben.id || Number(u.adminLevel || 0) < benSeviye);

  let search = '';
  render();
  bindLang(container, render);   // dil değişince yeniden çiz (veri + arama closure'da)

  function render() {
    const q = search.trim().toLocaleLowerCase('tr');
    const shown = q ? rows.filter(u => `${u.displayName} ${u.username}`.toLocaleLowerCase('tr').includes(q)) : rows;

    container.innerHTML = `
      <div class="module-head">
        <div>
          <h2>${esc(t('menu.users'))}</h2>
          <div class="text-muted" style="font-size:13.5px; margin-top:6px;">${esc(t('us.summary', { n: rows.length }))}</div>
          ${yonetebilir ? '' : `<div class="text-muted" style="font-size:12.5px; margin-top:4px;">${esc(t('us.onlyAdmins'))}</div>`}
        </div>
        ${yonetebilir ? `<button class="btn btn-primary" id="us-add">${esc(t('us.new'))}</button>` : ''}
      </div>
      <div class="toolbar"><div class="search">
        <input class="input" type="search" id="us-search" placeholder="${esc(t('us.search'))}" value="${esc(search)}">
      </div></div>
      <div id="us-body"></div>`;

    const body = container.querySelector('#us-body');
    if (shown.length === 0) {
      body.innerHTML = `<div class="state"><div class="state-title">${esc(rows.length === 0 ? t('us.emptyTitle') : t('common.noResults'))}</div>
        <div class="state-msg">${esc(rows.length === 0 ? t('us.empty') : t('us.noMatch'))}</div></div>`;
    } else {
      body.appendChild(tableEl(shown));
    }

    const s = container.querySelector('#us-search');
    s.addEventListener('input', () => { search = s.value; render(); const el = container.querySelector('#us-search'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); });
    container.querySelector('#us-add')?.addEventListener('click', () => openCreate());
  }

  function tableEl(list) {
    const wrap = el('div', 'table-wrap');
    const table = document.createElement('table');
    table.className = 'table';
    table.innerHTML = `<thead><tr><th>${esc(t('field.nameSurname'))}</th><th>${esc(t('us.username'))}</th><th>${esc(t('us.role'))}</th><th>${esc(t('field.status'))}</th><th></th></tr></thead>`;
    const tb = document.createElement('tbody');
    for (const u of list) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${esc(u.displayName)}</td>
        <td class="mono" style="color:var(--color-accent-800)">${esc(u.username)}</td>
        <td>${u.role === 'editor' ? `<span class="tag tag-accent">${esc(t('us.roleEditor'))}</span>` : `<span class="tag tag-neutral">${esc(t('us.roleViewer'))}</span>`}
          ${u.adminLevel ? ` <span class="tag ${u.adminLevel === 2 ? 'tag-warn' : 'tag-success'}">${esc(t(seviyeKey[u.adminLevel]))}</span>` : ''}</td>
        <td>${u.isActive ? `<span class="tag tag-success">${esc(t('common.active'))}</span>` : `<span class="tag tag-neutral">${esc(t('common.inactive'))}</span>`}</td>`;
      const act = document.createElement('td');
      act.className = 'actions';
      if (dokunabilir(u)) {
        act.append(
          btn(t('action.edit'), 'btn-ghost', () => openEdit(u)),
          btn(t('us.resetPw'), 'btn-ghost', () => openReset(u))
        );
        if (u.id !== ben.id) {
          const del = btn(t('us.remove'), 'btn-ghost', () => removeUser(u));
          del.style.color = 'var(--color-danger)';
          act.append(del);
        }
      }
      tr.appendChild(act);
      tb.appendChild(tr);
    }
    table.appendChild(tb);
    wrap.appendChild(table);
    return wrap;
  }

  async function reload() { rows = (await api.listAll()).data; render(); }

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
}

function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
function btn(label, kind, on) {
  const b = document.createElement('button');
  b.className = `btn ${kind} btn-sm`;
  b.textContent = label;
  b.addEventListener('click', on);
  return b;
}
