// Görev Takibi — yeni tasarım (docs/yeni-tasarim-brief.md ekran 23).
//
// Liste (#tasks): başlık + "Günlük hatırlatmayı hazırla" + "+ Yeni Görev"; 4 sayaç-filtre (Açık,
// Geciken, Tamamlandı, Tümü); görünüm: Liste · Kişiye göre · Pano · Kişiler (+ hatırlatma, başlık
// düğmesinden); arama. Liste sütunları: No · Görev (departman · sorumlu · yardımcı · n not) ·
// Öncelik · Termin · Durum · ⋯. Satıra tıklayınca ayrıntı sayfası.
// Ayrıntı (#tasks?id=N): çipler, gecikme uyarısı + "Yeni termin gir", İlerleme (elle girilen
// yüzde + durum), Notlar ve geçmiş (task_events, migration 061 — GET tasks/{id}?op=gecmis,
// POST tasks/{id}?op=not), Bilgiler.
//
// Sorumlular task_people'a FK (primaryAssigneeId / secondaryAssigneeId). Enum (durum/öncelik)
// BE'de TR; ekranda ts.*/prio.* ile çevrilir. Türetilen: kalanGun = termin − bugün (yerel),
// gecikti = durum≠Tamamlandı && kalanGun<0. HESAP YOK: tamamlanma oranı elle girilir.

import { resource, request } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, TASK_STATUS_OPTIONS, TASK_PRIORITY_OPTIONS, withCurrent } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { parseISO, startOfDay } from '../core/report.js';
import { formatPhone } from '../core/phone.js';
import { icon } from '../core/icons.js';
import { pageHead, counterFilter, howBox, rowMenu, mobileCards, progressBar, alertRow } from '../core/ui.js';
import { hk } from '../core/hesapKutusu.js';

const api = resource('tasks');
const peopleApi = resource('task-people');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const DAY_MS = 86400000;
const DONE = 'Tamamlandı';

// Oturum boyu ekran durumu (ayrıntıdan dönünce korunur).
const S = { filter: 'acik', view: 'liste', search: '' };
const VIEWS = [['liste', 'gt.vList'], ['kisi', 'gt.vPerson'], ['pano', 'gt.vBoard'], ['kisiler', 'gt.vPeople']];

// Enum gösterimi (BE TR): anahtar yoksa ham değer.
const statusLabel = (v) => { if (!v) return t('common.dash'); const k = 'ts.' + v; const s = t(k); return s === k ? v : s; };
const prioLabel = (v) => { if (!v) return t('common.dash'); const k = 'prio.' + v; const s = t(k); return s === k ? v : s; };
// Boş seçenek: öncelik isteğe bağlı (her zaman); durum yalnız kayıtta boşsa (ETL) — yoksa select
// ilk seçeneği gösterir ve kaydet boş değeri sessizce "Yüksek"/"Başlamadı" yapardı.
const BLANK = () => ({ value: '', label: t('common.dash') });
const statusOptions = (cur, editing) => {
  const opts = withCurrent(TASK_STATUS_OPTIONS.map(o => ({ value: o.value, label: t('ts.' + o.value) })), cur);
  return editing && !cur ? [BLANK(), ...opts] : opts;
};
const prioOptions = (cur) => [BLANK(), ...withCurrent(TASK_PRIORITY_OPTIONS.map(o => ({ value: o.value, label: t('prio.' + o.value) })), cur)];
const STATUS_TONE = { 'Başlamadı': 'neutral', 'Devam Ediyor': 'accent', 'Beklemede': 'warn', [DONE]: 'success' };
const PRIO_CLS = { 'Yüksek': 'y', 'Orta': 'o', 'Düşük': 'd' };
const statusBadge = (v) => `<span class="status-badge ${STATUS_TONE[v] || 'neutral'}">${esc(statusLabel(v))}</span>`;
const prioPill = (v, key = '') => v
  ? `<span class="gt-pr gt-pr-${PRIO_CLS[v] || 'd'}">${esc(key ? t(key, { p: prioLabel(v) }) : prioLabel(v))}</span>`
  : `<span class="text-muted">${esc(t('common.dash'))}</span>`;
const pctOf = (g) => g.completionRatio != null ? Math.round(g.completionRatio * 100) : 0;   // hesapKatalog: taskCompletion

// Görev kişisi eşleyicisi. updatedAt düzenlemede geri gönderilir (eşzamanlılık denetimi:
// başkası arada değiştirdiyse sunucu 409 döner; eskiden damga gitmediği için üstüne yazılıyordu).
const mapPerson = (r) => ({ id: r.id, name: r.name, email: r.email, phone: r.phone, updatedAt: r.updatedAt });

export async function viewTasks(container, params = {}) {
  const detailId = params.id && /^\d+$/.test(String(params.id)) ? Number(params.id) : null;
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let tasks, people;
  let hist = null, histErr = null;   // ayrıntı: { events, meta }
  // Kaydedilmemiş not taslağı: sayfadaki her değişiklik (durum, kaydırıcı, dil) her şeyi yeniden
  // çiziyor; taslak burada tutulmazsa yazılan not kayboluyordu.
  let noteDraft = '';
  try {
    [people, tasks] = await Promise.all([
      loadLookup('task-people', mapPerson),
      api.listAll().then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ title: t('gt.loadErr'), message: err.message, err, onRetry: () => viewTasks(container, params) }));
    return;
  }
  let reminders = [];   // hatırlatma kartlarının mesajları (kopyalama için)

  // ---------------------------------------------------------------- ortak
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  const dash = () => `<span class="text-muted">${esc(t('common.dash'))}</span>`;
  const sub = (html, cls = '') => html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : '';
  const pName = (id) => id ? (people.byId.get(id)?.name || '#' + id) : '';
  const byId = (id) => tasks.find(g => g.id === id);

  // Görevi türetilmiş alanlarla döndürür (termin, kalanGun, gecikti).
  function derive(g) {
    const today = startOfDay(new Date());
    const due = g.dueDate ? parseISO(g.dueDate) : null;
    const kalanGun = due ? Math.round((startOfDay(due) - today) / DAY_MS) : null;
    const gecikti = g.status !== DONE && kalanGun != null && kalanGun < 0;
    return { ...g, due, kalanGun, gecikti };
  }
  const computed = () => tasks.map(derive);

  // Üç kademeli sıralama: geciken üstte · tamamlanmamış önce · termin sırası (terminsiz sona).
  function sortTasks(rows) {
    return rows.slice().sort((a, b) => {
      if (a.gecikti !== b.gecikti) return a.gecikti ? -1 : 1;
      const done = (r) => r.status === DONE ? 1 : 0;
      if (done(a) !== done(b)) return done(a) - done(b);
      const ta = a.due ? a.due.getTime() : Infinity, tb = b.due ? b.due.getTime() : Infinity;
      return ta - tb || (a.sequence ?? 1e9) - (b.sequence ?? 1e9);
    });
  }
  const taskSub = (g) => [g.department, pName(g.primaryAssigneeId),
    g.secondaryAssigneeId ? t('gt.helperOf', { name: pName(g.secondaryAssigneeId) }) : '',
    g.noteCount ? t('gt.notesN', { n: g.noteCount }) : ''].filter(Boolean).join(' · ');
  function dueHtml(g) {
    if (!g.dueDate) return dash();
    let note = '', cls = '';
    if (g.gecikti) { note = t('gt.overdueBy', { n: -g.kalanGun }); cls = 'r-da'; }
    else if (g.status !== DONE && g.kalanGun != null) note = g.kalanGun === 0 ? t('gt.dueToday') : t('gt.daysLeft', { n: g.kalanGun });
    return `<span class="mono">${esc(fmtDateTR(g.dueDate))}</span>` + sub(esc(note), cls);
  }
  function statusHtml(g) {
    const pct = pctOf(g);
    const bar = g.status !== DONE && pct > 0
      ? `<span class="gt-prog"${hk('taskCompletion', { raw: g.completionRatio ?? 0, pct })}>${progressBar(pct)}<span class="mono">%${pct}</span></span>` : '';
    return `<div class="gt-st">${statusBadge(g.status)}${bar}</div>`;
  }
  const seqHtml = (g) => g.sequence != null ? `<span class="mono text-muted">${esc(String(g.sequence))}</span>` : '';

  // ---------------------------------------------------------------- yazma
  async function reloadTasks() {
    try { tasks = (await api.listAll()).data; } catch (err) { toast(err.message, 'danger'); }
  }
  async function loadHist() {
    try {
      const r = await request('/tasks/' + detailId + '?op=gecmis');
      hist = { events: r.data || [], meta: r.meta || {} }; histErr = null;
    } catch (err) { hist = null; histErr = err; }
  }
  async function refresh() {
    await reloadTasks();
    if (detailId) await loadHist();
    render();
  }
  // Değişiklikler sıraya alınır: art arda iki değişiklikte (kaydırıcıda iki adım, çift tıklama)
  // ikincisi birincinin eski updatedAt'iyle gidip 409 alıyordu. Her istek öncekinin bitip
  // listenin yenilenmesini bekler ve görevin o anki (taze) updatedAt'ini gönderir.
  let patchSirasi = Promise.resolve();
  function patch(g, data, okKey) {
    patchSirasi = patchSirasi.catch(() => {}).then(() => patchNow(g, data, okKey));
    return patchSirasi;
  }
  async function patchNow(g, data, okKey) {
    const cur = byId(g.id) || g;
    try {
      await api.update(g.id, { ...data, updatedAt: cur.updatedAt });
      toast(t(okKey), 'success');
    } catch (err) { toast(err.message, 'danger'); }
    await refresh();
  }
  const markDone = (g) => patch(g, { status: DONE, completionRatio: 1 }, 'gt.markedDone');
  const reopen = (g) => patch(g, { status: 'Devam Ediyor' }, 'gt.reopened');

  async function removeTask(g) {
    const ok = await confirmDialog({ title: t('tsk.deleteTitle'), body: t('tsk.deleteBody'), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await api.remove(g.id); toast(t('tsk.deleted'), 'success'); }
    catch (err) { toast(err.message, 'danger'); return; }
    await reloadTasks();
    if (detailId) location.hash = '#tasks'; else render();
  }
  function taskMenu(g, inDetail = false) {
    if (!canWrite) return [];
    const items = [];
    if (!inDetail) items.push({ label: t('gt.open'), onClick: () => { location.hash = '#tasks?id=' + g.id; } });
    if (!inDetail) items.push({ label: t('action.edit'), onClick: () => openTaskForm(g) });
    if (!inDetail && g.status !== DONE) items.push({ label: t('gt.markDone'), onClick: () => markDone(g) });
    if (g.status === DONE) items.push({ label: t('gt.reopen'), onClick: () => reopen(g) });
    items.push({ label: t('action.delete'), danger: true, onClick: () => removeTask(g) });
    return items;
  }

  // ---------------------------------------------------------------- çizim
  function render() {
    container.innerHTML = '';
    if (detailId) renderDetail(); else renderList();
  }

  function renderList() {
    const rows = computed();
    const counts = {
      acik: rows.filter(g => g.status !== DONE).length,
      gecikti: rows.filter(g => g.gecikti).length,
      tamam: rows.filter(g => g.status === DONE).length,
      tum: rows.length,
    };
    const acts = [];
    const remBtn = el('button', 'btn gt-remb' + (S.view === 'hatirlatma' ? ' on' : ''), esc(t('gt.reminderBtn')));
    remBtn.type = 'button';
    remBtn.id = 'gt-rem';
    remBtn.setAttribute('aria-pressed', S.view === 'hatirlatma' ? 'true' : 'false');
    remBtn.addEventListener('click', () => { S.view = S.view === 'hatirlatma' ? 'liste' : 'hatirlatma'; S.search = ''; render(); });
    acts.push(remBtn);
    if (canWrite) {
      const add = el('button', 'btn btn-primary', esc(t('gt.new')));
      add.type = 'button';
      add.id = 'gt-add';
      add.addEventListener('click', () => openTaskForm(null));
      acts.push(add);
    }
    container.appendChild(pageHead({ title: t('menu.tasks'), desc: t('gt.desc'), actions: acts }));
    container.appendChild(counterFilter({
      items: [
        { id: 'acik', n: counts.acik, label: t('gt.cOpen'), desc: t('gt.cOpenD') },
        { id: 'gecikti', n: counts.gecikti, label: t('gt.cLate'), desc: t('gt.cLateD'), tone: counts.gecikti ? 'da' : '' },
        { id: 'tamam', n: counts.tamam, label: t('gt.cDone'), tone: 'ok' },
        { id: 'tum', n: counts.tum, label: t('gt.cAll') },
      ],
      active: S.view === 'liste' ? S.filter : '',
      onChange: (id) => { S.filter = id; S.view = 'liste'; render(); },
    }));

    const tools = el('div', 'toolbar ss-tools gt-tools');
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('gt.viewAria'));
    seg.innerHTML = VIEWS.map(([v, k]) =>
      `<label class="seg-opt"><input type="radio" name="gt-view" value="${v}"${S.view === v ? ' checked' : ''}>${esc(t(k))}</label>`).join('');
    seg.addEventListener('change', (e) => { S.view = e.target.value; S.search = ''; render(); });
    tools.appendChild(seg);
    tools.appendChild(el('span', 'ur-sp'));
    if (S.view === 'liste' || S.view === 'kisiler') {
      const ph = t(S.view === 'liste' ? 'gt.searchPh' : 'gt.searchPeoplePh');
      const box = el('div', 'search', `<input class="input" type="search" id="gt-search" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(S.search)}">`);
      tools.appendChild(box);
    }
    container.appendChild(tools);
    const body = el('div', 'gt-body');
    container.appendChild(body);
    const paint = () => {
      body.innerHTML = '';
      if (S.view === 'liste') body.appendChild(viewList(rows));
      else if (S.view === 'kisi') body.appendChild(viewPerson(rows));
      else if (S.view === 'pano') body.appendChild(viewBoard(rows, counts));
      else if (S.view === 'kisiler') body.appendChild(viewPeople(rows));
      else body.appendChild(viewReminder(rows));
    };
    tools.querySelector('#gt-search')?.addEventListener('input', (e) => { S.search = e.target.value; paint(); });
    paint();
    if (S.view === 'liste') container.appendChild(howBox([
      `<b>${esc(t('gt.how1T'))}</b> ${esc(t('gt.how1'))}`,
      `<b>${esc(t('gt.how2T'))}</b> ${esc(t('gt.how2'))}`,
    ]));
  }

  const norm = (s) => String(s ?? '').toLocaleLowerCase('tr');
  function viewList(rows) {
    const f = S.filter;
    const all = sortTasks(rows.filter(g => f === 'tum' ? true : f === 'tamam' ? g.status === DONE : f === 'gecikti' ? g.gecikti : g.status !== DONE));
    const q = norm(S.search).trim();
    const list = q ? all.filter(g => [g.description, g.department, pName(g.primaryAssigneeId), pName(g.secondaryAssigneeId), g.sequence]
      .some(v => norm(v).includes(q))) : all;
    const wrap = el('div');
    if (!tasks.length) {
      wrap.appendChild(emptyState({ title: t('gt.emptyT'), message: t('gt.emptyB'),
        actionLabel: canWrite ? t('gt.new') : '', onAction: canWrite ? () => openTaskForm(null) : null }));
      return wrap;
    }
    wrap.appendChild(el('p', 'ss-sum gt-sum', esc(q ? t('gt.sumF', { n: list.length, total: all.length }) : t('gt.sumN', { n: list.length }))));
    if (!list.length) { wrap.appendChild(el('p', 'text-muted gt-none', esc(t('gt.emptyQ')))); return wrap; }
    const box = el('div', 'has-cards');
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table gt-t">
      <thead><tr><th scope="col" class="gt-no">${esc(t('gt.cNo'))}</th><th scope="col">${esc(t('gt.cTask'))}</th>
        <th scope="col">${esc(t('gt.cPrio'))}</th><th scope="col">${esc(t('gt.cDue'))}</th><th scope="col">${esc(t('gt.cStatus'))}</th>
        ${canWrite ? `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>` : ''}</tr></thead>
      <tbody>${list.map(g => `<tr class="row-click" data-id="${g.id}">
        <td class="gt-no">${seqHtml(g)}</td>
        <td><a class="gt-l" href="#tasks?id=${g.id}">${esc(g.description || t('common.dash'))}</a>${sub(esc(taskSub(g)))}</td>
        <td>${prioPill(g.priority)}</td><td>${dueHtml(g)}</td><td>${statusHtml(g)}</td>
        ${canWrite ? '<td class="actions"></td>' : ''}</tr>`).join('')}</tbody></table>`;
    if (canWrite) tw.querySelectorAll('tr[data-id]').forEach(tr => {
      const g = list.find(x => x.id === Number(tr.dataset.id));
      tr.querySelector('.actions').appendChild(rowMenu(taskMenu(g), { label: t('gt.menuAria', { name: '#' + (g.sequence ?? g.id) }) }));
    });
    tw.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr || e.target.closest('a, button, .more, [data-hk]') || String(window.getSelection?.() || '')) return;
      location.hash = '#tasks?id=' + tr.dataset.id;
    });
    box.appendChild(tw);
    box.appendChild(mobileCards(list, {
      rowId: (g) => g.id,
      title: (g) => `${g.sequence != null ? `<span class="mono text-muted gt-mno">${esc(String(g.sequence))}</span>` : ''}${esc(g.description || t('common.dash'))}`,
      sub: (g) => esc(taskSub(g)),
      fields: [
        { label: () => t('gt.cPrio'), html: (g) => prioPill(g.priority) },
        { label: () => t('gt.cStatus'), html: (g) => statusHtml(g) },
        { label: () => t('gt.cDue'), html: (g) => dueHtml(g), wide: true },
      ],
      menu: canWrite ? (g) => taskMenu(g) : null,
      onOpen: (g) => { location.hash = '#tasks?id=' + g.id; },
    }));
    wrap.appendChild(box);
    return wrap;
  }

  function panel(titleKey, subText, inner, headExtra = null) {
    const s = el('section', 'dt-pn');
    s.innerHTML = `<div class="dt-pn-h"><h3>${esc(t(titleKey))}</h3>${subText ? `<span class="text-muted">${esc(subText)}</span>` : ''}</div>`;
    if (headExtra) { s.firstChild.appendChild(el('span', 'ur-sp')); s.firstChild.appendChild(headExtra); }
    if (typeof inner === 'string') s.appendChild(el('div', '', inner)); else s.appendChild(inner);
    return s;
  }

  // Kişiye göre: sorumlu olduğu görev sayıları (eski "Kişi Özeti").
  function viewPerson(rows) {
    const ids = [...new Set(rows.map(g => g.primaryAssigneeId).filter(v => v != null))];
    const sum = ids.map(id => {
      const mine = rows.filter(g => g.primaryAssigneeId === id);
      return { id, name: pName(id), total: mine.length, open: mine.filter(g => g.status !== DONE).length,
        done: mine.filter(g => g.status === DONE).length, late: mine.filter(g => g.gecikti).length,
        helper: rows.filter(g => g.secondaryAssigneeId === id).length };
    }).sort((a, b) => b.late - a.late || b.open - a.open || a.name.localeCompare(b.name, 'tr'));
    if (!sum.length) return panel('gt.vPerson', '', `<p class="text-muted gt-none gt-pad">${esc(t('gt.noPersonTasks'))}</p>`);
    const n = (v) => `<span class="mono">${esc(fmtTr(v))}</span>`;
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table gt-pt"><thead><tr>
      <th scope="col">${esc(t('gt.pcPerson'))}</th><th scope="col" class="num">${esc(t('gt.cOpen'))}</th>
      <th scope="col" class="num">${esc(t('gt.cLate'))}</th><th scope="col" class="num">${esc(t('gt.cDone'))}</th>
      <th scope="col" class="num">${esc(t('gt.pcTotal'))}</th><th scope="col" class="num">${esc(t('gt.pcHelper'))}</th></tr></thead>
      <tbody>${sum.map(k => `<tr><td class="prc-b">${esc(k.name)}</td><td class="num">${n(k.open)}</td>
        <td class="num">${k.late ? `<b class="mono r-da">${esc(fmtTr(k.late))}</b>` : n(0)}</td><td class="num">${n(k.done)}</td>
        <td class="num">${n(k.total)}</td><td class="num">${n(k.helper)}</td></tr>`).join('')}</tbody></table>`;
    const box = el('div', 'has-cards');
    box.appendChild(tw);
    box.appendChild(mobileCards(sum, {
      rowId: (k) => k.id, title: (k) => esc(k.name),
      aside: (k) => k.late ? `<b class="mono r-da">${esc(t('gt.badgeOverdue', { n: k.late }))}</b>` : '',
      fields: [
        { label: () => t('gt.cOpen'), html: (k) => n(k.open) },
        { label: () => t('gt.cDone'), html: (k) => n(k.done) },
        { label: () => t('gt.pcTotal'), html: (k) => n(k.total) },
        { label: () => t('gt.pcHelper'), html: (k) => n(k.helper) },
      ],
    }));
    return panel('gt.vPerson', t('gt.personSub'), box);
  }

  // Pano: durum dağılımı + yaklaşan/geciken (bugünkü sayımlar).
  function viewBoard(rows, c) {
    const dist = ['Başlamadı', 'Devam Ediyor', 'Beklemede', DONE].map(st => [st, rows.filter(g => g.status === st).length]);
    const maxD = Math.max(1, ...dist.map(d => d[1]));
    const tone = { [DONE]: 'ok', 'Devam Ediyor': '', 'Beklemede': 'wa', 'Başlamadı': '' };
    const distHtml = `<div class="gt-dist">${dist.map(([st, k]) => `<div class="gt-dist-r"><span>${esc(statusLabel(st))}</span>
      ${progressBar(k / maxD * 100, { tone: tone[st] })}<span class="mono">${esc(fmtTr(k))}</span></div>`).join('')}</div>`;
    const week = rows.filter(g => g.status !== DONE && g.kalanGun != null && g.kalanGun >= 0 && g.kalanGun <= 7).length;
    const rate = c.tum ? Math.round(c.tamam / c.tum * 100) : 0;
    const card = (lbl, d, v, cls = '') => `<div class="gt-sc"><div><div class="gt-sc-l">${esc(lbl)}</div><div class="text-muted">${esc(d)}</div></div><div class="gt-sc-v mono ${cls}">${esc(v)}</div></div>`;
    const cards = `<div class="gt-scs">${card(t('gt.bLate'), t('gt.bLateD'), fmtTr(c.gecikti), c.gecikti ? 'r-da' : '')}
      ${card(t('gt.bWeek'), t('gt.bWeekD'), fmtTr(week), week ? 'r-wa' : '')}
      ${card(t('gt.bRate'), t('gt.cardRateSub', { done: fmtTr(c.tamam), total: fmtTr(c.tum) }), '%' + rate, 'r-ok')}</div>`;
    const grid = el('div', 'dt-two gt-board');
    grid.appendChild(panel('gt.bDist', '', distHtml));
    grid.appendChild(panel('gt.bSoon', '', cards));
    return grid;
  }

  // Kişiler: görev atanabilecek kişiler (eski taskPeople.js).
  function viewPeople(rows) {
    const q = norm(S.search).trim();
    const list = people.rows.filter(p => !q || [p.name, p.email, p.phone].some(v => norm(v).includes(q)));
    const openOf = (id) => rows.filter(g => g.primaryAssigneeId === id && g.status !== DONE).length;
    let add = null;
    if (canWrite) {
      add = el('button', 'btn btn-sm', esc(t('gt.newPerson')));
      add.type = 'button';
      add.id = 'gt-add-person';
      add.addEventListener('click', () => openPersonForm(null));
    }
    if (!people.rows.length) return panel('gt.vPeople', t('gt.peopleSub'), `<p class="text-muted gt-none gt-pad">${esc(t('tp.empty'))}</p>`, add);
    if (!list.length) return panel('gt.vPeople', t('gt.peopleSub'), `<p class="text-muted gt-none gt-pad">${esc(t('gt.emptyQ'))}</p>`, add);
    const menu = (p) => canWrite ? [
      { label: t('action.edit'), onClick: () => openPersonForm(p) },
      { label: t('action.delete'), danger: true, onClick: () => removePerson(p) },
    ] : [];
    const mail = (p) => p.email ? `<a class="prc-rl" href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : dash();
    const tel = (p) => p.phone ? `<span class="mono">${esc(formatPhone(p.phone))}</span>` : dash();
    const box = el('div', 'has-cards');
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table gt-ppl"><thead><tr><th scope="col">${esc(t('gt.kName'))}</th><th scope="col">${esc(t('field.email'))}</th>
      <th scope="col">${esc(t('field.phone'))}</th><th scope="col" class="num">${esc(t('gt.kOpenN'))}</th>
      ${canWrite ? `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>` : ''}</tr></thead>
      <tbody>${list.map(p => `<tr data-id="${p.id}"><td class="prc-b">${esc(p.name || '')}</td><td>${mail(p)}</td><td>${tel(p)}</td>
        <td class="num mono">${esc(fmtTr(openOf(p.id)))}</td>${canWrite ? '<td class="actions"></td>' : ''}</tr>`).join('')}</tbody></table>`;
    if (canWrite) tw.querySelectorAll('tr[data-id]').forEach(tr => {
      const p = list.find(x => x.id === Number(tr.dataset.id));
      tr.querySelector('.actions').appendChild(rowMenu(menu(p), { label: t('gt.menuAria', { name: p.name }) }));
    });
    box.appendChild(tw);
    box.appendChild(mobileCards(list, {
      rowId: (p) => p.id, title: (p) => esc(p.name || ''),
      aside: (p) => `<span class="mono">${esc(t('gt.openN', { n: openOf(p.id) }))}</span>`,
      fields: [{ label: () => t('field.email'), html: mail, wide: true }, { label: () => t('field.phone'), html: tel, wide: true }],
      menu: canWrite ? menu : null,
    }));
    return panel('gt.vPeople', t('gt.peopleSub'), box, add);
  }

  // Günlük hatırlatma: sorumlu başına açık görevler, kopyalanacak mesaj.
  function viewReminder(rows) {
    const ids = [...new Set(rows.map(g => g.primaryAssigneeId).filter(v => v != null))];
    reminders = ids.map(id => {
      const open = rows.filter(g => g.primaryAssigneeId === id && g.status !== DONE)
        .sort((a, b) => (a.due ? a.due.getTime() : Infinity) - (b.due ? b.due.getTime() : Infinity));
      if (!open.length) return null;
      const p = people.byId.get(id) || {};
      const late = open.filter(g => g.gecikti).length;
      const lines = open.map(g => {
        const dateTxt = g.dueDate ? fmtDateTR(g.dueDate) : t('common.dash');
        const durum = g.gecikti ? t('gt.msgOverdue', { n: -g.kalanGun })
          : g.kalanGun != null ? t('gt.msgRemaining', { n: g.kalanGun }) : '';
        return t('gt.msgLine', { task: g.description || '', date: dateTxt, status: durum });
      });
      const msg = t('gt.msgGreeting', { name: p.name || '' }) + '\n' + lines.join('\n');
      return { id, name: p.name || '', phone: p.phone ? formatPhone(p.phone) : '', openCount: open.length, late, msg };
    }).filter(Boolean);
    const inner = el('div', 'gt-rems');
    if (!reminders.length) inner.innerHTML = `<p class="text-muted gt-none">${esc(t('gt.noReminders'))}</p>`;
    reminders.forEach((r, i) => {
      const c = el('div', 'gt-rem', `<div class="gt-rem-h"><span class="prc-b">${esc(r.name)}</span>
        ${r.phone ? `<span class="mono text-muted">${esc(r.phone)}</span>` : ''}
        <span class="status-badge ${r.late ? 'danger' : 'neutral'}">${esc(t('gt.badgeOpen', { n: r.openCount }) + (r.late ? ' · ' + t('gt.badgeOverdue', { n: r.late }) : ''))}</span>
        <span class="ur-sp"></span><button type="button" class="btn btn-sm gt-copy" data-i="${i}">${esc(t('gt.copy'))}</button></div>
        <pre class="gt-rem-msg">${esc(r.msg)}</pre>`);
      inner.appendChild(c);
    });
    inner.addEventListener('click', async (e) => {
      const b = e.target.closest('.gt-copy');
      const r = b && reminders[Number(b.dataset.i)];
      if (!r) return;
      try { await navigator.clipboard.writeText(r.msg); toast(t('gt.copied'), 'success'); }
      catch { toast(t('gt.copyFail'), 'danger'); }
    });
    return panel('gt.rTitle', t('gt.reminderSub'), inner);
  }

  // ---------------------------------------------------------------- ayrıntı sayfası
  const dt = (iso) => iso ? `${fmtDateTR(String(iso).slice(0, 10))} ${String(iso).slice(11, 16)}` : '';
  function renderDetail() {
    const back = el('a', 'dt-back', `${icon('prev', 14)}<span>${esc(t('menu.tasks'))}</span>`);
    back.href = '#tasks';
    container.appendChild(back);
    const raw = byId(detailId);
    if (!raw) {
      container.appendChild(emptyState({ title: t('gt.dNotFound'), message: t('gt.dNotFoundB'),
        actionLabel: t('menu.tasks'), onAction: () => { location.hash = '#tasks'; } }));
      return;
    }
    const g = derive(raw);
    const meta = hist?.meta || {};

    // Başlık
    const head = el('div', 'module-head page-head dt-head');
    const left = el('div', 'page-head-text');
    left.appendChild(el('div', 'dt-chips',
      `<span class="mono text-muted">#${esc(String(g.sequence ?? g.id))}</span>${g.priority ? prioPill(g.priority, 'gt.prioOf') : ''}${statusBadge(g.status)}`
      + (g.gecikti ? `<span class="status-badge danger">${esc(t('gt.overdueBy', { n: -g.kalanGun }))}</span>` : '')));
    left.appendChild(el('h2', 'dt-h', esc(g.description || t('common.dash'))));
    const desc = [g.department ? t('gt.deptOf', { d: g.department }) : '', g.primaryAssigneeId ? t('gt.primaryOf', { name: pName(g.primaryAssigneeId) }) : '',
      g.secondaryAssigneeId ? t('gt.helperOf', { name: pName(g.secondaryAssigneeId) }) : ''].filter(Boolean).join(' · ');
    if (desc) left.appendChild(el('p', 'page-desc', esc(desc)));
    head.appendChild(left);
    if (canWrite) {
      const acts = el('div', 'page-acts');
      acts.appendChild(rowMenu(taskMenu(g, true), { label: t('gt.dMenuAria') }));
      const ed = el('button', 'btn', esc(t('action.edit')));
      ed.type = 'button';
      ed.id = 'gt-edit';
      ed.addEventListener('click', () => openTaskForm(raw));
      acts.appendChild(ed);
      if (g.status !== DONE) {
        const dn = el('button', 'btn btn-primary', esc(t('gt.markDone')));
        dn.type = 'button';
        dn.id = 'gt-done';
        dn.addEventListener('click', () => markDone(raw));
        acts.appendChild(dn);
      }
      head.appendChild(acts);
    }
    container.appendChild(head);

    if (g.gecikti) {
      container.appendChild(alertRow({ tone: 'da',
        html: `<b>${esc(t('gt.lateAlertB', { date: fmtDateTR(g.dueDate), n: -g.kalanGun }))}</b> ${esc(t('gt.lateAlert'))}`,
        action: canWrite ? { label: t('gt.newDue'), onClick: () => openDueForm(raw) } : null }));
    }

    const grid = el('div', 'gt-dg');
    const col = el('div', 'gt-col');
    col.appendChild(progressPanel(g, raw, meta));
    col.appendChild(historyPanel(g));
    const aside = el('aside', 'gt-col');
    aside.appendChild(infoPanel(g, meta));
    aside.appendChild(howBox([
      `<b>${esc(t('gt.dHow1T'))}</b> ${esc(t('gt.dHow1'))}`,
      `<b>${esc(t('gt.dHow2T'))}</b> ${esc(t('gt.dHow2'))}`,
    ]));
    grid.appendChild(col);
    grid.appendChild(aside);
    container.appendChild(grid);
  }

  function progressPanel(g, raw, meta) {
    const pct = pctOf(g);
    const upd = meta.updatedAt ? (meta.updatedBy ? t('gt.lastUpdate', { date: fmtDateTR(String(meta.updatedAt).slice(0, 10)), name: meta.updatedBy })
      : t('gt.lastUpdateD', { date: fmtDateTR(String(meta.updatedAt).slice(0, 10)) })) : '';
    const b = el('div', 'dt-pn-b gt-prg');
    b.innerHTML = `<div class="gt-big"><span class="gt-big-n mono"${hk('taskCompletion', { raw: g.completionRatio ?? 0, pct })}>%${pct}</span>
        <span class="text-muted">${esc(t('gt.progHint'))}</span></div>
      ${canWrite
        ? `<input type="range" class="gt-rg" id="gt-range" min="0" max="100" step="5" value="${pct}" aria-label="${esc(t('gt.progAria'))}">`
        : progressBar(pct, { tone: g.status === DONE ? 'ok' : '' })}
      <div class="gt-stw"><span class="text-muted">${esc(t('field.status'))}</span>
      ${canWrite ? `<div class="seg gt-seg" role="radiogroup" aria-label="${esc(t('field.status'))}">${TASK_STATUS_OPTIONS.map(o =>
        `<label class="seg-opt"><input type="radio" name="gt-status" value="${esc(o.value)}"${g.status === o.value ? ' checked' : ''}>${esc(statusLabel(o.value))}</label>`).join('')}</div>`
        : statusBadge(g.status)}</div>`;
    const rg = b.querySelector('#gt-range');
    if (rg) {
      const big = b.querySelector('.gt-big-n');
      rg.addEventListener('input', () => { big.textContent = '%' + rg.value; });
      rg.addEventListener('change', () => {
        const v = Number(rg.value);
        if (v !== pct) patch(raw, { completionRatio: v / 100 }, 'toast.saved');
      });
    }
    b.querySelector('.gt-seg')?.addEventListener('change', (e) => {
      if (e.target.value && e.target.value !== g.status) patch(raw, { status: e.target.value }, 'toast.saved');
    });
    return panel('gt.pProgress', upd, b);
  }

  // Geçmiş satırı: alan değişikliği "Alan eski → yeni".
  function changeHtml(e) {
    const v = (x, f) => x == null || x === '' ? t('common.dash') : f(x);
    const pair = (lbl, a, b, mono = false) => `${esc(t(lbl))} <span class="${mono ? 'mono ' : ''}text-muted">${esc(a)}</span> → <b class="${mono ? 'mono' : ''}">${esc(b)}</b>`;
    const pct = (x) => '%' + Math.round(Number(x) * 100);
    const date = (x) => fmtDateTR(x);
    const per = (x) => pName(Number(x));
    switch (e.field) {
      case 'status': return pair('gt.fStatus', v(e.oldValue, statusLabel), v(e.newValue, statusLabel));
      case 'completionRatio': return pair('gt.fProgress', v(e.oldValue, pct), v(e.newValue, pct), true);
      case 'dueDate': return pair('gt.fDue', v(e.oldValue, date), v(e.newValue, date), true);
      case 'priority': return pair('gt.fPrio', v(e.oldValue, prioLabel), v(e.newValue, prioLabel));
      case 'primaryAssigneeId': return pair('gt.fPrimary', v(e.oldValue, per), v(e.newValue, per));
      case 'secondaryAssigneeId': return pair('gt.fSecondary', v(e.oldValue, per), v(e.newValue, per));
      case 'department': return pair('gt.fDept', v(e.oldValue, String), v(e.newValue, String));
      case 'sequence': return pair('gt.fSeq', v(e.oldValue, String), v(e.newValue, String), true);
      case 'description': return esc(t('gt.fDesc')) + (e.newValue ? `<p class="gt-tl-old">${esc(e.newValue)}</p>` : '');
      case 'notes': return esc(t('gt.fNotes'));
      default: return esc(e.field || '');
    }
  }
  function historyPanel(g) {
    const evs = hist?.events || [];
    const nNote = evs.filter(e => e.kind === 'not').length, nCh = evs.length - nNote;
    const wrap = el('div');
    if (canWrite) {
      const f = el('div', 'dt-pn-b gt-nf');
      f.innerHTML = `<label class="field-label" for="gt-note">${esc(t('gt.noteLbl'))}</label>
        <textarea class="input gt-note" id="gt-note" rows="3" maxlength="5000" placeholder="${esc(t('gt.notePh'))}"></textarea>
        <div class="gt-nf-r"><span class="text-muted">${esc(t('gt.noteHint'))}</span><span class="ur-sp"></span>
        <button type="button" class="btn btn-primary btn-sm" id="gt-note-save" disabled>${esc(t('gt.noteSave'))}</button></div>`;
      const ta = f.querySelector('#gt-note'), sb = f.querySelector('#gt-note-save');
      ta.value = noteDraft; sb.disabled = !noteDraft.trim();
      ta.addEventListener('input', () => { noteDraft = ta.value; sb.disabled = !ta.value.trim(); });
      sb.addEventListener('click', async () => {
        const body = ta.value.trim();
        if (!body) return;
        sb.disabled = true;
        try {
          await request('/tasks/' + g.id + '?op=not', { method: 'POST', body: { body } });
          noteDraft = '';
          toast(t('gt.noteSaved'), 'success');
        } catch (err) { toast(err.message, 'danger'); sb.disabled = false; return; }
        await refresh();
      });
      wrap.appendChild(f);
    }
    const b = el('div', 'dt-pn-b gt-tlw');
    const who = (e) => esc(e.userName || t('gt.unknownUser'));
    const items = evs.map(e => {
      if (e.kind === 'not') return `<li><span class="gt-ic nt">${icon('note', 15)}</span><div>
        <div class="gt-who"><b>${who(e)}</b> ${esc(t('gt.noteAdded'))} · ${esc(dt(e.createdAt))}</div><p class="gt-tl-p">${esc(e.body || '')}</p></div></li>`;
      if (e.kind === 'olusturdu') return `<li><span class="gt-ic">${icon('plus', 15)}</span><div>
        <div class="gt-who"><b>${who(e)}</b> · ${esc(dt(e.createdAt))}</div>
        <div class="gt-ch">${esc(t('gt.evCreated'))}${e.newValue ? ` · ${esc(t('gt.fDue').toLocaleLowerCase('tr'))} <span class="mono">${esc(fmtDateTR(e.newValue))}</span>` : ''}</div></div></li>`;
      return `<li><span class="gt-ic">${icon('edit', 15)}</span><div><div class="gt-who"><b>${who(e)}</b> · ${esc(dt(e.createdAt))}</div>
        <div class="gt-ch">${changeHtml(e)}</div></div></li>`;
    });
    if (g.notes) items.push(`<li class="gt-old"><span class="gt-ic nt">${icon('note', 15)}</span><div>
      <div class="gt-who"><b>${esc(t('gt.oldNotes'))}</b> · ${esc(t('gt.oldNotesSub'))}</div><p class="gt-tl-p">${esc(g.notes)}</p></div></li>`);
    if (histErr) b.innerHTML = `<p class="text-muted gt-none">${esc(t('gt.histErr'))} ${esc(histErr.message || '')}</p>`;
    if (items.length) b.innerHTML += `<ol class="gt-tln">${items.join('')}</ol>`;
    else if (!histErr) b.innerHTML = `<p class="text-muted gt-none">${esc(t('gt.noHistory'))}</p>`;
    wrap.appendChild(b);
    return panel('gt.pNotes', hist ? t('gt.notesSum', { n: nNote, m: nCh }) : '', wrap);
  }

  function infoPanel(g, meta) {
    const av = (id) => id ? `<span class="gt-avw"><span class="gt-av" aria-hidden="true">${esc((pName(id) || '?').trim().charAt(0).toLocaleUpperCase('tr'))}</span>${esc(pName(id))}</span>` : dash();
    const rows = [
      ['gt.kDept', g.department ? esc(g.department) : dash()],
      ['gt.kPrimary', av(g.primaryAssigneeId)],
      ['gt.kSecondary', av(g.secondaryAssigneeId)],
      ['gt.kPrio', prioPill(g.priority)],
      ['gt.kDue', dueHtml(g)],
      ['gt.kCreated', meta.createdAt ? (meta.createdBy ? esc(meta.createdBy) : '') + sub(esc(fmtDateTR(String(meta.createdAt).slice(0, 10))), meta.createdBy ? '' : 'gt-cs') : dash()],
    ];
    const b = el('div', 'dt-pn-b', `<dl class="gt-kv">${rows.map(([k, v]) => `<dt>${esc(t(k))}</dt><dd>${v}</dd>`).join('')}</dl>`);
    return panel('gt.pInfo', '', b);
  }

  // ---------------------------------------------------------------- çekmeceler
  function openTaskForm(row) {
    const editing = !!row;
    const primaryFk = new FkSelect({ source: people.source, rows: people.rows, value: row?.primaryAssigneeId ?? null, placeholder: t('tsk.selectPerson') });
    const secondaryFk = new FkSelect({ source: people.source, rows: people.rows, value: row?.secondaryAssigneeId ?? null, placeholder: t('tsk.selectPerson') });
    openDrawer({
      title: () => t(editing ? 'tsk.editTitle' : 'tsk.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      // Yeni görevde varsayılanlar önceki gibi (boş seçenek eklenmeden önce ilk seçenek "Yüksek"ti).
      values: editing ? { ...row } : { status: 'Başlamadı', priority: 'Yüksek' },
      fields: [
        { name: 'secId', type: 'section', label: () => t('tsk.secTask') },
        { name: 'sequence', label: () => t('field.sequence'), type: 'number' },
        { name: 'description', label: () => t('tsk.description'), type: 'textarea', required: true },
        { name: 'department', label: () => t('tsk.department'), type: 'text' },
        { name: 'priority', label: () => t('tsk.priority'), type: 'select', options: prioOptions(row?.priority) },
        { name: 'secAssign', type: 'section', label: () => t('tsk.secAssign') },
        { name: 'primaryAssigneeId', label: () => t('tsk.primary'), type: 'fk', fk: primaryFk },
        { name: 'secondaryAssigneeId', label: () => t('tsk.secondary'), type: 'fk', fk: secondaryFk },
        { name: 'dueDate', label: () => t('field.dueDate'), type: 'date' },
        { name: 'status', label: () => t('field.status'), type: 'select', options: statusOptions(row?.status, editing) },
        { name: 'completionRatio', label: () => t('tsk.completionRatio'), type: 'number', step: 'any', help: () => t('tsk.completionHelp') },
        { name: 'notes', label: () => t('tsk.notes'), type: 'textarea', help: () => t('gt.oldNotesHelp') },
      ],
      onSubmit: async (v) => {
        if (v.status === '') delete v.status;   // boş durum seçili kaldı: kayıttaki (boş) değer korunur
        return (editing ? await api.update(row.id, v) : await api.create(v)).data;
      },
      onSaved: async (saved) => {
        toast(t(editing ? 'tsk.updated' : 'tsk.added'), 'success');
        if (!editing && saved?.id) { await reloadTasks(); location.hash = '#tasks?id=' + saved.id; return; }
        await refresh();
      },
    });
  }

  function openDueForm(row) {
    openDrawer({
      title: () => t('gt.newDueTitle'),
      submitLabel: () => t('action.save'),
      values: { dueDate: row.dueDate || '' },
      fields: [{ name: 'dueDate', label: () => t('field.dueDate'), type: 'date', required: true }],
      onSubmit: async (v) => (await api.update(row.id, { dueDate: v.dueDate, updatedAt: row.updatedAt })).data,
      onSaved: async () => { toast(t('gt.dueSaved'), 'success'); await refresh(); },
    });
  }

  function openPersonForm(row) {
    const editing = !!row;
    openDrawer({
      title: () => t(editing ? 'tp.editTitle' : 'tp.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : {},
      fields: [
        { name: 'name', label: () => t('field.fullName'), type: 'text', required: true },
        { name: 'email', label: () => t('field.email'), type: 'text' },
        { name: 'phone', label: () => t('field.phone'), type: 'phone' },
      ],
      onSubmit: async (v) => (editing ? await peopleApi.update(row.id, v) : await peopleApi.create(v)).data,
      onSaved: async () => { toast(t(editing ? 'tp.updated' : 'tp.added'), 'success'); await reloadPeople(); },
    });
  }

  async function removePerson(row) {
    const ok = await confirmDialog({ title: t('tp.deleteTitle'), body: t('common.deleteShort', { name: row.name }), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    // Silinen kişinin görevlerdeki ataması sunucuda boşalır: görevler de yeniden yüklenir,
    // yoksa satırlar "#id" gösterir ve görev yeniden kaydedilince silinmiş id geri gider.
    try { await peopleApi.remove(row.id); toast(t('tp.deleted'), 'success'); await reloadTasks(); await reloadPeople(); }
    catch (err) { toast(err.message, 'danger'); }
  }

  async function reloadPeople() {
    try { people = await loadLookup('task-people', mapPerson); }
    catch (err) { toast(err.message, 'danger'); }
    render();
  }

  // İlk çizim en sonda (TDZ: yukarıdaki tanımlar hazır olsun).
  if (detailId && byId(detailId)) await loadHist();
  render();
  bindLang(container, render);
}
