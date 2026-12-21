// Stok Durumu — yeni tasarım (docs/yeni-tasarim-brief.md ekran 21).
//
// Başlık, süreç şeridi (3), 3 sayaç = sekme (Hammadde, Satın alınan malzeme, Yarı mamul), özet
// cümlesi, "Kalan = Elde + Yolda − Siparişler için gereken" satırı, tablo Malzeme · Elde · Yolda ·
// Gereken · Kalan · Sonuç · Sayım/⋯ (önce sorunlu olanlar; telefonda kart). Satır açılınca: ikinci
// birim (≈ tüp / kg), açık satın alma istekleri, siparişlere göre gereken, sayım düzeltmeleri.
// Altta "Stok hesabına dahil edilmeyen tarihler" paneli (hammadde sekmelerinde).
//
// HESAP DEĞİŞMEDİ: tüm rakamlar core/stokModel.js'ten (Yönetim Raporu da aynı modeli kullanır;
// referans: viewStokHammaddeSade + viewStokYariMamul + acikSatinalmaBilgisi, 9 Aralık / 24 Kasım).
// Ekran yalnız sınıflandırır: Kalan < 0 → Yetmez; stok tek başına yetmiyor (bugünkü
// stoklaYetmez) → Satın alma gelirse yeter; gereken yok → İhtiyaç yok; diğerleri → Yeter.
// Eksi "Elde" → "sayım gerekli" + doğrudan Sayım düğmesi.
//
// Sayım çekmecesi (referans openStokSayimModal) aynı: fiili miktar girilir, fark tarihli düzeltme
// olarak yazılır. i18n: bindLang render()'ı VERİ ÇEKMEDEN yeniden çağırır.

import { resource, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO } from '../core/report.js';
import { icon } from '../core/icons.js';
import { pageHead, flowStrip, counterFilter, summaryBox, howBox, rowMenu, mobileCards } from '../core/ui.js';
import { loadStokData, createStokModel } from '../core/stokModel.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const exclApi = resource('stock-exclusions');
const adjApi = resource('stock-adjustments');

const S = { tab: 'hammadde', openRow: null };   // oturum boyu modül durumu
const CAT = { hammadde: 'Hammadde', satinalinan: 'Satınalınan Malzeme', yarimamul: 'Yarı Mamül' };
const TAB_LABEL = { hammadde: 'stok.tabRaw', satinalinan: 'stok.cBought', yarimamul: 'stok.cSemi' };
// Sonuç → [etiket, rozet sınıfı, sıra]
const SONUC = {
  yetmez: ['stok.rShort', 'danger', 0],
  satin: ['stok.rWait', 'warn', 1],
  yeter: ['stok.rOk', 'success', 2],
  yok: ['stok.rNone', 'neutral', 3],
};

export async function viewStok(container) {
  let data = null, m = null, loadErr = null;
  let body = null;

  async function load() {
    try { data = await loadStokData(); m = createStokModel(data); loadErr = null; }
    catch (err) { loadErr = err; }
  }

  // ---------------------------------------------------------------- satırlar (yalnız sınıflama)
  const bugun = () => fmtISO(new Date());
  // Beklenen tarih ile bugün arasındaki takvim günü (yerel).
  function gunFark(iso) {
    const [y, mo, d] = String(iso).split('-').map(Number);
    const [by, bm, bd] = bugun().split('-').map(Number);
    return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(y, mo - 1, d)) / 86400000);
  }

  function rawRow(code) {
    const r = m.hammaddeSatiri(code);
    const duz = m.duzeltmeler(code);
    const agirlik = m.agirlikOf(m.leafYield(code));
    const neg = r.mevcut < -0.005;
    const sonuc = r.kalan < 0 ? 'yetmez' : r.stoklaYetmez ? 'satin' : r.gerekli.toplam > 0 ? 'yeter' : 'yok';
    const today = bugun();
    const lateDays = r.satin.detay.reduce((mx, d) =>
      (d.yolda > 0 && d.beklenen && d.beklenen < today) ? Math.max(mx, gunFark(d.beklenen)) : mx, 0);
    const expandable = r.gerekli.detay.length > 0 || r.satin.detay.length > 0 || duz.length > 0 || !!agirlik;
    return { code, semi: false, r, duz, agirlik, neg, sonuc, lateDays, expandable,
      birim: r.kgBazli ? t('stok.kg') : t('stok.piece') };
  }

  function semiRow(code) {
    const r = m.yariMamulSatiri(code);
    const sonuc = r.kalan < 0 ? 'yetmez' : r.gerekli.toplam > 0 ? 'yeter' : 'yok';
    return { code, semi: true, r, duz: [], agirlik: null, neg: false, sonuc, lateDays: 0,
      expandable: r.gerekli.detay.length > 0, birim: t('stok.piece') };
  }

  const cmp = (a, b) => SONUC[a.sonuc][2] - SONUC[b.sonuc][2] || (b.neg ? 1 : 0) - (a.neg ? 1 : 0)
    || a.r.kalan - b.r.kalan || a.code.localeCompare(b.code, 'tr', { numeric: true });

  // ---------------------------------------------------------------- biçim
  const dash = () => `<span class="text-muted">${esc(t('common.dash'))}</span>`;
  const qty = (n, x) => esc(fmtTr(n) + ' ' + x.birim);
  const sub = (html, cls = '') => html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : '';
  const badge = (x) => `<span class="status-badge ${SONUC[x.sonuc][1]}">${esc(t(SONUC[x.sonuc][0]))}</span>`;
  const isaret = (n) => (n > 0 ? '+' : '') + fmtTr(n);

  function matHtml(x, withToggle) {
    const open = S.openRow === x.code;
    const tg = withToggle && x.expandable
      ? `<button type="button" class="stok-tg${open ? ' on' : ''}" aria-expanded="${open}" aria-label="${esc(t('stok.toggle'))}">${icon('next', 14)}</button>`
      : (withToggle ? '<span class="stok-tg-sp"></span>' : '');
    return `<div class="stok-m">${tg}<span><span class="mono prc-b">${esc(x.code)}</span>${sub(esc(m.descOf(x.code)))}</span></div>`;
  }
  function eldeHtml(x) {
    if (x.semi) return `<span class="mono">${qty(x.r.uretilen, x)}</span>`;
    const duzN = Math.round(x.duz.reduce((s, d) => s + (Number(d.quantity) || 0), 0) * 100) / 100;
    return `<span class="mono${x.neg ? ' r-da' : ''}">${qty(x.r.mevcut, x)}</span>`
      + (x.neg ? sub(esc(t('stok.countNeeded')), 'r-da') : '')
      + (x.duz.length ? sub(esc(t('stok.adjustHint', { n: isaret(duzN), unit: x.birim }))) : '');
  }
  const yoldaHtml = (x) => x.r.satin.toplam > 0
    ? `<span class="mono">${qty(x.r.satin.toplam, x)}</span>` + sub(esc(t('stok.requests', { n: x.r.satin.detay.length }))) : dash();
  const gerekenHtml = (x) => x.r.gerekli.toplam > 0 ? `<span class="mono">${qty(x.r.gerekli.toplam, x)}</span>` : dash();
  const kalanHtml = (x) => `<b class="mono${x.r.kalan < 0 ? ' r-da' : ''}">${qty(x.r.kalan, x)}</b>`;
  const sonucHtml = (x) => badge(x)
    + ((x.lateDays > 0 && (x.sonuc === 'satin' || x.sonuc === 'yetmez')) ? sub(esc(t('stok.reqLate', { d: x.lateDays })), 'r-da') : '');

  function menuItems(x) {
    return (canWrite && !x.semi && !x.neg) ? [{ label: t('stok.count'), onClick: () => openSayim(x.code) }] : [];
  }
  const countBtn = (x) => (canWrite && !x.semi && x.neg)
    ? `<button type="button" class="btn btn-sm" data-count="${esc(x.code)}">${esc(t('stok.count'))}</button>` : '';

  // Satır açılınca: ikinci birim, açık satın alma, siparişlere göre gereken, sayım düzeltmeleri.
  function detailHtml(x) {
    const r = x.r, parts = [];
    if (x.agirlik) {
      const conv = (v) => r.kgBazli
        ? t('stok.approxTubes', { n: fmtTr(Math.round(v / x.agirlik * 10) / 10) })
        : t('stok.approxKg', { n: fmtTr(Math.round(v * x.agirlik)) });
      const items = [[t('stok.cHave'), r.mevcut], [t('stok.cTransit'), r.satin.toplam], [t('stok.cNeed'), r.gerekli.toplam]]
        .filter(([, v], i) => i === 0 || v > 0).map(([l, v]) => `${esc(l)} <span class="mono">${esc(conv(v))}</span>`);
      parts.push(`<div class="stok-dt-s"><div class="stok-dt-title">${esc(t('stok.dtUnit'))}</div><p class="stok-dt-p">${items.join(' · ')}</p></div>`);
    }
    if (!x.semi && r.satin.detay.length) {
      parts.push(`<div class="stok-dt-s"><div class="stok-dt-title">${esc(t('stok.dtPurchase'))}</div>`
        + r.satin.detay.map(d => `<div class="stok-po">
            <span class="mono stok-po-qty">${qty(d.miktar, x)}</span>
            <span class="stok-po-sup">${esc(d.tedarikci || t('common.dash'))}</span>
            <span class="mono stok-po-date${d.yolda > 0 && d.beklenen && d.beklenen < bugun() ? ' r-da' : ''}">${esc(d.beklenen ? t('stok.expected', { date: fmtDateTR(d.beklenen) }) : t('stok.noDate'))}</span>
            <span class="mono stok-po-ord">${d.orderId != null ? `<a class="prc-rl" href="#orders?id=${d.orderId}">${esc(d.siparis)}</a>` : esc(t('stok.general'))}</span>
            ${d.kalite > 0 ? `<span class="stok-po-note">${esc(t('stok.qcPending', { n: fmtTr(d.kalite), unit: x.birim }))}</span>` : ''}
          </div>`).join('') + '</div>');
    }
    if (r.gerekli.detay.length) {
      parts.push(`<div class="stok-dt-s"><div class="stok-dt-title">${esc(t('stok.dtNeeded'))}</div>`
        + r.gerekli.detay.map(dt => `<div class="stok-need">
            <a class="prc-rl mono" href="#orders?id=${dt.orderId}">${esc(dt.orderNo || '#' + dt.orderId)}</a>
            <span class="mono">${qty(dt.kalan, x)}</span></div>`).join('') + '</div>');
    }
    if (x.duz.length) {
      parts.push(`<div class="stok-dt-s"><div class="stok-dt-title">${esc(t('stok.dtAdjust'))}</div>`
        + x.duz.map(d => `<div class="stok-adj">
            <span class="mono">${esc(fmtDateTR(d.date))}</span>
            <span class="mono stok-adj-qty">${esc(isaret(Number(d.quantity) || 0))} ${esc(d.unit === 'kg' ? t('stok.kg') : t('stok.piece'))}</span>
            <span class="stok-adj-note">${esc(d.note || '')}</span>
            ${canWrite ? `<button type="button" class="btn btn-ghost btn-sm" data-adj-del="${d.id}">${esc(t('action.delete'))}</button>` : ''}
          </div>`).join('') + '</div>');
    }
    return `<div class="stok-dt">${parts.join('')}</div>`;
  }

  // ---------------------------------------------------------------- çizim
  function flowHint() {
    const mark = '\u0000';
    return esc(t('stok.flowHint', { link: mark }))
      .replace(mark, `<a href="#product-trees">${esc(t('menu.product-trees'))}</a>`);
  }

  function render() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.stok'), desc: t('stok.desc') }));
    container.appendChild(flowStrip('purchasing', { current: 3, hint: flowHint() }));
    if (loadErr) {
      container.appendChild(errorState({ title: t('stok.loadErr'), message: loadErr.message, err: loadErr,
        onRetry: async () => { await load(); render(); } }));
      return;
    }
    if (!data.trees.length) {
      container.appendChild(emptyState({ title: t('stok.emptyNoTree'), message: t('stok.emptyNoTreeHint'),
        actionLabel: t('menu.product-trees'), onAction: () => { location.hash = '#product-trees'; } }));
      return;
    }
    const kat = m.kategoriler();
    container.appendChild(counterFilter({
      items: [
        { id: 'hammadde', n: kat[CAT.hammadde].length, label: t('stok.tabRaw'), desc: t('stok.cRawD') },
        { id: 'satinalinan', n: kat[CAT.satinalinan].length, label: t('stok.cBought'), desc: t('stok.cBoughtD') },
        { id: 'yarimamul', n: kat[CAT.yarimamul].length, label: t('stok.cSemi'), desc: t('stok.cSemiD') },
      ],
      active: S.tab,
      onChange: (id) => { S.tab = id; S.openRow = null; paintBody(); },
    }));
    body = document.createElement('div');
    body.className = 'stok-body';
    body.addEventListener('click', onBodyClick);
    container.appendChild(body);
    paintBody();
  }

  function summaryHtml(rows, semi) {
    const c = { yetmez: 0, satin: 0, yeter: 0, yok: 0 };
    rows.forEach(x => { c[x.sonuc]++; });
    const B = (tone, s) => `<b class="r-${tone}">${esc(s)}</b>`;
    const out = [`${esc(t('stok.sFrom', { n: rows.length }))} ${B('ok', t(semi ? 'stok.sSemiOk' : 'stok.sOk', { n: c.yeter }))}.`];
    if (!semi && c.satin) {
      const late = rows.filter(x => x.sonuc === 'satin' && x.lateDays > 0);
      const maxLate = late.reduce((mx, x) => Math.max(mx, x.lateDays), 0);
      out.push(B('wa', t('stok.sWait', { n: c.satin })) + (late.length ? ' — ' + esc(t('stok.sLate', { n: late.length, d: maxLate })) : '') + '.');
    }
    if (c.yetmez) out.push(semi ? B('da', t('stok.sSemiShort', { n: c.yetmez })) + '.'
      : `${B('da', t('stok.sShort', { n: c.yetmez }))}: ${esc(t('stok.sShortB'))}.`);
    if (c.yok) out.push(esc(t('stok.sNone', { n: c.yok })) + '.');
    const negN = rows.filter(x => x.neg).length;
    if (negN) out.push(`${B('da', t('stok.sNeg', { n: negN }))}: ${esc(t('stok.sNegB'))}.`);
    return out.join(' ');
  }

  function howItems(semi) {
    const lg = (k, h) => `<span><span class="status-badge ${SONUC[k][1]}">${esc(t(SONUC[k][0]))}</span> ${esc(t(h))}</span>`;
    if (semi) {
      return [
        `<div class="stok-how-lg">${[lg('yeter', 'stok.howOk'), lg('yetmez', 'stok.howSemiShort'), lg('yok', 'stok.howNone')].join('')}</div>`,
        esc(t('stok.semiHint')),
      ];
    }
    return [
      `<div class="stok-how-lg">${[lg('yeter', 'stok.howOk'), lg('satin', 'stok.howWait'), lg('yetmez', 'stok.howShort'), lg('yok', 'stok.howNone')].join('')}</div>`,
      `<b>${esc(t('stok.howNegT'))}</b> ${esc(t('stok.howNeg'))}`,
      esc(t('stok.howRow')),
    ];
  }

  function paintBody() {
    body.innerHTML = '';
    const semi = S.tab === 'yarimamul';
    const codes = m.kategoriler()[CAT[S.tab]];
    if (!codes.length) {
      body.appendChild(emptyState({ title: t(semi ? 'stok.emptySemi' : 'stok.emptyCat') }));
      if (!semi) body.appendChild(exclPanel());
      return;
    }
    const rows = codes.map(c => semi ? semiRow(c) : rawRow(c)).sort(cmp);
    body.appendChild(summaryBox(summaryHtml(rows, semi), { label: t('stok.sumLbl', { cat: t(TAB_LABEL[S.tab]) }) }));
    const lg = document.createElement('div');
    lg.className = 'stok-lg';
    lg.innerHTML = `<span class="mono">${esc(t(semi ? 'stok.lgFormulaSemi' : 'stok.lgFormula'))}</span> <span class="text-muted">· ${esc(t('stok.lgSort'))}</span>`;
    body.appendChild(lg);
    body.appendChild(listBox(rows, semi));
    if (!semi) body.appendChild(exclPanel());
    body.appendChild(howBox(howItems(semi)));
  }

  function listBox(rows, semi) {
    const box = document.createElement('div');
    box.className = 'has-cards';
    const cols = semi ? 5 : 7;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    wrap.innerHTML = `<table class="table stok-t${semi ? ' semi' : ''}">
      <thead><tr>
        <th scope="col">${esc(t('field.material'))}</th>
        <th scope="col" class="num">${esc(t(semi ? 'stok.cProduced' : 'stok.cHave'))}</th>
        ${semi ? '' : `<th scope="col" class="num">${esc(t('stok.cTransit'))}</th>`}
        <th scope="col" class="num">${esc(t('stok.cNeed'))}</th>
        <th scope="col" class="num">${esc(t('stok.colRemain'))}</th>
        <th scope="col">${esc(t('stok.cResult'))}</th>
        ${semi ? '' : `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>`}
      </tr></thead>
      <tbody>${rows.map(x => `<tr data-code="${esc(x.code)}"${x.expandable ? ' class="stok-x row-click"' : ''}>
        <td>${matHtml(x, true)}</td>
        <td class="num">${eldeHtml(x)}</td>
        ${semi ? '' : `<td class="num">${yoldaHtml(x)}</td>`}
        <td class="num">${gerekenHtml(x)}</td>
        <td class="num">${kalanHtml(x)}</td>
        <td>${sonucHtml(x)}</td>
        ${semi ? '' : `<td class="actions">${countBtn(x)}</td>`}
      </tr>${S.openRow === x.code && x.expandable ? `<tr class="stok-dtr"><td colspan="${cols}">${detailHtml(x)}</td></tr>` : ''}`).join('')}</tbody></table>`;
    if (!semi) wrap.querySelectorAll('tr[data-code]').forEach(tr => {
      const x = rows.find(r => r.code === tr.dataset.code);
      const items = menuItems(x);
      if (items.length) tr.querySelector('.actions').appendChild(rowMenu(items, { label: t('stok.menuAria', { code: x.code }) }));
    });
    box.appendChild(wrap);
    const fields = [
      { label: () => t(semi ? 'stok.cProduced' : 'stok.cHave'), html: (x) => eldeHtml(x) },
      ...(semi ? [] : [{ label: () => t('stok.cTransit'), html: (x) => yoldaHtml(x) }]),
      { label: () => t('stok.cNeed'), html: (x) => gerekenHtml(x) },
      { label: () => t('stok.colRemain'), html: (x) => kalanHtml(x) },
      { label: () => t('stok.cResult'), html: (x) => sonucHtml(x), wide: true },
    ];
    const cards = mobileCards(rows, {
      rowId: (x) => x.code,
      title: (x) => matHtml(x, false),
      aside: (x) => countBtn(x),
      fields,
      menu: (x) => menuItems(x),
      onOpen: (x) => { if (x.expandable) toggle(x.code); },
    });
    if (S.openRow) {
      const x = rows.find(r => r.code === S.openRow);
      const card = [...cards.children].find(c => c.dataset.id === S.openRow);
      if (x && card && x.expandable) { card.classList.add('on'); card.insertAdjacentHTML('beforeend', detailHtml(x)); }
    }
    box.appendChild(cards);
    return box;
  }

  // Stok hesabına dahil edilmeyen tarihler — referans stokHaricPaneli. Kayıt/adet o günün
  // üretiminden canlı sayılır.
  function exclPanel() {
    const liste = [...data.exclusions].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const ozet = (d) => { const ps = data.production.filter(p => p.date === d); return { n: ps.length, adet: ps.reduce((s, p) => s + (Number(p.actualQuantity) || 0), 0) }; };
    const sec = document.createElement('section');
    sec.className = 'dt-pn stok-ex';
    const tablo = !liste.length ? `<p class="text-muted stok-ex-empty">${esc(t('stok.exclEmpty'))}</p>` : `
      <div class="table-wrap"><table class="table stok-ex-t">
        <thead><tr><th scope="col">${esc(t('field.date'))}</th><th scope="col" class="num">${esc(t('stok.exclRecords'))}</th>
          <th scope="col" class="num">${esc(t('stok.exclQty'))}</th><th scope="col">${esc(t('stok.colDesc'))}</th>${canWrite ? '<th scope="col" class="actions"></th>' : ''}</tr></thead>
        <tbody>${liste.map(h => { const z = ozet(h.date); return `<tr>
          <td class="mono">${esc(fmtDateTR(h.date))}</td>
          <td class="num mono">${esc(fmtTr(z.n))}</td>
          <td class="num mono">${esc(fmtTr(Math.round(z.adet)))}</td>
          <td class="stok-ex-note">${esc(h.note || '')}</td>
          ${canWrite ? `<td class="actions"><button type="button" class="btn btn-ghost btn-sm" data-excl-del="${h.id}">${esc(t('stok.exclInclude'))}</button></td>` : ''}
        </tr>`; }).join('')}</tbody></table></div>`;
    const form = canWrite ? `<div class="stok-excl-form">
        <input type="date" class="input" id="stok-excl-date" aria-label="${esc(t('field.date'))}">
        <input type="text" class="input" id="stok-excl-note" placeholder="${esc(t('stok.exclNotePh'))}" aria-label="${esc(t('stok.exclNotePh'))}">
        <button type="button" class="btn btn-ghost btn-sm" id="stok-excl-add">${esc(t('stok.exclAdd'))}</button>
      </div>` : '';
    sec.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('stok.exclTitle'))}</h3></div>
      <div class="dt-pn-b"><p class="stok-ex-hint">${esc(t('stok.exclHint'))}</p>${tablo}${form}</div>`;
    return sec;
  }

  function toggle(code, focus = false) {
    S.openRow = S.openRow === code ? null : code;
    paintBody();
    if (focus) [...body.querySelectorAll('tr[data-code]')].find(r => r.dataset.code === code)?.querySelector('.stok-tg')?.focus();
  }

  function onBodyClick(e) {
    const c = e.target.closest('[data-count]');
    if (c) { openSayim(c.dataset.count); return; }
    const a = e.target.closest('[data-adj-del]');
    if (a) { removeAdjustment(Number(a.dataset.adjDel)); return; }
    const x = e.target.closest('[data-excl-del]');
    if (x) { removeExclusion(Number(x.dataset.exclDel)); return; }
    if (e.target.closest('#stok-excl-add')) { addExclusion(); return; }
    const tg = e.target.closest('.stok-tg');
    if (tg) { toggle(tg.closest('tr').dataset.code, true); return; }
    const tr = e.target.closest('tr.stok-x');
    if (tr && !e.target.closest('a, button, input, .actions')) {
      if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
      toggle(tr.dataset.code);
    }
  }

  // ---------------------------------------------------------------- yazma (değişmedi)
  // Yazma sonrası: veriyi yeniden çek (hesap tüm listelere bağlı) ve açık sekme/satırı koru.
  async function refresh() { await load(); render(); }

  async function guarded(fn, okMsg) {
    try { await fn(); toast(okMsg, 'success'); }
    catch (e) {
      const msg = e instanceof ValidationError ? Object.values(e.errors || {})[0] || e.message : e.message;
      toast(msg || t('err.GENERIC'), 'danger'); return;
    }
    await refresh();
  }

  async function addExclusion() {
    const date = container.querySelector('#stok-excl-date')?.value;
    const note = (container.querySelector('#stok-excl-note')?.value || '').trim();
    if (!date) { toast(t('stok.exclPickDate'), 'danger'); return; }
    if (data.exclusions.some(h => h.date === date)) { toast(t('stok.exclDup'), 'danger'); return; }
    await guarded(() => exclApi.create({ date, note: note || t('stok.exclManual') }), t('stok.exclAdded'));
  }

  async function removeExclusion(id) {
    const ok = await confirmDialog({ title: t('stok.exclInclude'), body: t('stok.exclIncludeBody'), confirmLabel: t('stok.exclInclude') });
    if (!ok) return;
    await guarded(() => exclApi.remove(id), t('stok.exclRemoved'));
  }

  async function removeAdjustment(id) {
    const ok = await confirmDialog({ title: t('stok.adjDelTitle'), body: t('stok.adjDelBody'), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    await guarded(() => adjApi.remove(id), t('stok.adjDeleted'));
  }

  // Sayım (referans openStokSayimModal): fiili miktar girilir, fark (sayılan − sistem net)
  // tarihli düzeltme olarak yazılır. Geçmiş üretim/tüketim kayıtları değişmez.
  function openSayim(code) {
    const kgBazli = m.unitOf(code) === 'kg';
    const unit = kgBazli ? 'kg' : 'adet';
    const birim = kgBazli ? t('stok.kg') : t('stok.piece');
    const b = m.stokByCode(code);
    const net = kgBazli ? b.netKg : b.netAdet;
    const gelen = kgBazli ? b.gelenKg : b.gelenAdet;
    const tuk = kgBazli ? b.tuketilenKg : b.tuketilenAdet;
    const head = document.createElement('div');
    head.innerHTML = `<div class="ss-ship-info">${esc(m.descOf(code))}</div>
      <p class="text-muted stok-count-info">${esc(t('stok.countInfo', { net: fmtTr(net), in: fmtTr(gelen), out: fmtTr(tuk), unit: birim }))}</p>`;
    const preview = document.createElement('div');
    preview.className = 'stok-count-preview';
    const fark = (v) => Math.round((v - net) * 1000) / 1000;
    const fields = [
      { type: 'component', name: '_info', label: '', component: { el: head, getValue: () => undefined } },
      { name: 'counted', label: () => t('stok.countCounted', { unit: birim }), type: 'number', step: 'any', required: true },
      { name: 'date', label: () => t('field.date'), type: 'date', required: true },
      { name: 'note', label: () => t('stok.countNote'), type: 'text', placeholder: () => t('stok.countNotePh') },
      { type: 'component', name: '_preview', label: '', component: { el: preview, getValue: () => undefined } },
    ];
    const dr = openDrawer({
      title: () => t('stok.countTitle', { code }),
      submitLabel: () => t('action.save'),
      values: { counted: '', date: fmtISO(new Date()), note: '' },
      fields,
      onSubmit: async (v) => {
        const sayilan = parseFloat(v.counted);
        if (Number.isNaN(sayilan)) throw new ValidationError('', { counted: t('stok.countRequired') });
        const f = fark(sayilan);
        if (Math.abs(f) < 0.0005) return { same: true };
        return (await adjApi.create({ productCodeId: m.prodByCode.get(code)?.id, date: v.date, quantity: f, unit,
          systemNet: net, counted: sayilan, note: v.note })).data;
      },
      onSaved: async (saved) => {
        toast(saved && saved.same ? t('stok.countSame') : t('stok.countSaved'), 'success');
        await refresh();
      },
    });
    const inp = dr.el.querySelector('input[type="number"]');   // tek sayı alanı: sayılan
    inp?.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      preview.textContent = Number.isNaN(v) ? '' : t('stok.countPreview', { diff: (fark(v) > 0 ? '+' : '') + fmtTr(fark(v)), net: fmtTr(net), counted: fmtTr(v), unit: birim });
    });
  }

  // Yardımcılar (const) tanımlandıktan sonra ilk çizim (TDZ).
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  await load();
  render();
  bindLang(container, render);
}
