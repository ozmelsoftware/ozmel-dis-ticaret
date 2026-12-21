// Kapasite Analizi — yeni tasarım (Claude Design, ekran 6; docs/yeni-tasarim-brief.md).
// İlk sürüm: "Kapasite Analizi.html" / referans v81 viewKapasiteAnalizi. Gerçekleşen üretimden
// (production) makine/ürün/operasyon başına GÜNLÜK kapasiteyi hesaplar, tanımlı kapasiteyle
// (capacities) karşılaştırır, sapma >%10 ve ≥3 gün veri olan satırlarda öneri verir. "Uygula"
// öneriyi capacities'e yazar.
//
// Veri istemcide türetilir (listAll — yeni OKUMA ucu yok). Hariç tutulan günler
// capacity-exclusions ucundan (migration 045). Çalışma saati / duruş / kapasite çözümü
// core/capacity.js'ten, dönem yardımcıları core/report.js'ten paylaşılır.
//
// Görünüm: 6 sayaç-filtre (öneri türü; yalnız "Tüm zamanlar"da), 7 sütun, telefonda kart.
// Aylık / Haftalık dönem tablosu ayrı. "Hesaba katılmayan kayıtlar" katlanır kutu.
//
// "Uygula" geri yazımı: öneri GÜNLÜK bir sayı; v2 kapasite modeli capacityPerShift + opsiyonel
// minutes (dk/adet). capacities.js'in kendi kuralıyla tutarlı olsun diye minutes = gunDk/öneri
// ve capacityPerShift = öneri yazılır (minutes doluysa capacityPerShift = floor(gunDk/minutes)).
//
// i18n: tüm metinler t(); dil değişince bindLang render()'ı VERİ ÇEKMEDEN yeniden çağırır.
// Makine/ürün/operasyon adları sunucudan geldiği gibi basılır (lookup.label).

import { resource, request, ValidationError, ApiError } from '../core/api.js';
import { errorState, emptyState, esc, confirmDialog } from '../core/states.js';
import { toast } from '../core/toast.js';
import { loadLookup, mapProduct, mapNamed } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { shiftWorkMinutes, resolveCapacity } from '../core/capacity.js';
import { hesaplaKayitlar, grupla, metrik } from '../core/capacityAnalysis.js';
import { MONTHS, mondayOf, parseISO, fmtISO } from '../core/report.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { pageHead, counterFilter, howBox, mobileCards } from '../core/ui.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const MIN_GUN = 3;                                             // güvenilir öneri için en az gün

// Oturum boyu modül düzeyinde durum (modüle dönünce korunur).
// notDisla varsayılan AÇIK: referansla uyum (KAP_AN_NOT_DISLA = true, ref satır 5361).
// filtre: sayaç (öneri türü) · excOpen/excForm: "Hesaba katılmayan kayıtlar" kutusu açık / ekleme formu.
const S = { mod: 'tum', deger: 'durussuz', makine: '', arama: '', filtre: 'hepsi', notDisla: true, excOpen: false, excForm: false };

const r50 = (v) => Math.round(v / 50) * 50;
const kn = (v) => v === null || v === undefined ? '—' : Math.round(v).toLocaleString('tr-TR');
// Öneri türünün liste sırası: işlem bekleyenler önce (eşitlikte toplam adet çok olan önce).
const TIP_SIRA = { dusur: 0, artir: 0, tanimla: 0, uygun: 1, az: 2, yok: 3 };

export async function viewKapasiteAnalizi(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let centers, products, operations, workOrders, production, caps, wh, exclusions;
  try {
    const d = (n) => resource(n).listAll().then(r => r.data);
    [centers, products, operations, workOrders, production, caps, wh, exclusions] = await Promise.all([
      loadLookup('work-centers', mapNamed),
      loadLookup('product-codes', mapProduct),
      loadLookup('operations', mapNamed),
      d('work-orders'),
      d('production'),
      d('capacities'),
      request('/working-hours').then(r => r.data),
      d('capacity-exclusions'),
    ]);
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ message: err.message, onRetry: () => viewKapasiteAnalizi(container) }));
    return;
  }

  const excApi = resource('capacity-exclusions');
  const capApi = resource('capacities');
  const shiftMin = shiftWorkMinutes(wh);
  const gunDk = shiftMin.total;
  const vmin = { 'Sabah': shiftMin['Sabah'], 'Öğleden Sonra': shiftMin['Öğleden Sonra'] };

  // Aday kayıtlar / gruplama / metrik → core/capacityAnalysis.js (saf, closure'suz; Üretim
  // Projeksiyonu da kullanır). Davranış aynı; girdiler parametreyle verilir.

  const tanimliGunluk = (productId, wcId, opId) => resolveCapacity(caps, productId, wcId, opId, gunDk);

  // Öneri: dsiz 50'ye yuvarlanır; ±%10 Uygun, <3 gün Az veri, tanımsız Tanımla, sapma Düşür/Artır.
  function oneriHesapla(tanimli, dsiz, gun) {
    if (dsiz === null) return { tip: 'yok' };
    const hedef = r50(dsiz);
    if (gun < MIN_GUN) return { tip: 'az', hedef };
    if (!tanimli) return { tip: 'tanimla', hedef };
    const fark = (dsiz - tanimli) / tanimli;
    if (Math.abs(fark) <= 0.10) return { tip: 'uygun', hedef, fark };
    return { tip: fark < 0 ? 'dusur' : 'artir', hedef, fark };
  }

  const prodLabel = (id) => products.label(id);
  const prodCode = (id) => { const r = products.byId.get(id); return r && r.code ? r.code : ('#' + id); };   // ÜRÜN sütunu: referans gibi sadece kod
  const opLabel = (id) => id == null ? '—' : operations.label(id);
  const wcLabel = (id) => id == null ? '—' : centers.label(id);
  // Fark rengi (tanımlıya göre): ±%10 yeşil, düşük kırmızı, yüksek mavi — tablo ve dönem hücreleri aynı
  const farkTon = (p) => p === null ? '' : Math.abs(p) <= 10 ? 'ok' : p < 0 ? 'da' : 'ac';

  // Dönem anahtar + etiket
  const aylikKey = (iso) => iso.slice(0, 7);
  const haftaKey = (iso) => fmtISO(mondayOf(parseISO(iso)));
  const aylikEtiket = (k) => { const [y, m] = k.split('-'); return MONTHS()[parseInt(m, 10) - 1] + ' ' + y; };
  const haftaEtiket = (k) => { const [, m, d] = k.split('-'); return d + '.' + m; };

  // --- Uygula: öneriyi capacities'e yaz (capacities.js kuralıyla tutarlı) ---
  async function uygula(row) {
    if (!canWrite || row.oneri.hedef == null) return;
    const hedef = row.oneri.hedef;
    const ok = await confirmDialog({
      title: t('ka.applyTitle'),
      body: t('ka.applyBody', { urun: prodCode(row.productCodeId), makine: wcLabel(row.workCenterId), n: fmtTr(hedef) })
        + (row.paylasimYuzde >= 30 ? '\n\n' + t('ka.applyShareWarn', { p: Math.round(row.paylasimYuzde) }) : ''),
      confirmLabel: t('ka.applyConfirm'),
    });
    if (!ok) return;
    const minutes = hedef > 0 ? Math.round((gunDk / hedef) * 100) / 100 : null;
    const existing = caps.find(c => c.productCodeId === row.productCodeId && c.workCenterId === row.workCenterId && c.operationId === (row.operationId ?? null));
    try {
      let saved;
      if (existing) {
        ({ data: saved } = await capApi.update(existing.id, { capacityPerShift: hedef, minutes, updatedAt: existing.updatedAt }));
        const i = caps.findIndex(c => c.id === existing.id); if (i >= 0) caps[i] = saved;
      } else {
        ({ data: saved } = await capApi.create({ productCodeId: row.productCodeId, workCenterId: row.workCenterId, operationId: row.operationId ?? null, capacityPerShift: hedef, minutes }));
        caps.push(saved);
      }
      toast(t('ka.applied', { n: fmtTr(hedef) }), 'success');
      render();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
  }

  // --- Hariç tarih ekle / kaldır ---
  async function haricEkle() {
    const tarih = container.querySelector('#ka-haric-tarih')?.value;
    const not = (container.querySelector('#ka-haric-not')?.value || '').trim();
    if (!tarih) { toast(t('ka.excDatePick'), 'danger'); return; }
    if (exclusions.some(h => h.date === tarih)) { toast(t('ka.excDup'), 'danger'); return; }
    try {
      const { data } = await excApi.create({ date: tarih, note: not });
      exclusions.push(data);
      toast(t('ka.excAdded', { d: fmtDateTR(tarih) }), 'success');
      S.excForm = false;
      render();
    } catch (err) {
      if (err instanceof ValidationError) toast(Object.values(err.fields)[0] || t('err.GENERIC'), 'danger');
      else toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
  }
  async function haricKaldir(id) {
    const row = exclusions.find(h => h.id === id);
    const ok = await confirmDialog({ title: t('ka.excRemoveTitle'), body: t('ka.excRemoveBody'), confirmLabel: t('ka.excRemoveConfirm') });
    if (!ok) return;
    try {
      await excApi.remove(id);
      exclusions = exclusions.filter(h => h.id !== id);
      toast(t('ka.excRemoved', { d: row ? fmtDateTR(row.date) : '' }), 'success');
      render();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
  }

  // Filtre (makine + ürün/operasyon arama) — grup seviyesinde
  function grupFiltre(g) {
    if (S.makine && g.workCenterId !== Number(S.makine)) return false;
    const q = S.arama.trim().toLocaleLowerCase('tr');
    if (!q) return true;
    return [prodLabel(g.productCodeId), opLabel(g.operationId), wcLabel(g.workCenterId)].some(v => String(v).toLocaleLowerCase('tr').includes(q));
  }

  let KAP_SATIRLAR = [];   // "Tüm zamanlar" tablosundaki görünen satırlar (Uygula closure'u)

  render();
  bindLang(container, render);

  // Kabuk: başlık, araç çubuğu, gövde (sayaçlar + tablo), hariç kayıtlar. Arama yazarken yalnız
  // gövde yenilenir (odak kaybolmasın).
  function render() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.kapasite-analizi'), desc: t('ka.desc') }));
    if (production.length === 0) { container.appendChild(emptyState({ title: t('ka.emptyNoProd'), message: t('ka.emptyNoProdHint') })); return; }
    if (!gunDk || gunDk <= 0) { container.appendChild(emptyState({ title: t('ka.emptyNoWh'), message: t('ka.emptyNoWhHint') })); return; }

    const A = hesaplaKayitlar(production, workOrders, wh, exclusions, { notDisla: S.notDisla });
    const tumKayit = A.kayitlar;
    const makineIds = [...new Set(tumKayit.map(a => a.w.workCenterId))].sort((a, b) => wcLabel(a).localeCompare(wcLabel(b), 'tr'));
    const gunSayisi = new Set(tumKayit.map(a => a.tarih)).size;
    const toplamHaricTarih = Object.values(A.haric.tarih).reduce((s, h) => s + h.n, 0);

    container.appendChild(toolsEl(makineIds));
    const cnt = el('div', 'ka-cnt');
    cnt.id = 'ka-cnt';
    container.appendChild(cnt);
    container.appendChild(methodBox());
    const govde = el('div', 'ka-govde');
    govde.id = 'ka-govde';
    container.appendChild(govde);
    container.appendChild(haricEl(A, tumKayit.length, gunSayisi, toplamHaricTarih));
    paintGovde(tumKayit);
    bindEvents(tumKayit);
  }

  function segHtml(name, aria, items, active) {
    return `<div class="seg" role="radiogroup" aria-label="${esc(aria)}">${items.map(([id, label]) =>
      `<label class="seg-opt"><input type="radio" name="${name}" value="${id}"${id === active ? ' checked' : ''}>${esc(label)}</label>`).join('')}</div>`;
  }

  function toolsEl(makineIds) {
    const d = el('div', 'toolbar ka-tools');
    d.innerHTML = `
      ${segHtml('ka-mod', t('ka.modeAria'), [['tum', t('ka.modeAll')], ['aylik', t('ka.modeMonthly')], ['haftalik', t('ka.modeWeekly')]], S.mod)}
      ${S.mod === 'tum' ? '' : segHtml('ka-deger', t('ka.shownValue'), [['durussuz', t('ka.valDowntimeless')], ['gercek', t('ka.valActual')]], S.deger)}
      <span class="ka-sp"></span>
      <select id="ka-makine" class="input" aria-label="${esc(t('ka.machineAria'))}">
        <option value="">${esc(t('ka.allMachines'))}</option>
        ${makineIds.map(id => `<option value="${id}" ${S.makine === String(id) ? 'selected' : ''}>${esc(wcLabel(id))}</option>`).join('')}
      </select>
      <div class="search"><input type="search" id="ka-arama" class="input" placeholder="${esc(t('ka.searchPlaceholder'))}" aria-label="${esc(t('ka.searchPlaceholder'))}" value="${esc(S.arama)}"></div>`;
    return d;
  }

  // Sayaçlar (yalnız "Tüm zamanlar") + tablo; ardından Uygula düğmeleri bağlanır.
  function paintGovde(tumKayit) {
    const c = container.querySelector('#ka-cnt');
    const g = container.querySelector('#ka-govde');
    c.innerHTML = '';
    g.innerHTML = '';
    if (S.mod === 'tum') renderTum(c, g, tumKayit);
    else renderMatris(g, tumKayit);
    container.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', () => uygula(KAP_SATIRLAR[Number(b.dataset.apply)])));
  }

  // "Nasıl hesaplanıyor?" — bugünkü formül (capacityAnalysis.metrik + oneriHesapla)
  function methodBox() {
    return howBox([
      `<b>${esc(t('ka.howDayT'))}</b> ${esc(t('ka.howDay', { sabah: fmtTr(vmin['Sabah']), ogle: fmtTr(vmin['Öğleden Sonra']), gun: fmtTr(gunDk) }))}`,
      `<b>${esc(t('ka.howRateT'))}</b> ${esc(t('ka.howRate'))}`,
      esc(t('ka.howShare')),
      `<b>${esc(t('ka.howSugT'))}</b> ${esc(t('ka.howSug', { min: MIN_GUN }))}`,
    ], { title: t('ka.howTitle') });
  }

  function renderTum(cntHost, host, tumKayit) {
    let satirlar = grupla(tumKayit, null).filter(grupFiltre).map(g => {
      const m = metrik(g, gunDk);
      const tanimli = tanimliGunluk(g.productCodeId, g.workCenterId, g.operationId);
      const oneri = oneriHesapla(tanimli, m.dsiz, m.gun);
      const fark = (tanimli && m.dsiz !== null) ? (m.dsiz - tanimli) / tanimli * 100 : null;
      return { ...g, ...m, tanimli, oneri, farkSayi: fark };
    });
    const say = (tip) => satirlar.filter(s => s.oneri.tip === tip).length;
    cntHost.appendChild(counterFilter({
      items: [
        { id: 'hepsi', n: satirlar.length, label: t('ka.cAll'), desc: t('ka.cAllD') },
        { id: 'uygun', n: say('uygun'), label: t('ka.cOk'), desc: t('ka.cOkD'), tone: 'ok' },
        { id: 'dusur', n: say('dusur'), label: t('ka.cLower'), desc: t('ka.cLowerD'), tone: 'da' },
        { id: 'artir', n: say('artir'), label: t('ka.cRaise'), desc: t('ka.cRaiseD'), tone: 'ac' },
        { id: 'tanimla', n: say('tanimla'), label: t('ka.cUndef'), desc: t('ka.cUndefD') },
        { id: 'az', n: say('az'), label: t('ka.cLow'), desc: t('ka.cLowD', { min: MIN_GUN }) },
      ],
      active: S.filtre,
      onChange: (id) => { S.filtre = id; paintGovde(tumKayit); },
    }));

    if (S.filtre !== 'hepsi') satirlar = satirlar.filter(s => s.oneri.tip === S.filtre);
    satirlar.sort((a, b) => (TIP_SIRA[a.oneri.tip] ?? 9) - (TIP_SIRA[b.oneri.tip] ?? 9) || b.adet - a.adet);
    KAP_SATIRLAR = satirlar;   // Uygula closure'u için
    if (!satirlar.length) { host.appendChild(emptyState({ title: t('ka.noMatch') })); return; }

    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table ka-t">
      <thead><tr>
        <th scope="col">${esc(t('ka.colProdOp'))}</th><th scope="col">${esc(t('ka.colMachine'))}</th>
        <th scope="col" class="num">${esc(t('ka.colDefined'))}</th><th scope="col" class="num">${esc(t('ka.colActual'))}</th>
        <th scope="col" class="num">${esc(t('ka.colDiff'))}</th><th scope="col" class="num">${esc(t('ka.colDowntimePct'))}</th>
        <th scope="col">${esc(t('ka.colSuggestion'))}</th>
      </tr></thead>
      <tbody>${satirlar.map((s, i) => `<tr>
        <td>${prodOpHtml(s)}</td>
        <td>${makineHtml(s)}</td>
        <td class="num">${tanimliHtml(s)}</td>
        <td class="num">${gercekHtml(s)}</td>
        <td class="num">${farkHtml(s)}</td>
        <td class="num">${durusHtml(s)}</td>
        <td class="ka-c-sug">${oneriHtml(s, i)}</td>
      </tr>`).join('')}</tbody></table>`;
    box.appendChild(wrap);
    box.appendChild(mobileCards(satirlar, {
      title: (s) => `<span class="mono"><b>${esc(prodCode(s.productCodeId))}</b></span>`,
      sub: (s) => esc(opLabel(s.operationId)),
      fields: [
        { label: () => t('ka.colMachine'), html: makineHtml, wide: true },
        { label: () => t('ka.colDefined'), html: tanimliHtml },
        { label: () => t('ka.colActual'), html: gercekHtml },
        { label: () => t('ka.colDiff'), html: farkHtml },
        { label: () => t('ka.colDowntimePct'), html: durusHtml },
        { label: () => t('ka.colSuggestion'), html: (s) => oneriHtml(s, satirlar.indexOf(s)), wide: true },
      ],
    }));
    host.appendChild(box);
  }

  function prodOpHtml(s) { return `<span class="mono"><b>${esc(prodCode(s.productCodeId))}</b></span><span class="cell-sub">${esc(opLabel(s.operationId))}</span>`; }
  function makineHtml(s) { return `${esc(wcLabel(s.workCenterId))}<span class="cell-sub">${esc(t('ka.daysRecords', { g: s.gun, k: s.kayit }))}</span>`; }
  function tanimliHtml(s) { return s.tanimli != null ? `<span class="mono">${kn(s.tanimli)}</span>` : `<span class="text-muted">${esc(t('ka.undefined'))}</span>`; }
  function gercekHtml(s) { return `<b class="mono">${kn(s.dsiz)}</b><span class="cell-sub">${esc(t('ka.withDowntime', { n: kn(s.gercek) }))}</span>`; }
  function farkHtml(s) {
    if (s.farkSayi === null) return '<span class="text-muted">—</span>';
    const r = Math.round(s.farkSayi);
    const txt = (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r) + '%';
    const ton = s.oneri.tip === 'az' ? 'neutral' : { ok: 'success', da: 'danger', ac: 'accent' }[farkTon(s.farkSayi)];
    return `<span class="status-badge ${ton} mono">${esc(txt)}</span>`;
  }
  function durusHtml(s) { return s.durusYuzde > 0 ? `<span class="mono">${'%' + s.durusYuzde.toFixed(1).replace('.', ',')}</span>` : '<span class="text-muted">—</span>'; }

  // Öneri: metin + Uygula; Uygun / Az veri rozet. Süre paylaşımı ≥%30 ise ⚑ alt satırı.
  function oneriHtml(s, i) {
    const o = s.oneri;
    let h;
    if (o.tip === 'dusur' || o.tip === 'artir' || o.tip === 'tanimla') {
      const key = o.tip === 'dusur' ? 'ka.sugLower' : o.tip === 'artir' ? 'ka.sugRaise' : 'ka.sugDefine';
      h = `<div class="ka-sug"><span>${esc(t(key))} <b class="mono">${kn(o.hedef)}</b></span>` +
        (canWrite ? `<button type="button" class="btn btn-sm btn-secondary" data-apply="${i}">${esc(t('ka.apply'))}</button>` : '') + '</div>';
    } else if (o.tip === 'uygun') h = `<span class="status-badge success">${esc(t('ka.sugOk'))}</span>`;
    else if (o.tip === 'az') h = `<span class="status-badge neutral">${esc(t('ka.sugLowData'))}</span><span class="cell-sub">${esc(t('ka.sugLowDataTitle', { n: MIN_GUN }))}</span>`;
    else h = '<span class="text-muted">—</span>';
    if (s.paylasimYuzde >= 30) h += `<span class="cell-sub r-wa" title="${esc(t('ka.shareWarnTitle', { p: Math.round(s.paylasimYuzde) }))}">${esc(t('ka.shareWarn', { p: Math.round(s.paylasimYuzde) }))}</span>`;
    return h;
  }

  function renderMatris(host, tumKayit) {
    const haftalik = S.mod === 'haftalik';
    const donemFn = haftalik ? haftaKey : aylikKey;
    const gruplar = grupla(tumKayit, donemFn);
    const donemler = [...new Set(gruplar.map(g => g.donem))].sort();
    const satirMap = {};
    for (const g of gruplar) {
      const k = [g.productCodeId, g.operationId, g.workCenterId].join('|');
      const s = satirMap[k] = satirMap[k] || { productCodeId: g.productCodeId, operationId: g.operationId, workCenterId: g.workCenterId, adetToplam: 0, donemler: {} };
      s.adetToplam += g.adet; s.donemler[g.donem] = metrik(g, gunDk);
    }
    const satirlar = Object.values(satirMap).filter(grupFiltre).sort((a, b) => b.adetToplam - a.adetToplam);
    const etiket = haftalik ? haftaEtiket : aylikEtiket;

    host.appendChild(el('p', 'ka-note', esc(haftalik ? t('ka.weeklyHint') : t('ka.monthlyHint'))));
    if (!satirlar.length) { host.appendChild(emptyState({ title: t('ka.noMatch') })); return; }
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table ka-mt">
      <thead><tr><th scope="col">${esc(t('ka.colProdOp'))}</th><th scope="col">${esc(t('ka.colMachine'))}</th><th scope="col" class="num">${esc(t('ka.colDefinedShort'))}</th>${donemler.map(d => `<th scope="col" class="num" title="${esc(d)}">${esc(etiket(d))}</th>`).join('')}</tr></thead>
      <tbody>${satirlar.map(s => {
        const tanimli = tanimliGunluk(s.productCodeId, s.workCenterId, s.operationId);
        return `<tr>
          <td>${prodOpHtml(s)}</td><td>${esc(wcLabel(s.workCenterId))}</td>
          <td class="num">${tanimli != null ? `<span class="mono">${kn(tanimli)}</span>` : '<span class="text-muted">—</span>'}</td>
          ${donemler.map(d => {
            const m = s.donemler[d];
            const v = m ? (S.deger === 'durussuz' ? m.dsiz : m.gercek) : null;
            if (v === null || v === undefined) return '<td class="num"><span class="text-muted">—</span></td>';
            const fark = tanimli ? (v - tanimli) / tanimli * 100 : null;
            const ton = farkTon(fark);
            return `<td class="num"><b class="mono${ton ? ' r-' + ton : ''}">${kn(v)}</b><span class="cell-sub">${esc(t('ka.nDays', { n: m.gun }))}</span></td>`;
          }).join('')}
        </tr>`;
      }).join('')}</tbody></table>`;
    host.appendChild(wrap);
  }

  // "Hesaba katılmayan kayıtlar" — katlanır kutu: hariç tarihler (geri kat), tarih ekle, not süzgeci, özet.
  function haricEl(A, katilanKayit, gunSayisi, toplamHaricTarih) {
    const liste = [...exclusions].sort((a, b) => b.date.localeCompare(a.date));
    const items = [
      `${esc(t('ka.excIntro'))} ${esc(t('ka.included', { k: katilanKayit, g: gunSayisi }))}`,
      liste.length === 0 ? `<span class="text-muted">${esc(t('ka.noExclusions'))}</span>`
        : `<ul class="ka-exc-list">${liste.map(h => {
          const s = A.haric.tarih[h.date] || { n: 0, adet: 0 };
          return `<li><span><span class="mono">${esc(fmtDateTR(h.date))}</span>${h.note ? ' · ' + esc(h.note) : ''} · ${esc(t('ka.nRecords', { n: s.n }))} · ${esc(t('ka.nQty', { n: kn(s.adet) }))}</span>` +
            (canWrite ? `<button type="button" class="btn btn-sm btn-ghost" data-exc-del="${h.id}">${esc(t('ka.includeBack'))}</button>` : '') + '</li>';
        }).join('')}</ul>`,
    ];
    if (canWrite) {
      items.push(S.excForm
        ? `<div class="ka-exc-form">
            <input type="date" id="ka-haric-tarih" class="input mono" aria-label="${esc(t('ka.colDate'))}">
            <input type="text" id="ka-haric-not" class="input" placeholder="${esc(t('ka.excNotePlaceholder'))}" aria-label="${esc(t('ka.colNote'))}">
            <button type="button" class="btn btn-sm btn-primary" id="ka-haric-ekle">${esc(t('ka.excSave'))}</button>
            <button type="button" class="btn btn-sm btn-ghost" data-exc-cancel>${esc(t('action.cancel'))}</button>
          </div>`
        : `<div><button type="button" class="btn btn-sm btn-secondary" data-exc-open>${esc(t('ka.excAdd'))}</button></div>`);
    }
    items.push(`<label class="ka-chk"><input type="checkbox" id="ka-not-disla" ${S.notDisla ? 'checked' : ''}> <span>${esc(t('ka.noteFilter', { n: A.haric.not.n, adet: kn(A.haric.not.adet) }))}</span></label>`);
    items.push(`<span class="ka-note">${esc(t('ka.excludedSummary', { bos: A.haric.bos.n, mesai: A.haric.mesai.n, tar: toplamHaricTarih }))}</span>`);
    const d = howBox(items, { title: t('ka.exclSum', { d: liste.length, n: toplamHaricTarih }), open: S.excOpen });
    d.classList.add('ka-exc');
    d.addEventListener('toggle', () => { S.excOpen = d.open; });
    return d;
  }

  function bindEvents(tumKayit) {
    container.querySelectorAll('input[name="ka-mod"]').forEach(r => r.addEventListener('change', () => { S.mod = r.value; render(); }));
    container.querySelectorAll('input[name="ka-deger"]').forEach(r => r.addEventListener('change', () => { S.deger = r.value; paintGovde(tumKayit); }));
    const mk = container.querySelector('#ka-makine'); if (mk) mk.addEventListener('change', (e) => { S.makine = e.target.value; paintGovde(tumKayit); });
    const ar = container.querySelector('#ka-arama'); if (ar) ar.addEventListener('input', (e) => { S.arama = e.target.value; paintGovde(tumKayit); });
    container.querySelectorAll('[data-exc-del]').forEach(b => b.addEventListener('click', () => haricKaldir(Number(b.dataset.excDel))));
    container.querySelector('[data-exc-open]')?.addEventListener('click', () => { S.excForm = true; S.excOpen = true; render(); container.querySelector('#ka-haric-tarih')?.focus(); });
    container.querySelector('[data-exc-cancel]')?.addEventListener('click', () => { S.excForm = false; render(); });
    const he = container.querySelector('#ka-haric-ekle'); if (he) he.addEventListener('click', haricEkle);
    const nd = container.querySelector('#ka-not-disla'); if (nd) nd.addEventListener('change', (e) => { S.notDisla = e.target.checked; render(); });
  }
}

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
}
