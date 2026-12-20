// Satınalma İstekleri — v2 modülü. Ortak FE katmanı (core/) üzerine.
//
// Malzeme/ürün kodu listeden seçilir (material_code_id FK, YALNIZ tip='Hammadde', alfabetik).
// Kod seçilince Malzeme Adı (product_codes.name) ve Birim (product_codes.unit) otomatik dolar;
// ikisi de elle değiştirilebilir (referans satinalmaKoduSecildi). Serbest metin malzeme adı
// material_description sütununda tutulur (migration 044). Birim açılır liste (adet/kg).
// i18n: kullanıcıya görünen metinler t() ile; etiketler () => t(...) (canlı dil değişimi).

import { resource, ValidationError } from '../core/api.js';
import { DataTable } from '../core/table.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, esc } from '../core/states.js';
import { loadLookup, UNIT_OPTIONS } from '../core/lookups.js';
import { childTable } from './_childDetail.js';
import { t } from '../core/i18n.js';

const api = resource('purchase-requests');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';

export async function viewPurchaseRequests(container) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  let products, orders, receiptsByReq = new Map();
  try {
    // products + girişler paralel; orders lookup'ı products.label kullandığından SONRA.
    products = await loadLookup('product-codes', (p) => ({ id: p.id, code: p.code, name: p.name, type: p.type, unit: p.unit }));
    orders = await loadLookup('orders', (o) => ({ id: o.id, code: o.orderNo, name: products.label(o.productCodeId) }));
  } catch (err) { container.innerHTML = ''; container.appendChild(errorState({ message: err.message, onRetry: () => viewPurchaseRequests(container) })); return; }

  // Satınalma girişleri istek bazında gruplanır (genişleyen satır için).
  async function loadReceipts() {
    const { data } = await resource('purchase-receipts').listAll();
    const m = new Map();
    for (const g of data) { if (!m.has(g.purchaseRequestId)) m.set(g.purchaseRequestId, []); m.get(g.purchaseRequestId).push(g); }
    return m;
  }

  const matCode = (r) => products.byId.get(r.materialCodeId)?.code || ('#' + r.materialCodeId);

  // Durum (v1 satinalmaDurum ile aynı kural): hiç giriş yok → Bekliyor; gelen < istenen →
  // Kısmi Geldi; gelen ≥ istenen → Kapandı. Gelen = bu isteğe bağlı girişlerin toplamı.
  const girisler = (r) => receiptsByReq.get(r.id) || [];
  const gelen = (r) => girisler(r).reduce((s, g) => s + (Number(g.quantity) || 0), 0);
  const sonGelis = (r) => girisler(r).map(g => g.date).filter(Boolean).sort().pop() || null;
  const durum = (r) => {
    const n = gelen(r);
    if (n <= 0) return 'waiting';
    return n < (Number(r.quantity) || 0) ? 'partial' : 'closed';
  };
  const DURUM_CLS = { waiting: 'neutral', partial: 'warn', closed: 'success' };
  const bugun = new Date().toISOString().slice(0, 10);
  const gecikti = (r) => durum(r) !== 'closed' && r.expectedDate && r.expectedDate < bugun;
  const miktar = (n, r) => `${esc(fmtNum(n))}${r.unit ? ' ' + esc(r.unit) : ''}`;
  // Sıra: açık istekler önce (beklenen tarihe göre, en yakın üstte), kapananlar sonda (son geliş yeni → eski)
  const sirala = (rows) => rows.sort((a, b) => {
    const ka = durum(a) === 'closed', kb = durum(b) === 'closed';
    if (ka !== kb) return ka ? 1 : -1;
    if (ka) return String(sonGelis(b) || '').localeCompare(String(sonGelis(a) || ''));
    return String(a.expectedDate || '9999').localeCompare(String(b.expectedDate || '9999'));
  });

  const table = new DataTable(container, {
    title: () => t('menu.purchase-requests'),
    subtitle: () => t('pr.subtitle'),
    canWrite,
    addLabel: () => t('action.newRequest'),
    onAdd: () => openForm(null),
    onEdit: (row) => openForm(row),
    onDelete: (row) => remove(row),
    // Satırdan doğrudan Satınalma Girişi (20 Aralık) — yalnız yazma yetkisinde
    rowActions: canWrite ? [{ label: () => t('pr.receive'), kind: 'btn-primary', onClick: (row) => openReceipt(row) }] : [],
    load: async () => {
      const [r, rec] = await Promise.all([api.listAll(), loadReceipts()]);
      receiptsByReq = rec;
      return sirala(r.data);
    },
    // Arama hem kodda hem açıklamada (ürün adı + serbest malzeme adı) hem tedarikçide.
    searchText: (r) => [
      r.materialCodeId ? matCode(r) : '', products.byId.get(r.materialCodeId)?.name,
      r.materialDescription, r.supplier,
    ].filter(Boolean).join(' '),
    emptyMessage: () => t('pr.empty'),
    // Malzemesi seçilmemiş (ETL'de koda çözülemeyen) istekler işaretlenir.
    rowClass: (r) => [r.materialCodeId ? '' : 'row-warn', durum(r) === 'closed' ? 'row-closed' : ''].filter(Boolean).join(' '),
    // Duruma göre süzme çipleri (hiçbiri seçili değilse hepsi)
    facetFilter: { values: ['waiting', 'partial', 'closed'], get: (r) => durum(r), label: (v) => t('pr.st.' + v) },
    flagFilter: { test: (r) => !r.materialCodeId, label: (n) => t('pr.noMaterialCount', { n }) },
    // Genişleyen satır: bu isteğe bağlı satınalma girişleri (expand her çizimde t() yeniden çözer).
    expand: (r) => childTable(
      [{ label: t('field.date'), key: 'date' },
       { label: t('field.quantity'), render: (g) => esc(String(g.quantity ?? '—')), mono: true },
       { label: t('field.note'), render: (g) => esc(g.note || '—') }],
      receiptsByReq.get(r.id) || [], t('pr.noReceipts')),
    columns: [
      // Malzeme: iki satır — üstte kod (mono), altında açıklama (küçük, gri). Açıklama yoksa yalnız kod.
      { label: () => t('field.material'), render: (r) => {
          if (!r.materialCodeId) return `<span class="cell-empty">${esc(t('common.notSelected'))}</span>`;
          const desc = r.materialDescription || '';
          return `<div class="mono">${esc(matCode(r))}</div>`
            + (desc ? `<div class="text-muted" style="font-size:12px;">${esc(desc)}</div>` : '');
        } },
      { label: () => t('pr.requested'), render: (r) => r.quantity == null ? '—' : miktar(r.quantity, r), className: 'mono nowrap' },
      { label: () => t('pr.received'), render: (r) => {
          const n = gelen(r), q = Number(r.quantity) || 0;
          if (n <= 0) return '<span class="text-muted">—</span>';
          const pct = q > 0 ? Math.round(n / q * 100) : null;
          return miktar(n, r) + (pct != null && pct < 100 ? ` <span class="text-muted" style="font-size:12px;">%${pct}</span>` : '');
        }, className: 'mono nowrap' },
      { label: () => t('field.supplier'), render: (r) => esc(r.supplier || '—') },
      { label: () => t('field.requestDate'), render: (r) => esc(r.requestDate || '—'), className: 'nowrap' },
      { label: () => t('field.expectedDate'), render: (r) => gecikti(r)
          ? `<span class="text-danger" title="${esc(t('pr.overdue'))}">${esc(r.expectedDate)}</span>` : esc(r.expectedDate || '—'), className: 'nowrap' },
      { label: () => t('pr.lastArrival'), render: (r) => esc(sonGelis(r) || '—'), className: 'mono nowrap' },
      { label: () => t('pr.status'), render: (r) => {
          const d = durum(r);
          return `<span class="status-badge ${DURUM_CLS[d]}">${esc(t('pr.st.' + d))}</span>`;
        } }
    ]
  });

  function openForm(row) {
    const editing = !!row;
    if (editing) table.markActive(row.id);

    // Malzeme seçici: yalnız Hammadde, koda göre alfabetik. Düzenlenen kaydın malzemesi
    // (eski veri) hammadde değilse listeye ekle — etiket/seçim kaybolmasın.
    const hammadde = products.rows.filter(r => r.type === 'Hammadde')
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'tr'));
    if (row?.materialCodeId && !hammadde.some(r => r.id === row.materialCodeId)) {
      const cur = products.byId.get(row.materialCodeId);
      if (cur) hammadde.unshift(cur);
    }
    const materialFk = new FkSelect({ source: async () => ({ rows: hammadde, total: hammadde.length }), rows: hammadde, value: row?.materialCodeId ?? null, placeholder: t('pr.selectMaterial') });
    const orderFk = new FkSelect({ source: orders.source, rows: orders.rows, value: row?.orderId ?? null, placeholder: t('pr.selectOrderOpt') });

    // Malzeme Adı (metin) + Birim (select) — kod seçilince otomatik dolar; ayrı editör
    // (component) olduklarından materialFk.onChange içinden setValue ile yazılabilir.
    const nameComp = textComponent(t('pr.materialNamePlaceholder'));
    const unitComp = selectComponent(UNIT_OPTIONS);

    openDrawer({
      title: () => t(editing ? 'pr.editTitle' : 'pr.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : { unit: '' },
      fields: [
        { name: 'materialCodeId', label: () => t('pr.materialField'), type: 'fk', fk: materialFk, required: true,
          help: () => t('pr.materialHelp'),
          // Kod seçilince ad + birim otomatik dolar (elle değiştirilebilir).
          onChange: (id) => {
            const p = id ? products.byId.get(id) : null;
            if (!p) return;
            nameComp.setValue(p.name || '');
            unitComp.setValue(p.unit || '');
          } },
        { name: 'materialDescription', label: () => t('pr.materialName'), type: 'component', component: nameComp },
        { name: 'quantity', label: () => t('field.quantity'), type: 'number', step: 'any', required: true },
        { name: 'unit', label: () => t('field.unit'), type: 'component', component: unitComp },
        { name: 'supplier', label: () => t('field.supplier'), type: 'text' },
        { name: 'requestDate', label: () => t('field.requestDate'), type: 'date' },
        { name: 'expectedDate', label: () => t('field.expectedDate'), type: 'date' },
        { name: 'orderId', label: () => t('pr.linkedOrder'), type: 'fk', fk: orderFk },
        { name: 'note', label: () => t('field.note'), type: 'textarea' }
      ],
      onSubmit: async (v) => (editing ? await api.update(row.id, v) : await api.create(v)).data,
      onSaved: async (saved) => { toast(t('toast.saved'), 'success'); await table.reload(); table.flash(saved.id); },
      onClose: () => table.markActive(null)
    });
  }

  // Bu istek için giriş: tarih bugün, miktar = kalan (istenen − gelen). Kayıt Satınalma
  // Girişleri'ne düşer (purchase-receipts); liste yenilenince Gelen/Son Geliş/Durum güncellenir.
  function openReceipt(row) {
    table.markActive(row.id);
    const istenen = Number(row.quantity) || 0, n = gelen(row), kalan = Math.max(0, istenen - n);
    const d = new Date();
    const bugun = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const ad = [matCode(row), row.materialDescription].filter(Boolean).join(' — ');
    const duz = (x) => fmtNum(x) + (row.unit ? ' ' + row.unit : '');   // section başlığı kendisi kaçışlar
    openDrawer({
      title: () => t('pr.receiveTitle', { name: ad }),
      submitLabel: () => t('prc.new'),
      values: { date: bugun, quantity: kalan > 0 ? kalan : '', note: '' },
      fields: [
        { name: 'info', label: () => t('pr.receiveInfo', {
            req: duz(istenen), got: duz(n), left: duz(kalan),
            st: t('pr.st.' + durum(row)), sup: row.supplier || '—' }), type: 'section' },
        { name: 'date', label: () => t('field.date'), type: 'date', required: true },
        { name: 'quantity', label: () => t('pr.receiveQty', { unit: row.unit || '' }), type: 'number', step: 'any', required: true,
          help: () => durum(row) === 'closed' ? t('pr.receiveClosedHelp') : '' },
        { name: 'note', label: () => t('field.note'), type: 'textarea' },
      ],
      onSubmit: async (v) => {
        const q = Number(v.quantity);
        if (!(String(v.quantity ?? '').trim() !== '' && q > 0)) throw new ValidationError('', { quantity: t('pr.receiveQtyErr') });
        return (await resource('purchase-receipts').create({ purchaseRequestId: row.id, date: v.date, quantity: q, note: v.note || '' })).data;
      },
      onSaved: async () => { toast(t('prc.saved'), 'success'); await table.reload(); table.flash(row.id); },
      onClose: () => table.markActive(null),
    });
  }

  async function remove(row) {
    const ok = await confirmDialog({
      title: t('pr.deleteTitle'),
      body: t('pr.deleteBody', { name: row.materialCodeId ? matCode(row) : (row.materialDescription || t('common.notSelected')) }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try { await api.remove(row.id); toast(t('toast.deleted'), 'success'); await table.reload(); }
    catch (err) { toast(err.message, 'danger'); }
  }
}

// 1500 → "1.500", 12.5 → "12,5" (tr) — miktar gösterimi
function fmtNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString('tr-TR', { maximumFractionDigits: 3 }) : String(n);
}

// --- drawer için basit özel editörler ({ el, getValue, setValue, onChange }) ---
// Malzeme Adı: kod seçilince otomatik dolan ama elle düzenlenebilir metin.
function textComponent(placeholder = '') {
  const inp = document.createElement('input');
  inp.className = 'input'; inp.type = 'text';
  if (placeholder) inp.placeholder = placeholder;
  let cb = null;
  inp.addEventListener('input', () => cb && cb());
  return {
    el: inp,
    getValue: () => inp.value.trim(),
    setValue: (v) => { inp.value = v ?? ''; },
    onChange: (f) => { cb = f; },
  };
}
// Birim: kod seçilince otomatik dolan açılır liste. Değer listede yoksa (eski veri) eklenir.
function selectComponent(options) {
  const sel = document.createElement('select');
  sel.className = 'input';
  for (const o of options) { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; sel.appendChild(op); }
  let cb = null;
  sel.addEventListener('change', () => cb && cb());
  return {
    el: sel,
    getValue: () => sel.value,
    setValue: (v) => {
      const val = v ?? '';
      if (val !== '' && !options.some(o => String(o.value) === String(val)) && ![...sel.options].some(o => o.value === String(val))) {
        const op = document.createElement('option'); op.value = String(val); op.textContent = String(val); sel.appendChild(op);
      }
      sel.value = String(val);
    },
    onChange: (f) => { cb = f; },
  };
}
