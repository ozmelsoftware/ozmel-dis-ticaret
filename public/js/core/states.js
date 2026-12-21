// states.js — yukleniyor iskeleti, bos liste, hata karti, cakisma uyarisi, onay diyalogu.
// Hepsi DOM elemani doner (olay baglamak icin); caller yerlestirir.
//
// Varsayilan metinler t() ile — cagri aninda (guncel dile gore) cozulur. Bunlar tekil
// DOM'lardir; dil degisince ureten bilesen (or. table.js) yeniden cizerek gunceller.

import { t } from './i18n.js';

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}

/** Yukleniyor iskeleti — tablo yuksekligini korur, layout ziplamaz. */
export function skeleton(rows = 8) {
  const n = el('div', 'skeleton');
  for (let i = 0; i < rows; i++) n.appendChild(el('div', 'sk-row'));
  return n;
}

// Yeni tasarım (docs/yeni-tasarim-brief.md, Ortak parçalar 9): ortada yuvarlak simge, başlık,
// neden boş olduğunu söyleyen cümle ve tek tıkla genişletme düğmeleri.
const ICON_EMPTY = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
const ICON_ERROR = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>';

function actionRow(actions) {
  const row = el('div', 'state-acts');
  for (const a of actions) {
    if (!a || !a.label || !a.onClick) continue;
    const b = el('button', 'btn ' + (a.primary ? 'btn-primary' : 'btn-secondary'), esc(a.label));
    b.type = 'button';
    b.addEventListener('click', a.onClick);
    row.appendChild(b);
  }
  return row;
}

/**
 * Bos liste — neden bos oldugunu soyler, cikis yolu sunar.
 * Eski kullanim (actionLabel + onAction) aynen calisir. Yeni: actions = [{label, onClick, primary}]
 * (or. "Tüm isteklerde göster", "Aramayı temizle"); messageHtml = kalın vurgulu cümle (çağıran kaçırır).
 */
export function emptyState({ title = t('common.noRecords'), message = '', messageHtml = '', actionLabel = '', onAction = null, actions = [] } = {}) {
  const n = el('div', 'state');
  n.appendChild(el('span', 'state-ico', ICON_EMPTY));
  n.appendChild(el('div', 'state-title', esc(title)));
  if (messageHtml) n.appendChild(el('div', 'state-msg', messageHtml));
  else if (message) n.appendChild(el('div', 'state-msg', esc(message)));
  const all = [...actions];
  if (actionLabel && onAction) all.unshift({ label: actionLabel, onClick: onAction, primary: true });
  if (all.length) n.appendChild(actionRow(all));
  return n;
}

/**
 * Hata karti — "Tekrar dene". err verilirse altta yöneticiye iletilecek kod yazar:
 * "ERR-504 · 17.12.2026 14:32" (durum kodu + an; ağ hatasında ERR-0).
 */
export function errorState({ message = t('err.GENERIC'), onRetry = null, err = null, title = '' } = {}) {
  const n = el('div', 'state error');
  n.setAttribute('role', 'alert');
  n.appendChild(el('span', 'state-ico', ICON_ERROR));
  n.appendChild(el('div', 'state-title', esc(title || t('state.error'))));
  n.appendChild(el('div', 'state-msg', esc(message)));
  if (onRetry) n.appendChild(actionRow([{ label: t('action.retry'), onClick: onRetry, primary: true }]));
  if (err) n.appendChild(el('div', 'state-code', esc(t('state.codeHint')) + ' <span class="mono">' + esc(errorCode(err)) + '</span>'));
  return n;
}

/** Yöneticiye iletilecek kısa hata kodu: ERR-<durum>[-<kod>] · gg.aa.yyyy ss:dd */
export function errorCode(err) {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  const when = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  const status = (err && err.status) || 0;
  const code = err && err.code ? '-' + err.code : '';
  return `ERR-${status}${code} · ${when}`;
}

/**
 * Cakisma uyarisi (409) — fark goster (opsiyonel) + yeniden yukle.
 * onDiff verilmezse yalnizca yeniden yukle gosterilir.
 */
export function conflictState({ message = '', onReload = null, onDiff = null } = {}) {
  const n = el('div', 'state conflict');
  n.appendChild(el('div', 'state-title', esc(t('state.conflict'))));
  n.appendChild(el('div', 'state-msg', esc(message || t('state.conflictMsg'))));
  const row = el('div', 'dialog-actions');
  if (onDiff) {
    const d = el('button', 'btn btn-secondary', esc(t('action.showDiff')));
    d.addEventListener('click', onDiff);
    row.appendChild(d);
  }
  if (onReload) {
    const r = el('button', 'btn btn-primary', esc(t('action.reload')));
    r.addEventListener('click', onReload);
    row.appendChild(r);
  }
  n.appendChild(row);
  return n;
}

/**
 * Onay diyalogu (silme, kaydedilmemis degisiklik...). Promise<boolean> doner.
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title = t('confirm.title'), body = '', confirmLabel = t('action.confirm'), cancelLabel = t('action.cancel'), danger = false } = {}) {
  return new Promise((resolve) => {
    const backdrop = el('div', 'dialog-backdrop');
    const dlg = el('div', 'dialog');
    dlg.appendChild(el('div', 'dialog-title', esc(title)));
    if (body) dlg.appendChild(el('div', 'dialog-body', esc(body)));
    const actions = el('div', 'dialog-actions');
    const cancel = el('button', 'btn btn-secondary', esc(cancelLabel));
    const ok = el('button', 'btn ' + (danger ? 'btn-primary' : 'btn-primary'), esc(confirmLabel));
    if (danger) ok.style.cssText = 'background:var(--color-danger);border-color:var(--color-danger)';
    actions.append(cancel, ok);
    dlg.appendChild(actions);
    backdrop.appendChild(dlg);
    document.body.appendChild(backdrop);

    const close = (val) => { backdrop.remove(); document.removeEventListener('keydown', onKey); resolve(val); };
    // Enter odaktaki düğmeye göre: "Vazgeç"teyken iptal, aksi halde onay. preventDefault, düğmenin
    // kendi tıklamasının ikinci kez çalışmasını önler.
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') { e.preventDefault(); close(e.target !== cancel); }
    };
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(false); });
    document.addEventListener('keydown', onKey);
    ok.focus();
  });
}

/**
 * Cok secenekli diyalog. Secilen degeri (ya da Esc/backdrop'ta null) doner.
 * @param {{ title?:string, body?:string, choices: Array<{value:any,label:string,kind?:'primary'|'danger'|'secondary'}> }} opts
 * @returns {Promise<any>}
 */
export function choiceDialog({ title = t('confirm.title'), body = '', choices = [] } = {}) {
  return new Promise((resolve) => {
    const backdrop = el('div', 'dialog-backdrop');
    const dlg = el('div', 'dialog');
    dlg.appendChild(el('div', 'dialog-title', esc(title)));
    if (body) dlg.appendChild(el('div', 'dialog-body', esc(body)));
    const actions = el('div', 'dialog-actions');

    const done = (val) => { backdrop.remove(); document.removeEventListener('keydown', onKey); resolve(val); };
    for (const ch of choices) {
      const cls = ch.kind === 'primary' ? 'btn-primary' : 'btn-secondary';
      const b = el('button', 'btn ' + cls, esc(ch.label));
      if (ch.kind === 'danger') b.style.color = 'var(--color-danger)';
      b.addEventListener('click', () => done(ch.value));
      actions.appendChild(b);
    }
    dlg.appendChild(actions);
    backdrop.appendChild(dlg);
    document.body.appendChild(backdrop);

    // Esc ve backdrop tiklamasi = iptal (null) — hicbir secim yapilmamis sayilir.
    const onKey = (e) => { if (e.key === 'Escape') done(null); };
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(null); });
    document.addEventListener('keydown', onKey);
    (actions.querySelector('.btn-primary') || actions.firstElementChild)?.focus();
  });
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
