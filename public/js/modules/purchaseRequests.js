// Satın Alma İstekleri — yeni tasarım (docs/yeni-tasarim-brief.md ekran 18).
//
// Liste: başlık + "+ Yeni İstek", süreç şeridi (1), 4 sayaç = filtre (Tümü, Bekleniyor, Gecikti,
// Geldi), gecikme uyarısı, arama, tablo (Malzeme · Miktar · Tedarikçi · İstendi · Beklenen ·
// Durum · ⋯), telefonda kart; boş ve hata durumları. Satıra tıklayınca ayrıntı sayfası.
// Ayrıntı (#purchase-requests?id=…): gösterge şeridi (İstenen, Gelen, Kalan, Giriş kalite),
// kalan/gecikme uyarısı, Girişler (dilimli çubuk + tablo; giriş düzenle/sil), "+ Bu istek için
// giriş kaydet". "İsteği kapat" YOK (migration ister; Oytun 21.12.2026: şimdilik eklenmiyor).
//
// Hesaplar değişmedi (v1 satinalmaDurum): hiç giriş yok → Bekleniyor; gelen < istenen → Kısmen
// geldi; gelen ≥ istenen → Geldi. Gecikti = tamamı gelmemiş ve beklenen tarih geçmiş (tarih
// karşılaştırması bugünkü gibi toISOString ile). Giriş kalite: girişi kapsayan ilk kalite kaydı
// (stokModel ile aynı eşleme; bir kayıt birden çok girişi kapsayabilir).
//
// Malzeme/ürün kodu listeden seçilir (material_code_id FK, YALNIZ tip='Hammadde', alfabetik).
// Kod seçilince Malzeme Adı ve Birim otomatik dolar; ikisi de elle değiştirilebilir (referans
// satinalmaKoduSecildi). Serbest metin malzeme adı material_description (migration 044).

import { resource, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { FkSelect } from '../core/fkselect.js';
import { toast } from '../core/toast.js';
import { confirmDialog, errorState, emptyState, esc } from '../core/states.js';
import { loadLookup, UNIT_OPTIONS } from '../core/lookups.js';
import { t, bindLang } from '../core/i18n.js';
import { fmtDateTR } from '../core/format.js';
import { kpiStrip } from '../core/report.js';
import { pageHead, flowStrip, counterFilter, howBox, rowMenu, mobileCards, alertRow } from '../core/ui.js';
import { icon } from '../core/icons.js';

const api = resource('purchase-requests');
const recApi = resource('purchase-receipts');
const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const DAY_MS = 86400000;
// Seçili sayaç + "malzemesi seçilmemiş" süzgeci oturum boyu korunur.
const PR = { filter: 'all', noMat: false };
// Durum → [anahtar, rozet sınıfı]. 'late' = Gecikti (tamamı gelmemiş, tarih geçmiş).
const ST = { waiting: ['pr.st.waiting', 'neutral'], partial: ['pr.st.partial', 'warn'], closed: ['pr.st.closed', 'success'], late: ['pr.st.late', 'danger'] };
// Giriş kalite sonucu → rozet sınıfı. Kayıt yok = "Kontrol yok".
const QC_CLS = { 'Kabul': 'success', 'Şartlı Kabul': 'warn', 'Red': 'danger' };

export async function viewPurchaseRequests(container, params) {
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;
  const detailId = params?.id != null && params.id !== '' ? Number(params.id) : null;
  let products, orders;
  try {
    // orders lookup'ı products.label kullandığından SONRA.
    products = await loadLookup('product-codes', (p) => ({ id: p.id, code: p.code, name: p.name, type: p.type, unit: p.unit }));
    orders = await loadLookup('orders', (o) => ({ id: o.id, code: o.orderNo, name: products.label(o.productCodeId) }));
  } catch (err) { container.innerHTML = ''; container.appendChild(errorState({ message: err.message, err, onRetry: () => viewPurchaseRequests(container, params) })); return; }

  let rows = [];
  let receiptsByReq = new Map();
  let inspByReceipt = null;   // null = kalite kayıtları okunamadı (sütun "—")
  let loadErr = null;
  let search = '';
  const today = new Date();
  // Bugünkü kural: beklenen tarih ISO dizgesiyle karşılaştırılır (toISOString, UTC).
  const bugun = today.toISOString().slice(0, 10);

  // ---------------------------------------------------------------- veri
  async function reload() {
    try {
      const [r, rec, ins] = await Promise.all([
        api.listAll(),
        recApi.listAll(),
        resource('incoming-inspections').listAll().then(x => x.data, () => null),
      ]);
      rows = r.data;
      receiptsByReq = new Map();
      for (const g of rec.data) {
        if (!receiptsByReq.has(g.purchaseRequestId)) receiptsByReq.set(g.purchaseRequestId, []);
        receiptsByReq.get(g.purchaseRequestId).push(g);
      }
      inspByReceipt = ins ? mapInspections(ins) : null;
      loadErr = null;
    } catch (err) { loadErr = err; }
    render();
  }

  // Giriş → ilk kapsayan kalite kaydı (stokModel ile aynı: referans .find). n = kaydın kapsadığı giriş sayısı.
  function mapInspections(list) {
    const m = new Map();
    for (const i of list) {
      const ids = (i.purchaseReceiptIds && i.purchaseReceiptIds.length) ? i.purchaseReceiptIds
        : (i.purchaseReceiptId != null ? [i.purchaseReceiptId] : []);
      for (const rid of ids) if (!m.has(rid)) m.set(rid, { ins: i, n: ids.length });
    }
    return m;
  }

  // ---------------------------------------------------------------- kurallar (değişmedi)
  const girisler = (r) => receiptsByReq.get(r.id) || [];
  const gelen = (r) => girisler(r).reduce((s, g) => s + (Number(g.quantity) || 0), 0);
  const sonGelis = (r) => girisler(r).map(g => g.date).filter(Boolean).sort().pop() || null;
  function durum(r) {
    const n = gelen(r);
    if (n <= 0) return 'waiting';
    return n < (Number(r.quantity) || 0) ? 'partial' : 'closed';
  }
  const gecikti = (r) => durum(r) !== 'closed' && !!r.expectedDate && r.expectedDate < bugun;
  // Sayaç türü: geldi / gecikti / bekleniyor (Kısmen geldi, tarihine göre ikisinden birinde).
  const kindOf = (r) => durum(r) === 'closed' ? 'closed' : gecikti(r) ? 'late' : 'waiting';
  const pctOf = (r) => { const q = Number(r.quantity) || 0; return q > 0 ? Math.round(gelen(r) / q * 100) : null; };
  // Sıra: açık istekler önce (beklenen tarihe göre, en yakın üstte), kapananlar sonda (son geliş yeni → eski).
  const sirala = (list) => list.slice().sort((a, b) => {
    const ka = durum(a) === 'closed', kb = durum(b) === 'closed';
    if (ka !== kb) return ka ? 1 : -1;
    if (ka) return String(sonGelis(b) || '').localeCompare(String(sonGelis(a) || ''));
    return String(a.expectedDate || '9999').localeCompare(String(b.expectedDate || '9999'));
  });

  // ---------------------------------------------------------------- biçim
  const dash = () => t('common.dash');
  const byId = (id) => rows.find(r => r.id === Number(id));
  const matCode = (r) => products.byId.get(r.materialCodeId)?.code || ('#' + r.materialCodeId);
  const matName = (r) => r.materialDescription || products.byId.get(r.materialCodeId)?.name || '';
  const qty = (n, r) => fmtNum(n) + (r.unit ? ' ' + r.unit : '');
  const date = (iso) => iso ? fmtDateTR(iso) : dash();
  const shortDate = (iso) => { const s = fmtDateTR(iso); return iso.slice(0, 4) === String(today.getFullYear()) ? s.slice(0, 5) : s; };
  function daysSince(iso) {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    const a = new Date(y, m - 1, d), b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((b - a) / DAY_MS);
  }
  function sub(html, cls = '') { return html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : ''; }
  function matHtml(r) {
    if (!r.materialCodeId) return `<span class="cell-empty">${esc(t('common.notSelected'))}</span>` + sub(esc(r.materialDescription || ''));
    return `<span class="mono pr-code">${esc(matCode(r))}</span>` + sub(esc(matName(r)));
  }
  // Durum rozeti + alt satır: Gecikti "%x geldi · n gün", Kısmen geldi "%x", Geldi "18.11 · tamamı".
  function statusHtml(r) {
    const k = kindOf(r), d = durum(r);
    const [key, cls] = k === 'late' ? ST.late : ST[d];
    let line = '', lcls = '';
    if (k === 'late') {
      line = [d === 'partial' ? t('pr.pctGot', { pct: pctOf(r) ?? 0 }) : '', t('pr.daysN', { n: daysSince(r.expectedDate) })].filter(Boolean).join(' · ');
      lcls = 'r-da';
    } else if (d === 'partial') line = pctOf(r) != null ? t('pr.pctGot', { pct: pctOf(r) }) : '';
    else if (d === 'closed') line = [sonGelis(r) ? shortDate(sonGelis(r)) : '', t('pr.all')].filter(Boolean).join(' · ');
    return `<span class="status-badge ${cls}">${esc(t(key))}</span>` + sub(esc(line), lcls);
  }
  function expHtml(r) {
    if (!r.expectedDate) return `<span class="mono text-muted">${esc(dash())}</span>`;
    return `<span class="mono${gecikti(r) ? ' r-da' : ''}">${esc(fmtDateTR(r.expectedDate))}</span>`;
  }
  // Giriş kalite rozeti (girişin kalite kaydı) + ortak rapor notu.
  function qcOf(g) {
    if (!inspByReceipt) return null;
    const hit = inspByReceipt.get(g.id);
    if (!hit) return { label: t('pr.qcNone'), cls: 'neutral', none: true };
    const v = hit.ins.overallResult;
    if (!v) return { label: t('pr.qcPending'), cls: 'neutral', n: hit.n, ins: hit.ins };
    const k = 'qc.' + v, s = t(k);
    return { label: s === k ? v : s, cls: QC_CLS[v] || 'neutral', n: hit.n, ins: hit.ins, v };
  }
  function qcHtml(g) {
    const q = qcOf(g);
    if (!q) return `<span class="text-muted">${esc(dash())}</span>`;
    return `<span class="status-badge ${q.cls}">${esc(q.label)}</span>` + (q.n > 1 ? sub(esc(t('pr.qcShared', { n: q.n }))) : '');
  }

  function openDetail(r) { location.hash = `#purchase-requests?id=${r.id}`; }
  function menuItems(r, inDetail = false) {
    return [
      inDetail ? null : { label: t('ss.openDetail'), onClick: () => openDetail(r) },
      canWrite ? { label: t('prc.new'), onClick: () => openReceipt(r) } : null,
      canWrite ? { label: t('action.edit'), onClick: () => openForm(r) } : null,
      canWrite ? { label: t('action.delete'), danger: true, onClick: () => remove(r) } : null,
    ].filter(Boolean);
  }
  function flash(id) {
    const n = container.querySelector(`tr[data-id="${id}"]`);
    if (n) { n.classList.remove('row-flash'); void n.offsetWidth; n.classList.add('row-flash'); }
  }
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  // ---------------------------------------------------------------- çizim
  function render() {
    if (loadErr) {
      container.innerHTML = '';
      container.appendChild(pageHead({ title: t('menu.purchase-requests'), desc: t('pr.desc') }));
      container.appendChild(errorState({ title: t('pr.loadErr'), message: loadErr.message, err: loadErr, onRetry: () => reload() }));
      return;
    }
    if (detailId != null) renderDetail(); else renderList();
  }

  function newButton() {
    const b = el('button', 'btn btn-primary', esc(t('pr.new')));
    b.type = 'button';
    b.id = 'pr-new';
    if (!canWrite) { b.disabled = true; b.title = t('common.readonlyHint'); }
    else b.addEventListener('click', () => openForm(null));
    return b;
  }

  function baseRows() { return PR.noMat ? rows.filter(r => !r.materialCodeId) : rows; }
  function searched(list) {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return list;
    return list.filter(r => [r.materialCodeId ? matCode(r) : '', products.byId.get(r.materialCodeId)?.name,
      r.materialDescription, r.supplier].filter(Boolean).join(' ').toLocaleLowerCase('tr').includes(q));
  }
  function visible() {
    const list = searched(baseRows());
    return sirala(PR.filter === 'all' ? list : list.filter(r => kindOf(r) === PR.filter));
  }

  function renderList() {
    container.innerHTML = '';
    container.appendChild(pageHead({ title: t('menu.purchase-requests'), desc: t('pr.desc'), actions: [newButton()] }));
    container.appendChild(flowStrip('purchasing', { current: 1, hint: esc(t('pr.flowHint')) }));
    if (!rows.length) {
      container.appendChild(emptyState({ title: t('pr.emptyT'), message: t('pr.emptyB'),
        actionLabel: canWrite ? t('pr.new') : '', onAction: canWrite ? () => openForm(null) : null }));
      container.appendChild(howBox([listHow1(), esc(t('pr.how2'))], { title: t('pr.howTitle') }));
      return;
    }
    const base = baseRows();
    const cnt = (k) => base.filter(r => kindOf(r) === k).length;
    container.appendChild(counterFilter({
      items: [
        { id: 'all', n: base.length, label: t('pr.cAll') },
        { id: 'waiting', n: cnt('waiting'), label: t('pr.st.waiting'), desc: t('pr.cWaitD') },
        { id: 'late', n: cnt('late'), label: t('pr.st.late'), desc: t('pr.cLateD'), tone: 'da' },
        { id: 'closed', n: cnt('closed'), label: t('pr.st.closed'), desc: t('pr.cDoneD'), tone: 'ok' },
      ],
      active: PR.filter,
      onChange: (id) => { PR.filter = id; renderList(); },
    }));

    // Gecikme uyarısı — en eski gecikmiş istek; tedarikçi ve tarih tekse onlar yazılır.
    const late = rows.filter(r => kindOf(r) === 'late');
    if (late.length && PR.filter !== 'closed') {
      const oldest = late.slice().sort((a, b) => a.expectedDate.localeCompare(b.expectedDate))[0];
      const sups = [...new Set(late.map(r => r.supplier || ''))];
      const who = [sups.length === 1 && sups[0] ? sups[0] : '', fmtDateTR(oldest.expectedDate)].filter(Boolean).join(' · ');
      container.appendChild(alertRow({ tone: 'da',
        html: `<b>${esc(t('pr.lateT', { n: late.length }))}</b> ${esc(t('pr.lateB', { days: daysSince(oldest.expectedDate), who }))} ` +
          `${esc(t('pr.lateSee'))} <a href="#stok">${esc(t('menu.stok'))}</a>`,
        action: PR.filter === 'late' ? null : { label: t('pr.lateShow'), onClick: () => { PR.filter = 'late'; renderList(); } } }));
    }
    // ETL'de koda çözülemeyen (malzemesi seçilmemiş) istekler — bugünkü işaret, süzgeçle.
    const noMat = rows.filter(r => !r.materialCodeId).length;
    if (noMat) {
      container.appendChild(alertRow({ tone: 'wa', html: esc(t('pr.noMaterialCount', { n: noMat })),
        action: { label: PR.noMat ? t('pr.noMatAll') : t('pr.noMatShow'), onClick: () => { PR.noMat = !PR.noMat; renderList(); } } }));
    }

    const tools = el('div', 'toolbar ss-tools');
    tools.innerHTML = `
      <div class="search"><input class="input" type="search" id="pr-search" placeholder="${esc(t('pr.searchPh'))}" aria-label="${esc(t('pr.searchPh'))}" value="${esc(search)}"></div>
      <span class="ur-sp"></span><span class="ss-sum" id="pr-sum"></span>`;
    container.appendChild(tools);
    container.appendChild(el('div', '', null)).id = 'pr-list';
    container.appendChild(howBox([listHow1(), esc(t('pr.how2'))], { title: t('pr.howTitle') }));
    const inp = tools.querySelector('#pr-search');
    inp.addEventListener('input', () => { search = inp.value; paintList(); });
    paintList();
  }
  function listHow1() {
    return `${esc(t('pr.how1a'))} <a href="#purchase-receipts">${esc(t('menu.purchase-receipts'))}</a> ${esc(t('pr.how1b'))}`;
  }

  function paintList() {
    const list = visible();
    const parts = [PR.filter === 'all' ? '' : t(PR.filter === 'late' ? ST.late[0] : ST[PR.filter][0]),
      search.trim() ? `“${search.trim()}”` : '', t('pr.sumN', { n: list.length })].filter(Boolean);
    container.querySelector('#pr-sum').textContent = parts.join(' · ');
    const host = container.querySelector('#pr-list');
    host.innerHTML = '';
    if (!list.length) { host.appendChild(emptyFiltered()); return; }

    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table pr-t">
      <thead><tr>
        <th scope="col">${esc(t('field.material'))}</th><th scope="col" class="num">${esc(t('field.quantity'))}</th>
        <th scope="col">${esc(t('field.supplier'))}</th><th scope="col">${esc(t('pr.cReq'))}</th>
        <th scope="col">${esc(t('pr.cExp'))}</th><th scope="col">${esc(t('pr.status'))}</th>
        <th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>
      </tr></thead>
      <tbody>${list.map(r => `<tr data-id="${r.id}" class="row-click${r.materialCodeId ? '' : ' row-warn'}">
        <td>${matHtml(r)}</td>
        <td class="num mono">${r.quantity == null ? esc(dash()) : esc(qty(r.quantity, r))}</td>
        <td>${esc(r.supplier || dash())}</td>
        <td class="mono">${esc(date(r.requestDate))}</td>
        <td>${expHtml(r)}</td>
        <td>${statusHtml(r)}</td>
        <td class="actions"></td></tr>`).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-id]').forEach(tr => {
      const r = byId(tr.dataset.id);
      tr.querySelector('.actions').appendChild(rowMenu(menuItems(r), { label: t('pr.menuAria', { name: r.materialCodeId ? matCode(r) : '#' + r.id }) }));
      tr.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, [data-hk], .actions')) return;
        if (String(window.getSelection?.() || '')) return;   // metin seçiliyorsa açma
        openDetail(r);
      });
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(list, {
      rowId: (r) => r.id,
      title: (r) => r.materialCodeId ? `<span class="mono">${esc(matCode(r))}</span>` : esc(t('common.notSelected')),
      sub: (r) => esc(matName(r)),
      aside: (r) => statusHtml(r),
      fields: [
        { label: () => t('field.quantity'), html: (r) => `<span class="mono">${r.quantity == null ? esc(dash()) : esc(qty(r.quantity, r))}</span>` },
        { label: () => t('pr.cExp'), html: (r) => expHtml(r) },
        { label: () => t('field.supplier'), html: (r) => esc(r.supplier || dash()), wide: true },
      ],
      menu: (r) => menuItems(r),
      onOpen: (r) => openDetail(r),
    }));
    host.appendChild(box);
  }

  // Süzgeç/arama boş: neye göre boş olduğu + tüm isteklerdeki sonuç sayısı + genişletme.
  function emptyFiltered() {
    const q = search.trim();
    const kindLbl = PR.filter === 'all' ? '' : t(PR.filter === 'late' ? ST.late[0] : ST[PR.filter][0]);
    const adj = PR.filter === 'all' ? '' : t('pr.kAdj.' + PR.filter);
    const title = q && adj ? t('pr.emptyQK', { q, k: adj }) : q ? t('pr.emptyQ', { q }) : t('pr.emptyK', { k: adj });
    const allN = searched(baseRows()).length;
    const actions = [];
    if (PR.filter !== 'all') actions.push({ label: t('pr.showAll'), primary: true, onClick: () => { PR.filter = 'all'; renderList(); } });
    if (q) actions.push({ label: t('pr.clearSearch'), onClick: () => { search = ''; renderList(); } });
    return emptyState({ title, message: PR.filter !== 'all' && q ? t('pr.emptyHint', { k: kindLbl, n: allN }) : '', actions });
  }

  // ---------------------------------------------------------------- ayrıntı
  function renderDetail() {
    container.innerHTML = '';
    const back = el('a', 'dt-back', `${icon('prev', 14)}<span>${esc(t('menu.purchase-requests'))}</span>`);
    back.href = '#purchase-requests';
    container.appendChild(back);
    const r = byId(detailId);
    if (!r) { container.appendChild(emptyState({ title: t('pr.dNotFound') })); return; }

    const recs = girisler(r).slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.id - b.id);
    const istenen = Number(r.quantity) || 0, n = gelen(r), kalan = Math.max(0, istenen - n);
    const d = durum(r), k = kindOf(r), pct = pctOf(r);

    // Başlık: durum rozeti + #no, "KOD · ad", tedarikçi · bağlı sipariş
    const head = el('div', 'module-head page-head dt-head');
    const left = el('div', 'page-head-text');
    const [sKey, sCls] = k === 'late' ? ST.late : ST[d];
    left.appendChild(el('div', 'dt-chips',
      `<span class="status-badge ${sCls}">${esc(t(sKey))}</span>` +
      (k === 'late' && d === 'partial' ? `<span class="status-badge warn">${esc(t('pr.st.partial'))}</span>` : '') +
      `<span class="mono text-muted pr-no">#${r.id}</span>`));
    left.appendChild(el('h2', 'dt-h', r.materialCodeId
      ? `<span class="mono">${esc(matCode(r))}</span>${matName(r) ? ' · ' + esc(matName(r)) : ''}`
      : esc(matName(r) || t('common.notSelected'))));
    const ord = r.orderId ? orders.byId.get(r.orderId) : null;
    const desc = [r.supplier ? t('pr.supplierOf', { s: r.supplier }) : '', ord ? t('pr.forOrder', { no: ord.code || '#' + r.orderId }) : ''].filter(Boolean).join(' · ');
    if (desc) left.appendChild(el('p', 'page-desc', esc(desc)));
    head.appendChild(left);
    const acts = el('div', 'page-acts');
    if (canWrite) {
      acts.appendChild(rowMenu(menuItems(r, true).filter(i => i.label !== t('prc.new')), { label: t('pr.menuAria', { name: '#' + r.id }) }));
      const rb = el('button', 'btn btn-primary', esc(t('pr.receiveFor')));
      rb.type = 'button';
      rb.addEventListener('click', () => openReceipt(r));
      acts.appendChild(rb);
      head.appendChild(acts);
    }
    container.appendChild(head);
    container.appendChild(flowStrip('purchasing', { current: 1, hint: esc(t('pr.dFlowHint', { n: recs.length })) }));

    // Gösterge şeridi
    const last = sonGelis(r);
    const qc = qcSummary(recs);
    const strip = el('div', '', kpiStrip([
      { label: t('pr.requested'), value: qty(istenen, r),
        detail: [r.requestDate ? t('pr.reqOn', { date: fmtDateTR(r.requestDate) }) : '', r.expectedDate ? t('pr.expOn', { date: fmtDateTR(r.expectedDate) }) : ''].filter(Boolean).join(' · ') },
      { label: t('pr.received'), value: qty(n, r),
        detail: recs.length ? [t('pr.withN', { n: recs.length }), pct != null ? '%' + pct : ''].filter(Boolean).join(' · ') : t('pr.noReceipts') },
      { label: t('pr.left'), value: qty(kalan, r), tone: d === 'closed' ? 'ok' : kalan > 0 && n > 0 ? 'wa' : '',
        detail: last ? t('pr.lastOn', { date: fmtDateTR(last), n: daysSince(last) }) : '' },
      { label: t('pr.qc'), value: qc.value, tone: qc.tone, detail: qc.detail },
    ]));
    container.appendChild(strip.firstElementChild);

    // Kalan / gecikme uyarısı ("İsteği kapat" yok)
    if (d === 'partial') {
      container.appendChild(alertRow({ tone: 'wa',
        html: `<b>${esc(t('pr.leftT', { q: qty(kalan, r) }))}</b> ${esc(last ? t('pr.leftB', { n: daysSince(last) }) : '')} ${esc(t('pr.askDate'))}` }));
    } else if (k === 'late') {
      container.appendChild(alertRow({ tone: 'da',
        html: `<b>${esc(t('pr.noneT'))}</b> ${esc(t('pr.noneB', { date: fmtDateTR(r.expectedDate), n: daysSince(r.expectedDate) }))} ${esc(t('pr.askDate'))}` }));
    }

    container.appendChild(receiptsPanel(r, recs, istenen, kalan));
    if (r.note) {
      const pn = el('section', 'dt-pn');
      pn.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('field.note'))}</h3></div><div class="dt-pn-b pr-note">${esc(r.note)}</div>`;
      container.appendChild(pn);
    }
    container.appendChild(howBox([
      `${esc(t('pr.dHow1a'))} <b>${esc(t('pr.st.waiting'))}</b> ${esc(t('pr.dHow1b'))} <b>${esc(t('pr.st.late'))}</b>${esc(t('pr.dHow1c'))} <b>${esc(t('pr.st.partial'))}</b>${esc(t('pr.dHow1d'))} <b>${esc(t('pr.st.closed'))}</b>.`,
      esc(t('pr.dHow2')),
    ], { title: t('pr.dHowTitle') }));
  }

  // Giriş kalite özeti: kontrol edilmeyen varsa "Kontrol yok"; en kötü sonuç (Red > Şartlı > Kabul).
  function qcSummary(recs) {
    if (!recs.length || !inspByReceipt) return { value: dash(), tone: '', detail: '' };
    const qs = recs.map(qcOf);
    const checked = qs.filter(q => !q.none);
    if (!checked.length) return { value: t('pr.qcNone'), tone: '', detail: t('pr.qcCount', { c: 0, n: recs.length }) };
    const worst = checked.find(q => q.v === 'Red') || checked.find(q => q.v === 'Şartlı Kabul') || checked.find(q => q.v === 'Kabul') || checked[0];
    const tone = worst.v === 'Red' ? 'da' : worst.v === 'Şartlı Kabul' ? 'wa' : worst.v === 'Kabul' ? 'ok' : '';
    const one = checked.length === recs.length && recs.length > 1 && new Set(checked.map(q => q.ins.id)).size === 1;
    return { value: worst.label, tone, detail: one ? t('pr.qcOne', { n: recs.length }) : t('pr.qcCount', { c: checked.length, n: recs.length }) };
  }

  function receiptsPanel(r, recs, istenen, kalan) {
    const pn = el('section', 'dt-pn');
    const head = `<div class="dt-pn-h"><h3>${esc(t('pr.recTitle'))}</h3><span class="text-muted">${esc(t('pr.recSub'))}</span></div>`;
    if (!recs.length) { pn.innerHTML = head + `<div class="dt-pn-b text-muted">${esc(t('pr.noReceipts'))}</div>`; return pn; }
    // Dilimli çubuk: her giriş istenenin payı kadar; kalan gri. Toplam istenen aşılırsa ölçek toplam.
    const sum = recs.reduce((s, g) => s + (Number(g.quantity) || 0), 0);
    const scale = Math.max(istenen, sum) || 1;
    const segs = recs.map(g => `<i style="width:${((Number(g.quantity) || 0) / scale * 100).toFixed(2)}%"></i>`).join('') +
      (kalan > 0 ? `<i class="k" style="width:${(kalan / scale * 100).toFixed(2)}%"></i>` : '');
    const legend = recs.map((g, i) => `<span><span class="mono">${i + 1}.</span> ${esc(qty(g.quantity, r))}</span>`).join('') +
      (kalan > 0 ? `<span class="text-muted">${esc(t('pr.leftLc', { q: qty(kalan, r) }))}</span>` : '');
    let run = 0;
    const withTotal = recs.map((g, i) => { run += Number(g.quantity) || 0; return { g, i: i + 1, tot: run }; }).reverse();
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap pr-rec-wrap');
    wrap.innerHTML = `<table class="table pr-rt">
      <thead><tr><th scope="col">${esc(t('pr.recNo'))}</th><th scope="col">${esc(t('field.date'))}</th>
        <th scope="col" class="num">${esc(t('pr.received'))}</th><th scope="col" class="num">${esc(t('pr.runTotal'))}</th>
        <th scope="col">${esc(t('pr.qc'))}</th><th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th></tr></thead>
      <tbody>${withTotal.map(({ g, i, tot }, j) => `<tr data-rid="${g.id}">
        <td class="pr-b">${esc(t('pr.recN', { n: i }))}</td><td class="mono">${esc(date(g.date))}</td>
        <td class="num mono">${esc(qty(g.quantity, r))}</td><td class="num mono${j === 0 ? ' pr-b' : ''}">${esc(qty(tot, r))}</td>
        <td>${qcHtml(g)}</td><td class="actions"></td></tr>`).join('')}</tbody></table>`;
    if (canWrite) wrap.querySelectorAll('tr[data-rid]').forEach(tr => {
      const g = recs.find(x => x.id === Number(tr.dataset.rid));
      tr.querySelector('.actions').appendChild(rowMenu(recMenu(r, g), { label: t('pr.recN', { n: recs.indexOf(g) + 1 }) }));
    });
    box.appendChild(wrap);
    box.appendChild(mobileCards(withTotal, {
      rowId: (x) => x.g.id,
      title: (x) => esc(t('pr.recN', { n: x.i })),
      sub: (x) => `<span class="mono">${esc(date(x.g.date))}</span>`,
      aside: (x) => qcHtml(x.g),
      fields: [
        { label: () => t('pr.received'), html: (x) => `<span class="mono">${esc(qty(x.g.quantity, r))}</span>` },
        { label: () => t('pr.runTotal'), html: (x) => `<span class="mono">${esc(qty(x.tot, r))}</span>` },
      ],
      menu: canWrite ? (x) => recMenu(r, x.g) : null,
    }));
    pn.innerHTML = head + `<div class="dt-pn-b"><div class="pr-seg" role="img" aria-label="${esc(t('pr.segAria', { got: qty(sum, r), req: qty(istenen, r) }))}">${segs}</div><div class="pr-lg">${legend}</div></div>`;
    pn.appendChild(box);
    return pn;
  }
  function recMenu(r, g) {
    return [
      { label: t('action.edit'), onClick: () => editReceipt(r, g) },
      { label: t('action.delete'), danger: true, onClick: () => removeReceipt(g) },
    ];
  }

  // ---------------------------------------------------------------- formlar
  function openForm(row) {
    const editing = !!row;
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

    // Malzeme Adı (metin) + Birim (select) — kod seçilince otomatik dolar.
    const nameComp = textComponent(t('pr.materialNamePlaceholder'));
    const unitComp = selectComponent(UNIT_OPTIONS);

    openDrawer({
      title: () => t(editing ? 'pr.editTitle' : 'pr.newTitle'),
      submitLabel: () => t(editing ? 'action.update' : 'action.add'),
      values: editing ? { ...row } : { unit: '' },
      fields: [
        { name: 'materialCodeId', label: () => t('pr.materialField'), type: 'fk', fk: materialFk, required: true,
          help: () => t('pr.materialHelp'),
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
      onSaved: async (saved) => { toast(t('toast.saved'), 'success'); await reload(); flash(saved.id); },
    });
  }

  // Bu istek için giriş: tarih bugün, miktar = kalan (istenen − gelen). Kayıt Satın Alma
  // Girişleri'ne düşer (purchase-receipts); yeniden yüklenince Gelen/Durum güncellenir.
  function openReceipt(row) {
    const istenen = Number(row.quantity) || 0, n = gelen(row), kalan = Math.max(0, istenen - n);
    const d = new Date();
    const gun = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const ad = [row.materialCodeId ? matCode(row) : '', row.materialDescription].filter(Boolean).join(' — ');
    const duz = (x) => fmtNum(x) + (row.unit ? ' ' + row.unit : '');   // section başlığı kendisi kaçışlar
    openDrawer({
      title: () => t('pr.receiveTitle', { name: ad }),
      submitLabel: () => t('prc.new'),
      values: { date: gun, quantity: kalan > 0 ? kalan : '', note: '' },
      fields: [
        { name: 'info', label: () => t('pr.receiveInfo', {
            req: duz(istenen), got: duz(n), left: duz(kalan),
            st: t(kindOf(row) === 'late' ? ST.late[0] : ST[durum(row)][0]), sup: row.supplier || '—' }), type: 'section' },
        { name: 'date', label: () => t('field.date'), type: 'date', required: true },
        { name: 'quantity', label: () => t('pr.receiveQty', { unit: row.unit || '' }), type: 'number', step: 'any', required: true,
          help: () => durum(row) === 'closed' ? t('pr.receiveClosedHelp') : '' },
        { name: 'note', label: () => t('field.note'), type: 'textarea' },
      ],
      onSubmit: async (v) => {
        const q = Number(v.quantity);
        if (!(String(v.quantity ?? '').trim() !== '' && q > 0)) throw new ValidationError('', { quantity: t('pr.receiveQtyErr') });
        return (await recApi.create({ purchaseRequestId: row.id, date: v.date, quantity: q, note: v.note || '' })).data;
      },
      onSaved: async () => { toast(t('prc.saved'), 'success'); await reload(); flash(row.id); },
    });
  }

  // Girişi düzenle (ayrıntı sayfası): tarih, miktar, not. Bağlı istek değişmez.
  function editReceipt(row, g) {
    openDrawer({
      title: () => t('prc.editTitle'),
      submitLabel: () => t('action.update'),
      values: { date: g.date || '', quantity: g.quantity ?? '', note: g.note || '' },
      fields: [
        { name: 'date', label: () => t('field.date'), type: 'date', required: true },
        { name: 'quantity', label: () => t('pr.receiveQty', { unit: row.unit || '' }), type: 'number', step: 'any', required: true },
        { name: 'note', label: () => t('field.note'), type: 'textarea' },
      ],
      onSubmit: async (v) => {
        const q = Number(v.quantity);
        if (!(String(v.quantity ?? '').trim() !== '' && q > 0)) throw new ValidationError('', { quantity: t('pr.receiveQtyErr') });
        return (await recApi.update(g.id, { purchaseRequestId: row.id, date: v.date, quantity: q, note: v.note || '', updatedAt: g.updatedAt })).data;
      },
      onSaved: async () => { toast(t('prc.updated'), 'success'); await reload(); },
    });
  }

  async function removeReceipt(g) {
    const ok = await confirmDialog({ title: t('prc.deleteTitle'), body: t('prc.deleteBody'), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await recApi.remove(g.id); toast(t('prc.deleted'), 'success'); await reload(); }
    catch (err) { toast(err.message, 'danger'); }
  }

  async function remove(row) {
    const ok = await confirmDialog({
      title: t('pr.deleteTitle'),
      body: t('pr.deleteBody', { name: row.materialCodeId ? matCode(row) : (row.materialDescription || t('common.notSelected')) }),
      confirmLabel: t('action.delete'), danger: true
    });
    if (!ok) return;
    try {
      await api.remove(row.id);
      toast(t('toast.deleted'), 'success');
      if (detailId != null) location.hash = '#purchase-requests';
      else await reload();
    } catch (err) { toast(err.message, 'danger'); }
  }

  // Yardımcılar (const) tanımlandıktan sonra ilk çizim (TDZ).
  await reload();
  bindLang(container, render);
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
