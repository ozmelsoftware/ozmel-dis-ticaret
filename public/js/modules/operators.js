// Operatörler — yeni tasarım (docs/yeni-tasarim-brief.md ekran 25).
// Liste: 4 sayaç-filtre (Aktif, Yetkinliği girilmemiş, Pasif, Tümü) + görünüm Liste · Performans
// + arama. Tablo: Ad soyad · Yetkin operasyonlar · Durum · ⋯ (Düzenle, Sil). Sicil no listeden
// kalktı; satır açılınca sicil no ve yetkin operasyonların adları görünür.
// Performans: production kayıtlarının operatöre göre SALT OKUNUR özeti (hesap değişmedi);
// üretim kayıtları ve çalışma saatleri yalnız bu görünüm ilk açılınca yüklenir.
// Görünüm + dönem localStorage'da; yeni BE ucu yok. i18n: veri değerleri (ad/sicil) çevrilmez.

import { resource, request } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDuration } from '../core/format.js';
import { downtimeMinutes } from '../core/capacity.js';
import { thresholdClass, startOfDay, mondayOf, addDays, parseISO } from '../core/report.js';
import { hk } from '../core/hesapKutusu.js';
import { icon } from '../core/icons.js';
import { pageHead, counterFilter, howBox, rowMenu, mobileCards } from '../core/ui.js';

const operatorsApi = resource('operators');
const operationsApi = resource('operations');
const productionApi = resource('production');

// Salt okuma mu? Oturum rolu editor degilse yazma kapali.
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

const TAB_LS = 'ozmel.opr.tab';         // 'liste' | 'perf'
const RANGE_LS = 'ozmel.opr.perfRange'; // 'haftalik' | 'aylik' | 'tumu'
const TARGET_THRESHOLD = 90;            // hedef gerçekleşme eşiği (report.js:thresholdClass)

const readTab = () => { try { const v = localStorage.getItem(TAB_LS); return v === 'perf' ? 'perf' : 'liste'; } catch { return 'liste'; } };
const writeTab = (v) => { try { localStorage.setItem(TAB_LS, v); } catch {} };
const readRange = () => { try { const v = localStorage.getItem(RANGE_LS); return (v === 'aylik' || v === 'tumu') ? v : 'haftalik'; } catch { return 'haftalik'; } };
const writeRange = (v) => { try { localStorage.setItem(RANGE_LS, v); } catch {} };

// Oturum boyu liste durumu.
const S = { filter: 'aktif', search: '', openRow: null };

export async function viewOperators(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let operations, operators;
  try {
    [operations, operators] = await Promise.all([
      operationsApi.listAll().then(r => r.data),
      operatorsApi.listAll().then(r => r.data),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ title: t('opr.loadErr'), message: err.message, err, onRetry: () => viewOperators(container) }));
    return;
  }
  const opName = new Map(operations.map(o => [o.id, o.name]));
  const opsSource = async () => ({ rows: operations.map(o => ({ id: o.id, name: o.name })), total: operations.length });

  let tab = readTab();
  let range = readRange();
  let perf = null, perfErr = null, perfLoading = false;   // { production, wh }

  // ---------------------------------------------------------------- ortak
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  const norm = (s) => String(s ?? '').toLocaleLowerCase('tr');
  const skillNames = (o) => o.skills.map(id => opName.get(id) || '#' + id);
  const skillsHtml = (o) => o.skills.length
    ? esc(t('opr.nOps', { n: o.skills.length }))
    : `<span class="r-wa">${esc(t('opr.noSkillsShort'))}</span>`;
  const stateHtml = (o) => o.isActive ? esc(t('common.active')) : `<span class="text-muted">${esc(t('common.inactive'))}</span>`;
  const sortRows = (rows) => rows.slice().sort((a, b) => (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0)
    || b.skills.length - a.skills.length || String(a.fullName).localeCompare(String(b.fullName), 'tr'));
  const menuOf = (o) => canWrite ? [
    { label: t('action.edit'), onClick: () => openForm(o) },
    { label: t('action.delete'), danger: true, onClick: () => remove(o) },
  ] : [];
  const detailHtml = (o) => `<dl class="op-det">
      <div><dt>${esc(t('field.badgeNo'))}</dt><dd class="mono">${esc(o.badgeNo || t('common.dash'))}</dd></div>
      <div class="w"><dt>${esc(t('opr.skills'))}</dt><dd>${o.skills.length
        ? `<span class="op-chips">${skillNames(o).map(n => `<span class="tag tag-accent">${esc(n)}</span>`).join('')}</span>`
        : `<span class="r-wa">${esc(t('opr.noSkills'))}</span>`}</dd></div></dl>`;

  // ---------------------------------------------------------------- çizim
  function render() {
    container.innerHTML = '';
    const acts = [];
    if (canWrite) {
      const add = el('button', 'btn btn-primary', esc(t('opr.newBtn')));
      add.type = 'button';
      add.id = 'opr-add';
      add.addEventListener('click', () => openForm(null));
      acts.push(add);
    }
    container.appendChild(pageHead({ title: t('menu.operators'), desc: t('opr.desc'), actions: acts }));
    const aktif = operators.filter(o => o.isActive);
    const counts = { aktif: aktif.length, yetkisiz: aktif.filter(o => !o.skills.length).length,
      pasif: operators.length - aktif.length, tum: operators.length };
    container.appendChild(counterFilter({
      items: [
        { id: 'aktif', n: counts.aktif, label: t('opr.cActive'), desc: t('opr.cActiveD') },
        { id: 'yetkisiz', n: counts.yetkisiz, label: t('opr.cNoSkill'), desc: t('opr.cNoSkillD'), tone: counts.yetkisiz ? 'wa' : '' },
        { id: 'pasif', n: counts.pasif, label: t('opr.cPassive'), desc: t('opr.cPassiveD') },
        { id: 'tum', n: counts.tum, label: t('opr.cAll') },
      ],
      active: tab === 'liste' ? S.filter : '',
      onChange: (id) => { S.filter = id; S.openRow = null; if (tab !== 'liste') { tab = 'liste'; writeTab(tab); } render(); },
    }));

    const tools = el('div', 'toolbar ss-tools op-tools');
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('opr.viewAria'));
    seg.innerHTML = [['liste', 'opr.vList'], ['perf', 'opr.tabPerf']].map(([v, k]) =>
      `<label class="seg-opt"><input type="radio" name="opr-view" value="${v}"${tab === v ? ' checked' : ''}>${esc(t(k))}</label>`).join('');
    seg.addEventListener('change', (e) => { tab = e.target.value === 'perf' ? 'perf' : 'liste'; writeTab(tab); render(); });
    tools.appendChild(seg);
    tools.appendChild(el('span', 'ur-sp'));
    if (tab === 'liste') {
      const ph = t('opr.searchPh');
      tools.appendChild(el('div', 'search', `<input class="input" type="search" id="opr-search" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(S.search)}">`));
    } else {
      const rs = el('div', 'seg');
      rs.setAttribute('role', 'radiogroup');
      rs.setAttribute('aria-label', t('opr.rangeAria'));
      rs.innerHTML = [['haftalik', 'opr.perfRangeWeek'], ['aylik', 'opr.perfRangeMonth'], ['tumu', 'opr.perfRangeAll']].map(([v, k]) =>
        `<label class="seg-opt"><input type="radio" name="opr-range" value="${v}"${range === v ? ' checked' : ''}>${esc(t(k))}</label>`).join('');
      rs.addEventListener('change', (e) => { range = e.target.value; writeRange(range); render(); });
      tools.appendChild(rs);
    }
    container.appendChild(tools);
    const body = el('div', 'op-body');
    container.appendChild(body);

    if (tab === 'perf') { paintPerf(body); return; }
    const paint = () => { body.innerHTML = ''; body.appendChild(listView()); };
    tools.querySelector('#opr-search').addEventListener('input', (e) => { S.search = e.target.value; S.openRow = null; paint(); });
    body.addEventListener('click', onBodyClick);
    paint();
    container.appendChild(howBox([esc(t('opr.howBadge'))], { title: t('opr.howTitle') }));
  }

  function filtered() {
    const f = S.filter;
    const base = operators.filter(o => f === 'tum' ? true : f === 'pasif' ? !o.isActive : f === 'yetkisiz' ? (o.isActive && !o.skills.length) : o.isActive);
    const q = norm(S.search).trim();
    const list = q ? base.filter(o => [o.fullName, o.badgeNo, ...skillNames(o)].some(v => norm(v).includes(q))) : base;
    return { base, list: sortRows(list) };
  }

  function listView() {
    const wrap = el('div');
    if (!operators.length) {
      wrap.appendChild(emptyState({ title: t('opr.emptyT'), message: t('opr.empty'),
        actionLabel: canWrite ? t('opr.newBtn') : '', onAction: canWrite ? () => openForm(null) : null }));
      return wrap;
    }
    const { base, list } = filtered();
    const q = S.search.trim();
    wrap.appendChild(el('p', 'ss-sum op-sum', esc(q ? t('opr.sumF', { n: list.length, total: base.length }) : t('opr.sumN', { n: list.length }))));
    if (!list.length) { wrap.appendChild(el('p', 'text-muted op-none', esc(t(q ? 'opr.emptyQ' : 'opr.emptyF')))); return wrap; }
    const box = el('div', 'has-cards');
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table op-t"><thead><tr>
      <th scope="col">${esc(t('field.nameSurname'))}</th><th scope="col">${esc(t('opr.skills'))}</th><th scope="col">${esc(t('field.status'))}</th>
      ${canWrite ? `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>` : ''}</tr></thead>
      <tbody>${list.map(o => {
        const open = S.openRow === o.id;
        return `<tr class="row-click op-x${o.isActive ? '' : ' op-off'}" data-id="${o.id}">
          <td><div class="op-m"><button type="button" class="row-tg${open ? ' on' : ''}" aria-expanded="${open}" aria-label="${esc(t('opr.toggle'))}">${icon('next', 14)}</button><b class="op-n">${esc(o.fullName)}</b></div></td>
          <td>${skillsHtml(o)}</td><td>${stateHtml(o)}</td>${canWrite ? '<td class="actions"></td>' : ''}</tr>`
          + (open ? `<tr class="op-dtr"><td colspan="${canWrite ? 4 : 3}">${detailHtml(o)}</td></tr>` : '');
      }).join('')}</tbody></table>`;
    if (canWrite) tw.querySelectorAll('tr[data-id]').forEach(tr => {
      const o = list.find(x => x.id === Number(tr.dataset.id));
      tr.querySelector('.actions').appendChild(rowMenu(menuOf(o), { label: t('opr.menuAria', { name: o.fullName }) }));
    });
    box.appendChild(tw);
    const cards = mobileCards(list, {
      rowId: (o) => o.id,
      rowClass: (o) => o.isActive ? '' : 'op-off',
      title: (o) => `<b class="op-n">${esc(o.fullName)}</b>`,
      aside: (o) => `<span class="op-ma">${skillsHtml(o)}<span>${stateHtml(o)}</span></span>`,
      menu: canWrite ? menuOf : null,
      onOpen: (o) => toggle(o.id),
    });
    if (S.openRow != null) {
      const o = list.find(x => x.id === S.openRow);
      const card = [...cards.children].find(c => c.dataset.id === String(S.openRow));
      if (o && card) { card.classList.add('on'); card.insertAdjacentHTML('beforeend', detailHtml(o)); }
    }
    box.appendChild(cards);
    wrap.appendChild(box);
    return wrap;
  }

  function toggle(id, focus = false) {
    S.openRow = S.openRow === id ? null : id;
    const body = container.querySelector('.op-body');
    if (!body) return;
    body.innerHTML = '';
    body.appendChild(listView());
    if (focus) body.querySelector(`tr[data-id="${id}"] .row-tg`)?.focus();
  }

  function onBodyClick(e) {
    const tg = e.target.closest('.row-tg');
    if (tg) { toggle(Number(tg.closest('tr').dataset.id), true); return; }
    const tr = e.target.closest('tr.op-x');
    if (tr && !e.target.closest('a, button, input, .actions')) {
      if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
      toggle(Number(tr.dataset.id));
    }
  }

  // ---------------------------------------------------------------- performans
  async function loadPerf() {
    perfLoading = true;
    try {
      const [production, wh] = await Promise.all([
        productionApi.listAll().then(r => r.data),
        request('/working-hours').then(r => r.data),
      ]);
      perf = { production, wh }; perfErr = null;
    } catch (err) { perf = null; perfErr = err; }
    perfLoading = false;
    if (tab === 'perf') render();
  }

  // Seçili döneme (bu hafta / bu ay / tüm zamanlar) düşen üretim tarihleri.
  function inRange(iso) {
    if (range === 'tumu') return true;
    if (!iso) return false;
    const today = startOfDay(new Date());
    const d = parseISO(iso);
    if (range === 'haftalik') { const s = mondayOf(today); return d >= s && d < addDays(s, 7); }
    return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
  }

  function paintPerf(host) {
    if (!perf) {
      if (perfErr) {
        host.appendChild(errorState({ title: t('opr.perfLoadErr'), message: perfErr.message, err: perfErr, onRetry: () => { perfErr = null; render(); } }));
        return;
      }
      host.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;
      if (!perfLoading) loadPerf();
      return;
    }
    const operatorName = new Map(operators.map(o => [o.id, o.fullName]));
    // Sadece operator_id DOLU kayıtlar; operatöre göre grupla (referans v78).
    const groups = new Map();
    for (const p of perf.production) {
      if (p.operatorId == null || !inRange(p.date)) continue;
      const g = groups.get(p.operatorId) || { operatorId: p.operatorId, records: 0, produced: 0, scrap: 0, target: 0, downtime: 0 };
      g.records++;
      g.produced += Number(p.actualQuantity) || 0;
      g.scrap += Number(p.scrapQuantity) || 0;
      g.target += Number(p.targetQuantity) || 0;
      g.downtime += downtimeMinutes(p.downtimeStart, p.downtimeEnd, perf.wh);
      groups.set(p.operatorId, g);
    }
    const rows = [...groups.values()].map(g => {
      const scrapRate = (g.produced + g.scrap) > 0 ? Math.round(g.scrap / (g.produced + g.scrap) * 1000) / 10 : 0;
      const targetPct = g.target > 0 ? Math.round(g.produced / g.target * 100) : null;   // hesapKatalog: operatorTargetPct
      // Silinmiş operatör: satırı atlama, adını "(silinmiş operatör)" göster.
      const name = operatorName.get(g.operatorId) || t('opr.deletedOperator');
      return { ...g, name, scrapRate, targetPct };
    }).sort((a, b) => b.produced - a.produced);

    if (!rows.length) {
      host.appendChild(emptyState({ title: t('opr.perfEmptyT'), message: t('opr.perfEmpty') }));
      return;
    }
    const period = t({ haftalik: 'opr.perfRangeWeek', aylik: 'opr.perfRangeMonth', tumu: 'opr.perfRangeAll' }[range]);
    const dash = `<span class="text-muted">${esc(t('common.dash'))}</span>`;
    const target = (r) => r.targetPct !== null
      ? `<span${hk('operatorTargetPct', { produced: r.produced, target: r.target, pct: r.targetPct, records: r.records, name: r.name, period })}>${pctBadge(r.targetPct)}</span>`
      : dash;
    const down = (r) => r.downtime > 0 ? `<span class="mono">${esc(fmtDuration(r.downtime))}</span>` : dash;
    const num = (v) => `<span class="mono">${esc(fmtTr(v))}</span>`;
    const sec = el('section', 'dt-pn op-pf');
    sec.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('opr.perfTitle'))}</h3><span class="text-muted">${esc(t('opr.perfSub'))}</span></div>`;
    const box = el('div', 'has-cards');
    const tw = el('div', 'table-wrap');
    tw.innerHTML = `<table class="table op-pt"><thead><tr>
      <th scope="col">${esc(t('opr.colOperator'))}</th><th scope="col" class="num">${esc(t('opr.colRecords'))}</th>
      <th scope="col" class="num">${esc(t('opr.colProduced'))}</th><th scope="col" class="num">${esc(t('opr.colScrap'))}</th>
      <th scope="col" class="num">${esc(t('opr.colScrapRate'))}</th><th scope="col" class="num">${esc(t('opr.colTargetPct'))}</th>
      <th scope="col" class="num">${esc(t('opr.colDowntime'))}</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td class="prc-b">${esc(r.name)}</td><td class="num">${num(r.records)}</td>
        <td class="num">${num(r.produced)}</td><td class="num">${num(r.scrap)}</td><td class="num">${scrapBadge(r.scrapRate)}</td>
        <td class="num">${target(r)}</td><td class="num">${down(r)}</td></tr>`).join('')}</tbody></table>`;
    box.appendChild(tw);
    box.appendChild(mobileCards(rows, {
      rowId: (r) => r.operatorId, title: (r) => esc(r.name),
      aside: (r) => target(r),
      fields: [
        { label: () => t('opr.colProduced'), html: (r) => num(r.produced) },
        { label: () => t('opr.colRecords'), html: (r) => num(r.records) },
        { label: () => t('opr.colScrapRate'), html: (r) => scrapBadge(r.scrapRate) },
        { label: () => t('opr.colDowntime'), html: down },
      ],
    }));
    sec.appendChild(box);
    host.appendChild(sec);
  }

  // Fire oranı: ≤%2 yeşil · ≤%5 sarı · üstü kırmızı (eşikler değişmedi).
  function scrapBadge(rate) {
    const cls = rate <= 2 ? 'success' : rate <= 5 ? 'warn' : 'danger';
    return `<span class="status-badge ${cls}">%${esc(fmtTr(rate))}</span>`;
  }
  // Hedef gerçekleşme: report.js:thresholdClass (eşik 90).
  function pctBadge(n) {
    const c = thresholdClass(n, TARGET_THRESHOLD);
    const cls = c === 'warning' ? 'warn' : c === 'success' ? 'success' : 'danger';
    return `<span class="status-badge ${cls}">%${esc(fmtTr(n))}</span>`;
  }

  // ---------------------------------------------------------------- yazma
  async function reload() {
    try { operators = (await operatorsApi.listAll()).data; } catch (err) { toast(err.message, 'danger'); }
    render();
  }

  function openForm(row) {
    const editing = !!row;
    const skillsFk = new FkSelect({
      source: opsSource, multiple: true, value: row?.skills ?? [],
      rows: operations.map(o => ({ id: o.id, name: o.name }))   // etiketler hemen cozulsun
    });
    openDrawer({
      title: () => t(editing ? 'opr.editTitle' : 'opr.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : { isActive: 1 },
      fields: [
        { name: 'fullName', label: () => t('field.nameSurname'), type: 'text', required: true },
        { name: 'badgeNo', label: () => t('field.badgeNo'), type: 'text', required: true },
        { name: 'isActive', label: () => t('field.status'), type: 'bool' },
        { name: 'skills', label: () => t('opr.skills'), type: 'fk', fk: skillsFk, help: () => t('opr.skillsHelp') },
      ],
      onSubmit: async (v) => {
        const payload = { fullName: v.fullName, badgeNo: v.badgeNo, isActive: v.isActive, skills: v.skills };
        const { data } = editing
          ? await operatorsApi.update(row.id, { ...payload, updatedAt: v.updatedAt })
          : await operatorsApi.create(payload);
        return data;
      },
      onSaved: async () => { toast(t(editing ? 'opr.updated' : 'opr.added'), 'success'); await reload(); },
    });
  }

  async function remove(row) {
    const ok = await confirmDialog({
      title: t('opr.deleteTitle'),
      body: t('opr.deleteBody', { name: row.fullName }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try {
      await operatorsApi.remove(row.id);
      toast(t('opr.deleted'), 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
    if (S.openRow === row.id) S.openRow = null;
    await reload();
  }

  render();
  bindLang(container, render);
}
