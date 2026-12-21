// Stok — v2 modülü (v81 yeniden tasarım). Referans: viewStok + viewStokHammaddeSade +
// viewStokYariMamul + hammaddeStokBilgisiByKod + acikSiparislerIcinGerekliKalan (BİREBİR).
// Eski sipariş-seçmeli WIP zaman çizgisi KALDIRILDI — ekran kategori sekmeli ve sade.
//
// 3 sekme: Hammadde / Satınalınan Malzeme / Yarı Mamül (kategori ağaçtan türetilir — core/bom.js).
//   Hammadde/Satınalınan: Kod | Açıklama | Mevcut Stok | Açık Satınalma | Açık Siparişler İçin
//     Gerekli | Kalan (satır açılınca açık satınalma talepleri + açık sipariş kırılımı).
//     Mevcut = onaylı gelen − tüketilen (malzemenin birimi). Kalan = stok + satınalma − gerekli
//     (24 Kasım referansı, acikSatinalmaBilgisi).
//   Yarı Mamül: Kod | Üretilen (kendi siparişleri, son aşama) | Diğer Ürünlerin İhtiyacı | Kalan.
//
// 9 Aralık referansı (docs/referans-2026-12-14-brief.md) — hesap referansla BİREBİR:
//   - Ağaçtaki birim miktar = ham parça (boru, lama, kapak) adedi; 1 parça = materialWeight kg
//     (birimDonusum). Eski "tüp → parça adedi" dönüşümü kalktı.
//   - Tüketim SİPARİŞ bazında, siparişin kendi ürününün ağacından (siparisMalzemeKullanimi):
//     düğümde Tüketildiği Operasyon varsa o adımın iş emirleri, yoksa rotanın ilk adımı.
//     Operasyon eşleşmesi çeviri-duyarlı ad karşılaştırması (opKey) — "Kaynak" ⇄ "Welding".
//   - Hariç tarihlerin (stock-exclusions) üretimi hammaddeden düşmez ama kalan ihtiyaçtan düşer.
//   - Gelen = kalite onaylı girişler + sayım düzeltmeleri (stock-adjustments). Bir kalite
//     raporu birden çok girişi kapsar (purchaseReceiptIds).
//   - "Sayım" çekmecesi fiili miktarı alır, farkı tarihli düzeltme olarak yazar.
//
// i18n: bindLang render()'ı VERİ ÇEKMEDEN yeniden çağırır; kod/ad'lar sunucudan geldiği gibi.

import { resource, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO } from '../core/report.js';
import { loadStokData, createStokModel } from '../core/stokModel.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const exclApi = resource('stock-exclusions');
const adjApi = resource('stock-adjustments');


const S = { tab: 'hammadde', openRow: null };   // oturum boyu modül durumu

export async function viewStok(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let data;
  try {
    data = await loadStokData();
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewStok(container) }));
    return;
  }
  // Hesap ortak modelde (core/stokModel.js) — Yönetim Raporu aynı rakamları kullanır.
  const { trees, production, exclusions } = data;
  const m = createStokModel(data);
  const { prodByCode, descOf, unitOf, bom, leafYield, agirlikOf, duzeltmeler, stokByCode,
    gerekliKalan, acikSatinalma, hammaddeSatiri, yariMamulSatiri } = m;

  render();
  bindLang(container, render);

  function render() {
    const kategoriler = bom.codesByCategory();
    if (trees.length === 0) {
      container.innerHTML = headHTML() + emptyBox(t('stok.emptyNoTree'), t('stok.emptyNoTreeHint'));
      return;
    }
    const tabBar = `
      <div class="panel"><div class="panel-body" style="display:flex;gap:8px;flex-wrap:wrap;">
        ${tabBtn('hammadde', t('stok.tabRaw'), kategoriler['Hammadde'].length)}
        ${tabBtn('satinalinan', t('stok.tabBought'), kategoriler['Satınalınan Malzeme'].length)}
        ${tabBtn('yarimamul', t('stok.tabSemi'), kategoriler['Yarı Mamül'].length)}
      </div></div>`;
    const bodyHTML = S.tab === 'yarimamul'
      ? renderYariMamul(kategoriler['Yarı Mamül'])
      : renderHammadde(kategoriler[S.tab === 'hammadde' ? 'Hammadde' : 'Satınalınan Malzeme']) + renderHaric();

    container.innerHTML = headHTML() + tabBar + bodyHTML;
    bindEvents();
  }

  function headHTML() {
    return `
      <div class="module-head"><div>
        <h2>${esc(t('menu.stok'))}</h2>
        <div class="text-muted" style="font-size:13.5px; margin-top:6px;">${esc(t('stok.subtitle'))}</div>
      </div></div>`;
  }

  function tabBtn(id, label, n) {
    return `<button class="btn ${S.tab === id ? 'btn-primary' : 'btn-ghost'}" data-tab="${id}">${esc(label)} (${n})</button>`;
  }

  // Hammadde / Satınalınan (ortak tablo) — viewStokHammaddeSade
  function renderHammadde(codes) {
    if (!codes.length) return `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('stok.emptyCat'))}</div></div>`;
    const rows = codes.map(code => {
      const { kgBazli, mevcut, gerekli, satin, kalan, stoklaYetmez } = hammaddeSatiri(code);
      const birim = kgBazli ? t('stok.kg') : t('stok.piece');
      const acik = S.openRow === code;
      const duz = duzeltmeler(code);
      const duzMiktar = Math.round(duz.reduce((s, d) => s + (Number(d.quantity) || 0), 0) * 100) / 100;
      const expandable = gerekli.detay.length > 0 || satin.detay.length > 0 || duz.length > 0;
      // ≈ karşılık (referans): kg malzemede ham parça (tüp) sayısı, adet malzemede kg.
      const agirlik = agirlikOf(leafYield(code));
      const karsilik = (v) => agirlik ? `<div class="stok-sub">${esc(kgBazli
        ? t('stok.approxTubes', { n: fmtTr(Math.round(v / agirlik * 10) / 10) })
        : t('stok.approxKg', { n: fmtTr(Math.round(v * agirlik)) }))}</div>` : '';
      const isaret = (n) => (n > 0 ? '+' : '') + fmtTr(n);
      const kalanColor = kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)';
      const dash = t('common.dash');
      const satinHTML = satin.detay.length ? `<div class="stok-dt-title">${esc(t('stok.dtPurchase'))}</div>`
        + satin.detay.map(d => `<div class="stok-po">
            <span class="mono stok-po-qty">${esc(fmtTr(d.miktar))} ${esc(birim)}</span>
            <span class="stok-po-sup">${esc(d.tedarikci || dash)}</span>
            <span class="mono stok-po-date">${esc(d.beklenen ? t('stok.expected', { date: fmtDateTR(d.beklenen) }) : t('stok.noDate'))}</span>
            <span class="mono stok-po-ord">${d.orderId != null ? `<a class="xlink" href="#orders?id=${d.orderId}">${esc(d.siparis)}</a>` : esc(t('stok.general'))}</span>
            <span class="stok-po-note">${d.kalite > 0 ? esc(t('stok.qcPending', { n: fmtTr(d.kalite), unit: birim })) : ''}</span>
          </div>`).join('')
        + (gerekli.detay.length ? `<div class="stok-dt-title stok-dt-next">${esc(t('stok.dtNeeded'))}</div>` : '') : '';
      const duzHTML = duz.length ? `<div class="stok-dt-title stok-dt-next">${esc(t('stok.dtAdjust'))}</div>`
        + duz.map(d => `<div class="stok-adj">
            <span class="mono">${esc(fmtDateTR(d.date))}</span>
            <span class="mono stok-adj-qty">${esc(isaret(Number(d.quantity) || 0))} ${esc(d.unit === 'kg' ? t('stok.kg') : t('stok.piece'))}</span>
            <span class="stok-adj-note">${esc(d.note || '')}</span>
            ${canWrite ? `<button class="btn btn-ghost btn-sm" data-adj-del="${d.id}">${esc(t('action.delete'))}</button>` : ''}
          </div>`).join('') : '';
      const detayHTML = (acik && expandable) ? `
        <tr><td colspan="${canWrite ? 7 : 6}" style="background:var(--color-surface-2, var(--color-neutral-100)); padding:10px 20px;">
          ${satinHTML}
          ${gerekli.detay.map(dt => `<div style="display:flex;justify-content:space-between;max-width:320px;padding:3px 0;font-size:13px;">
            <a class="xlink mono" href="#orders?id=${dt.orderId}">${esc(dt.orderNo || '')}</a>
            <span class="mono">${esc(fmtTr(dt.kalan))} ${esc(birim)}</span>
          </div>`).join('')}
          ${duzHTML}
        </td></tr>` : '';
      return `
        <tr${expandable ? ` class="stok-expandable" data-row="${esc(code)}" style="cursor:var(--imlec-el);"` : ''}>
          <td class="mono"><b>${esc(code)}</b></td>
          <td>${esc(descOf(code))}</td>
          <td class="mono" style="text-align:right;"><span style="white-space:nowrap;">${esc(fmtTr(mevcut))} ${esc(birim)}</span>${karsilik(mevcut)}${duz.length ? `<div class="stok-sub">${esc(t('stok.adjustHint', { n: isaret(duzMiktar), unit: birim }))}</div>` : ''}</td>
          <td class="mono" style="text-align:right;">${satin.toplam > 0 ? `${esc(fmtTr(satin.toplam) + ' ' + birim)}${karsilik(satin.toplam)}<div class="stok-sub">${esc(t('stok.requests', { n: satin.detay.length }))}</div>` : '<span class="text-muted">—</span>'}</td>
          <td class="mono" style="text-align:right;">${gerekli.toplam > 0 ? esc(fmtTr(gerekli.toplam) + ' ' + birim) : '<span class="text-muted">—</span>'} ${expandable ? `<span class="text-muted">${acik ? '▾' : '▸'}</span>` : ''}</td>
          <td class="mono" style="text-align:right;"><b style="color:${kalanColor};">${esc(fmtTr(kalan))} ${esc(birim)}</b>${kalan >= 0 && stoklaYetmez && satin.toplam > 0 ? `<div class="stok-sub stok-warn">${esc(t('stok.waitPurchase'))}</div>` : ''}</td>
          ${canWrite ? `<td style="text-align:right;"><button class="btn btn-ghost btn-sm" data-count="${esc(code)}">${esc(t('stok.count'))}</button></td>` : ''}
        </tr>${detayHTML}`;
    }).join('');
    return `
      <div class="panel"><div class="table-wrap" style="overflow-x:auto;"><table class="table">
        <thead><tr>
          <th>${esc(t('stok.colCode'))}</th><th>${esc(t('stok.colDesc'))}</th>
          <th style="text-align:right;">${esc(t('stok.colCurrent'))}</th>
          <th style="text-align:right;">${esc(t('stok.colPurchase'))}</th>
          <th style="text-align:right;">${esc(t('stok.colNeeded'))}</th>
          <th style="text-align:right;">${esc(t('stok.colRemain'))}<div class="stok-th-hint">${esc(t('stok.remainHint'))}</div></th>
          ${canWrite ? '<th></th>' : ''}
        </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  // Stok hesabına dahil edilmeyen tarihler — referans stokHaricPaneli. Kayıt/adet o günün
  // üretiminden canlı sayılır.
  function renderHaric() {
    const liste = [...exclusions].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const ozet = (d) => { const ps = production.filter(p => p.date === d); return { n: ps.length, adet: ps.reduce((s, p) => s + (Number(p.actualQuantity) || 0), 0) }; };
    const tablo = liste.length === 0 ? `<div class="text-muted" style="font-size:13px;">${esc(t('stok.exclEmpty'))}</div>` : `
      <div class="table-wrap" style="overflow-x:auto;"><table class="table">
        <thead><tr><th>${esc(t('field.date'))}</th><th style="text-align:right;">${esc(t('stok.exclRecords'))}</th><th style="text-align:right;">${esc(t('stok.exclQty'))}</th><th>${esc(t('stok.colDesc'))}</th>${canWrite ? '<th></th>' : ''}</tr></thead>
        <tbody>${liste.map(h => { const z = ozet(h.date); return `<tr>
          <td class="mono">${esc(fmtDateTR(h.date))}</td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(z.n))}</td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(Math.round(z.adet)))}</td>
          <td style="font-size:12.5px;white-space:normal;">${esc(h.note || '')}</td>
          ${canWrite ? `<td style="text-align:right;"><button class="btn btn-ghost btn-sm" data-excl-del="${h.id}">${esc(t('stok.exclInclude'))}</button></td>` : ''}
        </tr>`; }).join('')}</tbody></table></div>`;
    const form = canWrite ? `<div class="stok-excl-form">
        <input type="date" class="input" id="stok-excl-date" aria-label="${esc(t('field.date'))}">
        <input type="text" class="input" id="stok-excl-note" placeholder="${esc(t('stok.exclNotePh'))}">
        <button class="btn btn-ghost btn-sm" id="stok-excl-add">${esc(t('stok.exclAdd'))}</button>
      </div>` : '';
    return `<div class="panel" style="margin-top:16px;">
      <div class="panel-body">
        <div style="font-weight:600;">${esc(t('stok.exclTitle'))}</div>
        <div class="text-muted" style="font-size:12.5px;margin:4px 0 10px;">${esc(t('stok.exclHint'))}</div>
        ${tablo}${form}
      </div></div>`;
  }

  // Yarı Mamül — viewStokYariMamul
  function renderYariMamul(codes) {
    if (!codes.length) return `<div class="panel"><div class="panel-body text-muted" style="padding:18px;">${esc(t('stok.emptySemi'))}</div></div>`;
    const rows = codes.map(code => {
      const { uretilen, gerekli, kalan } = yariMamulSatiri(code);
      const kalanColor = kalan < 0 ? 'var(--color-danger)' : 'var(--color-success)';
      const piece = t('stok.piece');
      return `
        <tr>
          <td class="mono"><b>${esc(code)}</b></td>
          <td class="mono" style="text-align:right;">${esc(fmtTr(uretilen))} ${esc(piece)}</td>
          <td class="mono" style="text-align:right;">${gerekli.toplam > 0 ? esc(fmtTr(gerekli.toplam) + ' ' + piece) : '<span class="text-muted">—</span>'}</td>
          <td class="mono" style="text-align:right;"><b style="color:${kalanColor};">${esc(fmtTr(kalan))} ${esc(piece)}</b></td>
        </tr>`;
    }).join('');
    return `
      <div class="panel"><div class="panel-body text-muted" style="font-size:12.5px;">${esc(t('stok.semiHint'))}</div>
        <div class="table-wrap" style="overflow-x:auto;"><table class="table">
          <thead><tr>
            <th>${esc(t('stok.colCode'))}</th>
            <th style="text-align:right;">${esc(t('stok.colSemiProduced'))}</th>
            <th style="text-align:right;">${esc(t('stok.colSemiNeeded'))}</th>
            <th style="text-align:right;">${esc(t('stok.colRemain'))}</th>
          </tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function emptyBox(title, hint) {
    return `<div class="panel"><div class="panel-body" style="text-align:center;padding:48px 24px;">
      <div style="font-size:18px;font-weight:600;">${esc(title)}</div>
      <div class="text-muted" style="margin-top:8px;font-size:14px;">${esc(hint)}</div></div></div>`;
  }

  function bindEvents() {
    container.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; S.openRow = null; render(); }));
    container.querySelectorAll('.stok-expandable').forEach(tr => tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;   // bağlantı / düğme tıklaması satırı açmasın
      const code = tr.dataset.row; S.openRow = S.openRow === code ? null : code; render();
    }));
    if (!canWrite) return;
    container.querySelectorAll('[data-count]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); openSayim(b.dataset.count); }));
    container.querySelectorAll('[data-adj-del]').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); removeAdjustment(Number(b.dataset.adjDel)); }));
    container.querySelectorAll('[data-excl-del]').forEach(b => b.addEventListener('click', () => removeExclusion(Number(b.dataset.exclDel))));
    container.querySelector('#stok-excl-add')?.addEventListener('click', addExclusion);
  }

  // Yazma sonrası: veriyi yeniden çek (hesap tüm listelere bağlı) ve açık sekme/satırı koru.
  async function refresh() { await viewStok(container); }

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
    if (exclusions.some(h => h.date === date)) { toast(t('stok.exclDup'), 'danger'); return; }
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
    const kgBazli = unitOf(code) === 'kg';
    const unit = kgBazli ? 'kg' : 'adet';
    const birim = kgBazli ? t('stok.kg') : t('stok.piece');
    const b = stokByCode(code);
    const net = kgBazli ? b.netKg : b.netAdet;
    const gelen = kgBazli ? b.gelenKg : b.gelenAdet;
    const tuk = kgBazli ? b.tuketilenKg : b.tuketilenAdet;
    const head = document.createElement('div');
    head.innerHTML = `<div class="ss-ship-info">${esc(descOf(code))}</div>
      <div class="text-muted" style="font-size:13px;margin-top:4px;">${esc(t('stok.countInfo', { net: fmtTr(net), in: fmtTr(gelen), out: fmtTr(tuk), unit: birim }))}</div>`;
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
        return (await adjApi.create({ productCodeId: prodByCode.get(code)?.id, date: v.date, quantity: f, unit,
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
}
