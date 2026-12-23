// Yönetim Raporu — yeni tasarım (docs/yeni-tasarim-brief.md ekran 22; içerik: yonetim-raporu-brief).
//
// Adres: #yonetim-raporu?gun=YYYY-MM-DD&bolum=tum|uretim|siparis|hazir|stok|gonder[&goster=u,s,k]
// E-posta / WhatsApp linkleri doğrudan o günün raporuna gelir (session.js/login.html hedefi
// saklar); eski linkler çalışmaya devam eder: 'tum' (varsayılan) numaralı bölümleri alt alta,
// 'goster' alıcının seçtiği bölümleri süzer (u=üretim, s=sipariş, k=stok); uretim / siparis /
// hazir / stok yalnız o bölümü, gonder "Raporu gönder" sayfasını açar.
//
// Sayfa: başlık + Yazdır/PDF + Gönder, gün çubuğu (‹ tarih ›, gün durumu, alıcılar), "Günün
// özeti", 1 Günlük üretim (hedefin altında kalan üstte; satır açılınca iş emri ilerlemesi ve o
// günün kayıtları), 2 Sipariş ilerlemesi (yalnız dikkat isteyenler), 3 Stok (yalnız sorunlu).
//   Kararlar (Oytun, 21.12.2026): Sonuç rozeti ≥%90 yeşil · %70–89 sarı · <%70 kırmızı (özetteki
//   "sorun" = kırmızı); dikkat isteyen sipariş = teslimi geçmiş, üretimi bitip sevk edilmemiş,
//   iş emri açılmamış, teslimine 7 gün ya da daha az kalmış ve bitmemiş.
//
// HESAP DEĞİŞMEDİ: Günlük Üretim / Sipariş → BE özeti (GET management-report; e-postayla aynı
// rakam). Stok → core/stokModel.js, "gün sonu" = seçilen günün sonuna kadarki üretim, satın
// alma girişi ve sayım düzeltmeleri; sonuç sınıflaması Stok Durumu ile aynı (_stokSonuc.js).
// Gönder → e-posta (sunucudan, POST management-report), WhatsApp paylaş (wa.me, "Gönder"e
// kullanıcı basar), alıcı yönetimi, gönderim günlüğü — akış aynı.

import { resource, request, ApiError, ValidationError } from '../core/api.js';
import { openDrawer } from '../core/drawer.js';
import { toast } from '../core/toast.js';
import { errorState, esc, confirmDialog } from '../core/states.js';
import { t, bindLang, getLang } from '../core/i18n.js';
import { fmtTr, fmtDateTR } from '../core/format.js';
import { fmtISO, parseISO, addDays } from '../core/report.js';
import { formatPhone } from '../core/phone.js';
import { icon } from '../core/icons.js';
import { pageHead, summaryBox, howBox, rowMenu, mobileCards, progressBar, stageBar, stageOf } from '../core/ui.js';
import { loadStokData, createStokModel } from '../core/stokModel.js';
import { stokSonucu, yariSonucu, gecikmeGunu, gunFarki } from './_stokSonuc.js';
import { hk } from '../core/hesapKutusu.js';

const canWrite = (window.SESSION_ROLE ?? 'editor') === 'editor';
const BOLUMLER = ['tum', 'uretim', 'siparis', 'hazir', 'stok', 'gonder'];
const GOSTER = { u: 'uretim', s: 'siparis', k: 'stok' };
const recApi = resource('report-recipients');
const YAKIN_GUN = 7;   // "teslimine 7 gün ya da daha az kaldı" (karar 21.12.2026)

// Günlük % → rozet tonu (karar 21.12.2026): ≥90 yeşil, 70–89 sarı, <70 kırmızı.
function gunTon(p) { return p == null ? 'neutral' : p >= 90 ? 'success' : p >= 70 ? 'warn' : 'danger'; }
const TON_R = { success: 'r-ok', warn: 'r-wa', danger: 'r-da', neutral: '' };

export async function viewYonetimRaporu(container, params = {}) {
  const bugun = fmtISO(new Date());
  const gun = /^\d{4}-\d{2}-\d{2}$/.test(params.gun || '') ? params.gun : bugun;
  const bolum = BOLUMLER.includes(params.bolum) ? params.bolum : 'tum';
  const goster = String(params.goster || 'u,s,k').split(',').map(x => GOSTER[x.trim()]).filter(Boolean);
  const gorunen = bolum === 'tum' ? (goster.length ? goster : Object.values(GOSTER))
    : bolum === 'hazir' ? ['siparis'] : bolum === 'gonder' ? [] : [bolum];
  container.innerHTML = `<div class="loading">${t('common.loading')}</div>`;

  let ozet, meta, recipients = null, dispatches = [], people = [];
  let stok = null;
  async function loadSend() {
    [recipients, dispatches, people] = await Promise.all([
      recApi.listAll().then(x => x.data),
      request('/report-dispatches?limit=30').then(x => x.data),
      // Görev Takibi kişileri (ad, telefon, e-posta) — alıcı olarak tek tıkla eklenir.
      resource('task-people').listAll().then(x => x.data).catch(() => []),
    ]);
  }
  // Stok modeli: yalnız Stok bölümü görünüyorsa; "gün sonu" = o güne kadarki hareketler.
  async function loadStok() {
    const data = await loadStokData();
    const kadar = (d) => !d || String(d).slice(0, 10) <= gun;
    stok = createStokModel({
      ...data,
      production: data.production.filter(p => kadar(p.date)),
      receipts: data.receipts.filter(r => kadar(r.date)),
      adjustments: data.adjustments.filter(a => kadar(a.date)),
    });
  }
  try {
    const r = await request('/management-report?date=' + gun);
    ozet = r.data; meta = r.meta || {};
    if (bolum === 'gonder') await loadSend();
    else {
      // Alıcı özeti (gün çubuğu) — okunamazsa gösterilmez.
      recipients = await recApi.listAll().then(x => x.data, () => null);
      if (gorunen.includes('stok')) await loadStok();
    }
  } catch (err) {
    container.innerHTML = '';
    container.appendChild(errorState({ title: t('yr.loadErr'), message: err.message, err, onRetry: () => viewYonetimRaporu(container, params) }));
    return;
  }

  const gosterParam = bolum === 'tum' && params.goster ? `&goster=${encodeURIComponent(params.goster)}` : '';
  const hashOf = (g, b) => `#yonetim-raporu?gun=${g}&bolum=${b}${b === 'tum' ? gosterParam : ''}`;
  const git = (g, b) => { location.hash = hashOf(g, b); };
  const linkOf = (b, gs = '') => new URL(`index.html#yonetim-raporu?gun=${gun}&bolum=${b}${gs ? '&goster=' + gs : ''}`, meta.appUrl || location.href).href;

  // ---------------------------------------------------------------- ortak biçim
  const dash = () => `<span class="text-muted">${esc(t('common.dash'))}</span>`;
  const sub = (html, cls = '') => html ? `<span class="cell-sub${cls ? ' ' + cls : ''}">${html}</span>` : '';
  const num = (n) => esc(fmtTr(n));
  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function panel(no, titleKey, noteHtml) {
    const s = el('section', 'yr-pn');
    s.innerHTML = `<div class="yr-pn-h"><span class="yr-no" aria-hidden="true">${no}</span><h3>${esc(t(titleKey))}</h3>${noteHtml ? `<span class="text-muted yr-pn-n">${noteHtml}</span>` : ''}</div>`;
    return s;
  }
  // "… tümü {link}'nda" gibi cümlelerde bağlantıyı yerine koy.
  const linkTo = (key, href, label) => esc(t(key, { link: '\u0000' })).replace('\u0000', `<a href="${href}">${esc(label)}</a>`);

  // ---------------------------------------------------------------- üretim satırları
  // Duruş: o günün kayıtlarındaki başlangıç–bitiş dakikaları toplamı + ilk neden (yalnız gösterim).
  function durus(r) {
    let dk = 0, neden = '', var_ = false;
    for (const e of r.entries) {
      if (!e.dtStart) continue;
      var_ = true;
      if (!neden && e.reason) neden = e.reason;
      if (e.dtEnd) {
        const [a, b] = [e.dtStart, e.dtEnd].map(x => { const [h, m] = x.split(':').map(Number); return h * 60 + m; });
        if (b > a) dk += b - a;
      }
    }
    if (!var_) return '';
    const n = neden ? neden.toLocaleLowerCase(getLang() === 'en' ? 'en' : 'tr') : t('yr.dtWord');
    return dk ? t('yr.dtMin', { n: dk, reason: n }) : n;
  }
  function prodRows() {
    const rows = ozet.production.rows.map((r, i) => ({ ...r, i, ton: r.planned ? gunTon(r.dayPct) : 'neutral' }));
    // Planlı: hedefe göre en düşük üstte (hedefsiz en sonda); plan dışı en altta.
    return rows.sort((a, b) => (a.planned === b.planned ? 0 : a.planned ? -1 : 1)
      || ((a.dayPct ?? 1e9) - (b.dayPct ?? 1e9)) || String(a.center).localeCompare(String(b.center), 'tr'));
  }
  function prodSonuc(r) {
    if (!r.planned) return `<span class="status-badge neutral">${esc(t('yr.unplanned'))}</span>`;
    if (r.dayPct == null) return dash();
    return `<span class="status-badge ${r.ton}"${hk('dayPct', { gun: r.gun, sabah: r.sabah, ogle: r.ogle, diger: r.diger,
      hedef: r.dayTarget, pct: r.dayPct, date: gun, label: 'İE-' + r.woNo })}>%${r.dayPct}</span>`;
  }
  const isHtml = (r) => `<span class="mono">${esc(r.product || t('common.dash'))}</span>${r.operation ? ' · ' + esc(r.operation) : ''}`
    + sub(`<span class="mono">İE-${esc(r.woNo)}</span>${r.closedToday ? ` · <span class="r-ok">${esc(t('yr.closedToday'))}</span>` : ''}`);
  const makineHtml = (r) => esc(r.center || t('common.dash')) + sub(esc(durus(r)), 'r-da');
  const toplamHtml = (r) => `<b class="mono">${num(r.gun)}</b>` + (r.diger ? sub(esc(t('yr.otherN', { n: fmtTr(r.diger) }))) : '');
  const qtyOr = (n) => n ? `<span class="mono">${num(n)}</span>` : dash();

  function prodDetail(r) {
    const wo = `<div class="yr-wo"${hk('woProgressDay', { done: r.woDone, target: r.woTarget, pct: r.pct, left: r.left, date: gun, label: 'İE-' + r.woNo })}>
      <span class="yr-wo-l">${esc(t('yr.cWoProgress'))}</span>
      ${progressBar(r.pct, { tone: r.pct >= 100 ? 'ok' : '' })}
      <span class="mono">${num(r.woDone)} / ${num(r.woTarget)} · %${r.pct}</span>
      <span class="text-muted">${r.left > 0 ? esc(t('yr.leftN', { n: fmtTr(r.left) })) : esc(t('yr.woDone'))}</span></div>`;
    if (!r.entries.length) return wo + `<p class="text-muted yr-dt-none">${esc(t('yr.noEntries'))}</p>`;
    const tire = t('common.dash');
    return wo + `<div class="table-wrap yr-det-w"><table class="table yr-det-t"><thead><tr>
      <th scope="col">${esc(t('field.shift'))}</th><th scope="col">${esc(t('ug.operator'))}</th><th scope="col" class="num">${esc(t('ug.produced'))}</th>
      <th scope="col" class="num">${esc(t('ug.scrap'))}</th><th scope="col">${esc(t('yr.cDowntime'))}</th><th scope="col">${esc(t('yr.cNote'))}</th>
      </tr></thead><tbody>${r.entries.map(e => `<tr>
        <td>${esc(t('shift.' + e.shift))}</td>
        <td>${esc(e.operator || tire)}</td>
        <td class="num mono">${num(e.qty)}</td>
        <td class="num mono">${e.scrap ? num(e.scrap) : esc(tire)}</td>
        <td>${e.dtStart ? `<span class="mono">${esc(e.dtStart)}–${esc(e.dtEnd || '')}</span>${e.reason ? sub(esc(e.reason), 'r-da') : ''}` : esc(tire)}</td>
        <td class="yr-note">${esc(e.note || tire)}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- sipariş satırları
  // Dikkat isteyenler (karar 21.12.2026): teslimi geçmiş · sevk bekleyen (üretimi bitmiş) ·
  // iş emri açılmamış · teslimine ≤ 7 gün kalmış ve bitmemiş.
  function dikkatSiparisleri() {
    const out = [];
    for (const x of ozet.orders.list) {
      const kalan = x.due ? gunFarki(gun, x.due) : null;
      const yakin = !x.late && kalan != null && kalan <= YAKIN_GUN && x.pct < 100;
      if (!(x.late || x.noWorkOrders || yakin)) continue;
      const started = x.steps.some(s => (Number(s.done) || 0) > 0 || s.pct > 0);
      out.push({ ...x, ready: false, yakin, kalan, stage: stageOf({ started, hasWorkOrders: !x.noWorkOrders }) });
    }
    for (const x of (ozet.ready?.list || [])) {
      out.push({ ...x, ready: true, pct: 100, steps: [], yakin: false, kalan: x.due ? gunFarki(gun, x.due) : null,
        stage: stageOf({ finished: true, hasWorkOrders: true }) });
    }
    // Teslimi geçmiş önce, sonra teslim tarihine göre.
    return out.sort((a, b) => (b.late ? 1 : 0) - (a.late ? 1 : 0) || String(a.due || '9999').localeCompare(String(b.due || '9999')));
  }
  const sipHtml = (x) => `<span class="mono prc-b">${esc(x.orderNo)}</span>`
    + sub(esc([x.product, t('sr.metaQty', { n: fmtTr(x.qty) }), x.customer].filter(Boolean).join(' · ')));
  function ilerlemeHtml(x) {
    if (x.ready) return `<div class="yr-pg">${progressBar(100, { tone: 'ok' })}<span class="yr-pg-l"><span>${esc(t('yr.allDone'))}</span><span class="mono">%100</span></span></div>`;
    if (x.noWorkOrders) return `<span class="text-muted">${esc(t('sr.panoWaiting'))}</span>`;
    const n = x.steps.length;
    const done = x.steps.filter(s => (s.target != null ? (Number(s.target) > 0 && Number(s.done) >= Number(s.target)) : s.pct >= 100)).length;
    const attrs = hk('orderStepsPct', { done, n, pct: x.pct, date: gun, orderNo: x.orderNo });
    return `<div class="yr-pg"${attrs}>${progressBar(x.pct)}<span class="yr-pg-l"><span>${esc(t('yr.stepsOf', { d: done, n }))}</span><span class="mono">%${x.pct}</span></span></div>`;
  }
  function teslimHtml(x) {
    if (!x.due) return dash() + (x.ready ? sub(esc(t('yr.notShipped'))) : '');
    const notlar = [];
    if (x.late) notlar.push(t('yr.duePassed'));
    else if (x.yakin) notlar.push(x.kalan === 0 ? t('yr.dueToday') : t('yr.daysLeft', { n: x.kalan }));
    if (x.ready) notlar.push(t('yr.notShipped'));
    return `<span class="mono${x.late ? ' r-da' : ''}">${esc(fmtDateTR(x.due))}</span>` + sub(esc(notlar.join(' · ')), x.late ? 'r-da' : x.yakin ? 'r-wa' : '');
  }
  const asamaNode = (x) => stageBar(x.stage, { sub: x.ready ? t('yr.waitShip') : '' });

  // ---------------------------------------------------------------- stok satırları
  function stokSorunlari() {
    const kat = stok.kategoriler();
    const ham = [...kat['Hammadde'], ...kat['Satınalınan Malzeme']].map(code => {
      const r = stok.hammaddeSatiri(code);
      return { code, r, sonuc: stokSonucu(r), neg: r.mevcut < -0.005, late: gecikmeGunu(r.satin.detay, gun) };
    });
    const yari = kat['Yarı Mamül'].map(code => ({ code, sonuc: yariSonucu(stok.yariMamulSatiri(code)) }));
    return {
      satin: ham.filter(x => x.sonuc === 'satin'),
      yetmez: ham.filter(x => x.sonuc === 'yetmez'),
      neg: ham.filter(x => x.neg),
      yari: yari.filter(x => x.sonuc === 'yetmez'),
      ham,
    };
  }
  function kodListe(xs, withDesc = true, max = 5) {
    const ad = xs.slice(0, max).map(x => `<b class="mono">${esc(x.code)}</b>${withDesc && stok.descOf(x.code) ? ' ' + esc(stok.descOf(x.code)) : ''}`);
    return ad.join(', ') + (xs.length > max ? ' ' + esc(t('yr.andMore', { n: xs.length - max })) : '');
  }
  // Geciken satın alma istekleri (özet): yolda miktarı olan, beklenen tarihi günden önce.
  function gecikenIstekler(ham) {
    let n = 0, gerekli = 0, mx = 0;
    for (const x of ham) for (const d of x.r.satin.detay) {
      if (!(d.yolda > 0 && d.beklenen && d.beklenen < gun)) continue;
      n++; mx = Math.max(mx, gunFarki(d.beklenen, gun));
      if (x.r.gerekli.toplam > 0) gerekli++;
    }
    return { n, gerekli, mx };
  }

  // ---------------------------------------------------------------- çizim
  function render() {
    container.innerHTML = '';
    const page = el('div', 'yr-page');
    container.appendChild(page);
    if (bolum === 'gonder') { renderGonder(page); return; }

    const printBtn = el('button', 'btn', esc(t('yr.print')));
    printBtn.type = 'button';
    printBtn.id = 'yr-print';
    printBtn.addEventListener('click', () => window.print());
    const sendBtn = el('button', 'btn btn-primary', esc(t('yr.send')));
    sendBtn.type = 'button';
    sendBtn.id = 'yr-send';
    sendBtn.addEventListener('click', () => git(gun, 'gonder'));
    const head = pageHead({ title: t('yr.title'), desc: t('yr.desc'), actions: [printBtn, sendBtn] });
    head.classList.add('yr-noprint');
    page.appendChild(head);
    page.appendChild(el('div', 'yr-print-head', esc(t('yr.title') + ' · ' + fmtDateTR(gun))));
    page.appendChild(dayBar());
    page.appendChild(summaryBox(ozetHtml(), { label: t('yr.sumLbl') }));

    let no = 0;
    if (gorunen.includes('uretim')) page.appendChild(uretimPanel(++no));
    if (gorunen.includes('siparis')) page.appendChild(siparisPanel(++no));
    if (gorunen.includes('stok')) page.appendChild(stokPanel(++no));
    const how = howBox([
      `<b>${esc(t('yr.how1T'))}</b> ${esc(t('yr.how1'))}`,
      `<b>${esc(t('yr.how2T'))}</b> ${esc(t('yr.how2'))}`,
      `<b>${esc(t('yr.how3T'))}</b> ${esc(t('yr.how3'))}`,
    ]);
    how.classList.add('yr-noprint');
    page.appendChild(how);
    bindDayBar(page);
  }

  function dayBar() {
    const d = parseISO(gun);
    const wd = d.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'tr-TR', { weekday: 'long' });
    const bar = el('div', 'toolbar yr-tools yr-noprint');
    const aktif = (recipients || []).filter(r => r.isActive);
    const kanal = (r) => [r.viaEmail && r.email && t('yr.chEmail'), r.viaWhatsapp && r.phone && t('yr.chWa')].filter(Boolean).join(', ');
    const alicilar = recipients == null ? '' : `<span class="yr-rcp">${esc(t('yr.rcpLbl'))} ${aktif.length
      ? aktif.slice(0, 3).map(r => `${esc(r.name)}${kanal(r) ? ` <span class="text-muted">(${esc(kanal(r))})</span>` : ''}`).join(' · ')
        + (aktif.length > 3 ? ' ' + esc(t('yr.andMore', { n: aktif.length - 3 })) : '')
      : `<span class="text-muted">${esc(t('yr.noRecipients'))}</span>`} · <a href="${hashOf(gun, 'gonder')}">${esc(t(aktif.length ? 'yr.rcpEdit' : 'yr.addRecipient'))}</a></span>`;
    bar.innerHTML = `
      <div class="gkr-day">
        <button type="button" class="btn btn-sm gkr-step" id="yr-prev" aria-label="${esc(t('yr.prevDay'))}">${icon('prev')}</button>
        <input type="date" class="input mono" id="yr-gun" value="${esc(gun)}" max="${esc(bugun)}" aria-label="${esc(t('field.date'))}">
        <button type="button" class="btn btn-sm gkr-step" id="yr-next" aria-label="${esc(t('yr.nextDay'))}"${gun >= bugun ? ' disabled' : ''}>${icon('next')}</button>
      </div>
      <span class="yr-wd">${esc(wd)}</span>
      <span class="status-badge ${gun < bugun ? 'success' : 'neutral'}">${esc(t(gun < bugun ? 'yr.dayDone' : 'yr.dayOpen'))}</span>
      <span class="ur-sp"></span>${alicilar}`;
    return bar;
  }
  function bindDayBar(root) {
    root.querySelector('#yr-gun')?.addEventListener('change', (e) => { if (e.target.value) git(e.target.value, bolum); });
    root.querySelector('#yr-prev')?.addEventListener('click', () => git(fmtISO(addDays(parseISO(gun), -1)), bolum));
    root.querySelector('#yr-next')?.addEventListener('click', () => git(fmtISO(addDays(parseISO(gun), 1)), bolum));
  }

  // Günün özeti: görünen bölümlere göre iki paragraf (üretim · sipariş + satın alma).
  function ozetHtml() {
    const B = (cls, s) => `<b${cls ? ` class="${cls}"` : ''}>${esc(s)}</b>`;
    const p = [];
    if (gorunen.includes('uretim')) {
      const tt = ozet.production.totals;
      const rows = ozet.production.rows;
      if (!rows.length) p.push(esc(t('yr.noProduction')));
      else {
        const parts = [];
        if (tt.dayTarget > 0) {
          const ton = gunTon(tt.pct);
          const makine = new Set(rows.filter(r => r.planned).map(r => r.center)).size;
          parts.push(`${B('', t(ton === 'success' ? 'yr.sOnTarget' : ton === 'warn' ? 'yr.sNearTarget' : 'yr.sBelowTarget'))} `
            + esc(t('yr.sPlanned', { m: makine, n: fmtTr(tt.dayTarget) })) + ' '
            + `${B('', fmtTr(tt.entered))} ${esc(t('yr.sProduced'))} (${B(TON_R[ton], '%' + tt.pct)}).`);
        } else parts.push(esc(t('yr.noPlan')) + ' ' + esc(t('yr.sEnteredOnly', { n: fmtTr(tt.entered) })) + '.');
        if (tt.unplanned) parts.push(esc(t('yr.sUnplanned', { n: tt.unplanned })) + '.');
        const kirmizi = rows.filter(r => r.planned && r.dayPct != null && gunTon(r.dayPct) === 'danger')
          .sort((a, b) => a.dayPct - b.dayPct);
        const neden = (r) => { const d = durus(r); return d ? esc(d) : ''; };
        if (kirmizi.length === 1) {
          const r = kirmizi[0];
          parts.push(`${esc(t('yr.sOneIssue'))} ${B('', r.center)}${neden(r) ? ` (${neden(r)})` : ''}: ${esc(t('yr.sOfTarget', { p: r.dayPct }))}.`);
        } else if (kirmizi.length > 1) {
          parts.push(`${esc(t('yr.sIssues', { n: kirmizi.length }))} ` + kirmizi.slice(0, 3).map(r => `${B('', r.center)} (%${r.dayPct}${neden(r) ? ', ' + neden(r) : ''})`).join(', ')
            + (kirmizi.length > 3 ? ' ' + esc(t('yr.andMore', { n: kirmizi.length - 3 })) : '') + '.');
        }
        p.push(parts.join(' '));
      }
    }
    const q = [];
    if (gorunen.includes('siparis')) {
      const xs = dikkatSiparisleri();
      const late = xs.filter(x => x.late);
      const ready = xs.filter(x => x.ready);
      const yok = xs.filter(x => x.noWorkOrders);
      const yakin = xs.filter(x => x.yakin);
      if (late.length) q.push(`${B('r-da', t('yr.sLate', { n: late.length }))} (${late.slice(0, 3).map(x => esc([x.orderNo, x.product].filter(Boolean).join(' · '))).join(', ')}${late.length > 3 ? ' ' + esc(t('yr.andMore', { n: late.length - 3 })) : ''}).`);
      if (ready.length) q.push(B('r-wa', t('yr.sReady', { n: ready.length })) + '.');
      if (yok.length) q.push(esc(t('yr.sNoWo', { n: yok.length })) + '.');
      if (yakin.length) q.push(esc(t('yr.sSoon', { n: yakin.length, d: YAKIN_GUN })) + '.');
      if (!xs.length) q.push(esc(t('yr.sNoAttention')) + '.');
    }
    if (gorunen.includes('stok') && stok) {
      const g = gecikenIstekler(stokSorunlari().ham);
      if (g.n) q.push(`${B('r-wa', t('yr.sReqLate', { n: g.n }))}, ${esc(t('yr.sReqOldest', { d: g.mx }))}${g.gerekli ? '; ' + esc(t('yr.sReqNeeded', { n: g.gerekli })) : ''}.`);
    }
    if (q.length) p.push(q.join(' '));
    return p.map(x => `<span class="yr-oz-p">${x}</span>`).join('');
  }

  function uretimPanel(no) {
    const s = panel(no, 'yr.pProduction', esc(t('yr.pProductionNote')));
    const rows = prodRows();
    const tt = ozet.production.totals;
    if (!rows.length) { s.appendChild(el('p', 'text-muted yr-pn-empty', esc(t('yr.noProduction')))); return s; }
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    const ttTon = gunTon(tt.pct);
    wrap.innerHTML = `<table class="table yr-t">
      <thead><tr>
        <th scope="col">${esc(t('yr.cMachine'))}</th><th scope="col">${esc(t('yr.cJob'))}</th>
        <th scope="col" class="num">${esc(t('yr.cTarget'))}</th><th scope="col" class="num">${esc(t('shift.Sabah'))}</th>
        <th scope="col" class="num">${esc(t('shift.Öğleden Sonra'))}</th><th scope="col" class="num">${esc(t('yr.cTotal'))}</th>
        <th scope="col">${esc(t('stok.cResult'))}</th>
      </tr></thead>
      <tbody>${rows.map(r => `<tr class="yr-x row-click" data-i="${r.i}">
        <td><div class="yr-m"><button type="button" class="row-tg" aria-expanded="false" aria-label="${esc(t('stok.toggle'))}">${icon('next', 14)}</button><span>${makineHtml(r)}</span></div></td>
        <td>${isHtml(r)}</td>
        <td class="num">${r.dayTarget != null ? `<span class="mono">${num(r.dayTarget)}</span>${r.sharedWith >= 2 ? `<div class="yr-sub">${esc(t('yr.sharedDay', { n: r.sharedWith }))}</div>` : ''}` : dash()}</td>
        <td class="num">${qtyOr(r.sabah)}</td><td class="num">${qtyOr(r.ogle)}</td>
        <td class="num">${toplamHtml(r)}</td>
        <td>${prodSonuc(r)}</td>
      </tr><tr class="yr-dtr" data-det="${r.i}" hidden><td colspan="7">${prodDetail(r)}</td></tr>`).join('')}</tbody>
      <tfoot><tr>
        <th scope="row">${esc(t('yr.cTotal'))}</th><td></td>
        <td class="num"><b class="mono">${num(tt.dayTarget)}</b></td><td class="num"><b class="mono">${num(tt.sabah)}</b></td>
        <td class="num"><b class="mono">${num(tt.ogle)}</b></td>
        <td class="num"><b class="mono">${num(tt.entered)}</b>${tt.diger ? sub(esc(t('yr.otherN', { n: fmtTr(tt.diger) }))) : ''}</td>
        <td>${tt.dayTarget > 0 ? `<span class="status-badge ${ttTon}"${hk('dayTotalPct', { girilen: tt.plannedEntered, hedef: tt.dayTarget, pct: tt.pct,
          toplam: tt.entered, plansiz: Math.max(0, tt.entered - tt.plannedEntered), date: gun })}>%${tt.pct}</span>` : dash()}</td>
      </tr></tfoot></table>`;
    wrap.addEventListener('click', (e) => {
      const tr = e.target.closest('tr.yr-x');
      if (!tr) return;
      const tg = e.target.closest('.row-tg');
      if (!tg && (e.target.closest('a, [data-hk]') || String(window.getSelection?.() || ''))) return;
      const det = wrap.querySelector(`tr[data-det="${tr.dataset.i}"]`);
      const acik = det.hidden;
      det.hidden = !acik;
      tr.classList.toggle('yr-open', acik);
      const b = tr.querySelector('.row-tg');
      b.classList.toggle('on', acik);
      b.setAttribute('aria-expanded', String(acik));
    });
    box.appendChild(wrap);
    const cards = mobileCards(rows, {
      rowId: (r) => 'p' + r.i,
      title: (r) => makineHtml(r),
      aside: (r) => prodSonuc(r),
      fields: [
        { label: () => t('yr.cJob'), html: (r) => isHtml(r), wide: true },
        { label: () => t('yr.cTarget'), html: (r) => r.dayTarget != null ? `<span class="mono">${num(r.dayTarget)}</span>${r.sharedWith >= 2 ? ` <span class="yr-sub">${esc(t('yr.sharedDay', { n: r.sharedWith }))}</span>` : ''}` : dash() },
        { label: () => t('shift.Sabah'), html: (r) => qtyOr(r.sabah) },
        { label: () => t('shift.Öğleden Sonra'), html: (r) => qtyOr(r.ogle) },
        { label: () => t('yr.cTotal'), html: (r) => toplamHtml(r) },
      ],
    });
    // Kartta ayrıntı: katlanır bölüm.
    cards.querySelectorAll('.mcard').forEach(card => {
      const r = rows.find(x => 'p' + x.i === card.dataset.id);
      if (r) card.appendChild(el('details', 'yr-mdet', `<summary>${esc(t('yr.details'))}</summary>${prodDetail(r)}`));
    });
    box.appendChild(cards);
    s.appendChild(box);
    if (tt.dayTarget > 0) s.appendChild(el('div', 'yr-tot-m', `<span>${esc(t('yr.cTotal'))}</span><span class="mono">${num(tt.entered)} / ${num(tt.dayTarget)}</span><span class="status-badge ${ttTon}">%${tt.pct}</span>`));
    return s;
  }

  function siparisPanel(no) {
    const s = panel(no, 'yr.pOrders', linkTo('yr.pOrdersNote', '#sales', t('menu.sales')));
    const xs = dikkatSiparisleri();
    if (!xs.length) { s.appendChild(el('p', 'text-muted yr-pn-empty', esc(t('yr.sNoAttention')) + '.')); return s; }
    const box = el('div', 'has-cards');
    const wrap = el('div', 'table-wrap');
    wrap.innerHTML = `<table class="table yr-ot">
      <thead><tr><th scope="col">${esc(t('yr.cOrderProduct'))}</th><th scope="col">${esc(t('yr.cStage'))}</th>
        <th scope="col">${esc(t('yr.cProgress'))}</th><th scope="col">${esc(t('yr.cDelivery'))}</th></tr></thead>
      <tbody>${xs.map((x, i) => `<tr data-i="${i}"><td>${sipHtml(x)}</td><td class="yr-stg"></td><td>${ilerlemeHtml(x)}</td><td>${teslimHtml(x)}</td></tr>`).join('')}</tbody></table>`;
    wrap.querySelectorAll('tr[data-i]').forEach(tr => tr.querySelector('.yr-stg').appendChild(asamaNode(xs[Number(tr.dataset.i)])));
    box.appendChild(wrap);
    const cards = mobileCards(xs.map((x, i) => ({ ...x, i })), {
      rowId: (x) => 'o' + x.i,
      title: (x) => sipHtml(x),
      fields: [
        { label: () => t('yr.cStage'), html: () => '<span class="yr-stg-m"></span>', wide: true },
        { label: () => t('yr.cProgress'), html: (x) => ilerlemeHtml(x), wide: true },
        { label: () => t('yr.cDelivery'), html: (x) => teslimHtml(x), wide: true },
      ],
    });
    cards.querySelectorAll('.mcard').forEach(c => c.querySelector('.yr-stg-m')?.replaceWith(asamaNode(xs[Number(c.dataset.id.slice(1))])));
    box.appendChild(cards);
    s.appendChild(box);
    return s;
  }

  function stokPanel(no) {
    const s = panel(no, 'yr.pStock', linkTo('yr.pStockNote', '#stok', t('menu.stok')));
    const z = stokSorunlari();
    const satir = (cls, label, html) => `<div class="yr-sl"><span class="status-badge ${cls}">${esc(label)}</span><span>${html}</span></div>`;
    const lines = [];
    if (z.satin.length) {
      const mx = z.satin.reduce((m, x) => Math.max(m, x.late), 0);
      lines.push(satir('warn', t('stok.rWait'), kodListe(z.satin) + ' — ' + esc(t('yr.stWait')) + (mx ? '; ' + esc(t('yr.stWaitLate', { d: mx })) : '') + '.'));
    }
    if (z.yetmez.length) lines.push(satir('danger', t('stok.rShort'), kodListe(z.yetmez) + ' — ' + esc(t('yr.stShort')) + '.'));
    if (z.neg.length) lines.push(satir('danger', t('yr.stCount'), esc(t('yr.stNeg', { n: z.neg.length })) + ' (' + kodListe(z.neg, false, 8) + ').'));
    if (z.yari.length) lines.push(satir('danger', t('stok.rShort'), esc(t('yr.stSemi')) + ': ' + kodListe(z.yari, false) + '.'));
    const b = el('div', 'yr-pn-b');
    b.innerHTML = (lines.length ? lines.join('') : `<p class="text-muted yr-pn-empty">${esc(t('yr.stNone'))}</p>`)
      + `<p class="text-muted yr-st-hint">${esc(t('yr.stockHint', { date: fmtDateTR(gun) }))}</p>`;
    s.appendChild(b);
    return s;
  }

  // ---------------------------------------------------------------- Raporu gönder
  function renderGonder(page) {
    const emailAlici = recipients.filter(r => r.isActive && r.viaEmail && r.email);
    const waAlici = recipients.filter(r => r.isActive && r.viaWhatsapp && r.phone);
    // E-posta ayarı yoksa (17 Aralık, Oytun: yalnız WhatsApp) e-posta düğmesi, uyarısı ve
    // günlüğü gösterilmez; ayar yapılınca kendiliğinden görünür.
    const mailVar = !!meta.mailConfigured;
    const back = el('a', 'dt-back', `${icon('prev', 14)}<span>${esc(t('yr.title'))} · ${esc(fmtDateTR(gun))}</span>`);
    back.href = hashOf(gun, 'tum');
    page.appendChild(back);
    page.appendChild(pageHead({ title: t('yr.sendTitle', { date: fmtDateTR(gun) }), desc: t(mailVar ? 'yr.sendHint' : 'yr.sendDescWa') }));

    // 1) Gönder
    const p1 = el('section', 'dt-pn');
    p1.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('yr.send'))}</h3></div><div class="dt-pn-b yr-send">
      ${mailVar ? `<div class="yr-send-r">${canWrite ? `<button type="button" class="btn btn-primary" id="yr-mail"${!emailAlici.length ? ' disabled' : ''}>${esc(t('yr.sendEmail', { n: emailAlici.length }))}</button>` : ''}
        <span class="text-muted">${esc(t('yr.autoHint'))}</span></div>` : ''}
      ${waAlici.length ? `<p class="yr-send-t">${esc(t('yr.waTitle'))}</p>
        <div class="yr-send-r">${waAlici.map(r => `<button type="button" class="btn" data-wa="${r.id}">${esc(t('yr.waTo', { name: r.name }))}</button>`).join('')}
          <button type="button" class="btn btn-ghost" id="yr-copy">${esc(t('yr.copyText'))}</button></div>`
        : `<p class="text-muted">${esc(t('yr.noWaRecipients'))}</p>`}
    </div>`;
    page.appendChild(p1);

    // 2) Alıcılar
    const p2 = el('section', 'dt-pn');
    p2.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('yr.recipients'))}</h3><span class="text-muted">${esc(fmtTr(recipients.length))}</span>
      ${canWrite ? `<span class="ur-sp"></span><button type="button" class="btn btn-sm" id="yr-add">+ ${esc(t('yr.addRecipient'))}</button>` : ''}</div>`;
    if (!recipients.length) p2.appendChild(el('div', 'dt-pn-b', `<p class="text-muted">${esc(t('yr.noRecipients'))}</p>`));
    else {
      const kanal = (r) => [r.viaEmail && t('yr.chEmail'), r.viaWhatsapp && t('yr.chWa')].filter(Boolean).join(' · ') || t('common.dash');
      const bolumler = (r) => [r.repProduction && t('yr.tabProduction'), r.repOrders && t('yr.tabOrders'), r.repStock && t('yr.tabStock')].filter(Boolean).join(' · ') || t('common.dash');
      const kisi = (r) => `${esc(r.name)}${r.note ? sub(esc(r.note)) : ''}`;
      const iletisim = (r) => [r.email ? esc(r.email) : '', r.phone ? `<span class="mono">${esc(formatPhone(r.phone))}</span>` : ''].filter(Boolean).join('<br>') || dash();
      const durum = (r) => `<span class="status-badge ${r.isActive ? 'success' : 'neutral'}">${esc(t(r.isActive ? 'yr.rActive' : 'yr.rPassive'))}</span>`;
      const menu = (r) => canWrite ? [
        { label: t('action.edit'), onClick: () => openRecipient(r) },
        { label: t('action.delete'), danger: true, onClick: () => removeRecipient(r) },
      ] : [];
      const box = el('div', 'has-cards');
      const wrap = el('div', 'table-wrap');
      wrap.innerHTML = `<table class="table yr-rc"><thead><tr>
        <th scope="col">${esc(t('yr.rName'))}</th><th scope="col">${esc(t('yr.rContact'))}</th><th scope="col">${esc(t('yr.rChannel'))}</th>
        <th scope="col">${esc(t('yr.rSections'))}</th><th scope="col">${esc(t('yr.lStatus'))}</th>${canWrite ? `<th scope="col" class="actions" aria-label="${esc(t('ss.cActions'))}"></th>` : ''}
      </tr></thead><tbody>${recipients.map(r => `<tr data-id="${r.id}"${r.isActive ? '' : ' class="yr-off"'}>
        <td>${kisi(r)}</td><td>${iletisim(r)}</td><td>${esc(kanal(r))}</td><td>${esc(bolumler(r))}</td><td>${durum(r)}</td>${canWrite ? '<td class="actions"></td>' : ''}
      </tr>`).join('')}</tbody></table>`;
      if (canWrite) wrap.querySelectorAll('tr[data-id]').forEach(tr => {
        const r = recipients.find(x => x.id === Number(tr.dataset.id));
        tr.querySelector('.actions').appendChild(rowMenu(menu(r), { label: t('yr.rMenuAria', { name: r.name }) }));
      });
      box.appendChild(wrap);
      box.appendChild(mobileCards(recipients, {
        rowId: (r) => r.id, title: (r) => kisi(r), aside: (r) => durum(r),
        fields: [
          { label: () => t('yr.rContact'), html: (r) => iletisim(r), wide: true },
          { label: () => t('yr.rChannel'), html: (r) => esc(kanal(r)) },
          { label: () => t('yr.rSections'), html: (r) => esc(bolumler(r)) },
        ],
        menu: canWrite ? (r) => menu(r) : null,
      }));
      p2.appendChild(box);
    }
    page.appendChild(p2);

    // 3) Görev Takibi kişilerinden ekle
    if (canWrite && people.length) {
      const aday = people.filter(p => (p.phone || p.email) && !aliciMi(p));
      const p3 = el('section', 'dt-pn');
      p3.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('yr.fromPeople'))}</h3></div><div class="dt-pn-b yr-send">
        <p class="text-muted yr-send-t">${esc(t('yr.fromPeopleHint'))}</p>
        ${aday.length ? `<div class="yr-send-r">${aday.map(p => `<button type="button" class="btn btn-sm" data-person="${p.id}">+ ${esc(p.name)}${p.phone ? ` <span class="mono text-muted">${esc(formatPhone(p.phone))}</span>` : ''}</button>`).join('')}</div>`
          : `<p class="text-muted">${esc(t('yr.fromPeopleAll'))}</p>`}</div>`;
      page.appendChild(p3);
    }

    // 4) Gönderim günlüğü
    if (mailVar || dispatches.length) {
      const p4 = el('section', 'dt-pn');
      p4.innerHTML = `<div class="dt-pn-h"><h3>${esc(t('yr.log'))}</h3></div>` + (dispatches.length
        ? `<div class="table-wrap"><table class="table yr-log"><thead><tr>
            <th scope="col">${esc(t('yr.lWhen'))}</th><th scope="col">${esc(t('yr.lDay'))}</th><th scope="col">${esc(t('yr.lTrigger'))}</th>
            <th scope="col">${esc(t('yr.rEmail'))}</th><th scope="col">${esc(t('yr.lStatus'))}</th></tr></thead>
          <tbody>${dispatches.map(d => `<tr>
            <td class="mono">${esc(fmtDateTR(d.createdAt.slice(0, 10)))} ${esc(d.createdAt.slice(11, 16))}</td>
            <td class="mono">${esc(fmtDateTR(d.reportDate))}</td>
            <td>${esc(d.trigger === 'otomatik' ? t('yr.trAuto') : t('yr.trManual'))}</td>
            <td>${esc(d.address)}</td>
            <td>${d.status === 'gönderildi' ? `<span class="status-badge success">${esc(t('yr.stSent'))}</span>`
              : `<span class="status-badge danger">${esc(t('yr.stError'))}</span>${sub(esc(d.error || ''))}`}</td>
          </tr>`).join('')}</tbody></table></div>`
        : `<div class="dt-pn-b"><p class="text-muted">${esc(t('yr.noLog'))}</p></div>`);
      page.appendChild(p4);
    }

    page.querySelector('#yr-mail')?.addEventListener('click', sendEmail);
    page.querySelector('#yr-add')?.addEventListener('click', () => openRecipient(null));
    page.querySelectorAll('[data-person]').forEach(b => b.addEventListener('click', () => addFromPerson(people.find(p => p.id === Number(b.dataset.person)), b)));
    page.querySelectorAll('[data-wa]').forEach(b => b.addEventListener('click', async () => {
      const r = recipients.find(x => x.id === Number(b.dataset.wa));
      const metin = await whatsappText(r);
      window.open('https://wa.me/' + encodeURIComponent(r.phone) + '?text=' + encodeURIComponent(metin), '_blank', 'noopener');
    }));
    page.querySelector('#yr-copy')?.addEventListener('click', async () => {
      const metin = await whatsappText({ repProduction: true, repOrders: true, repStock: true });
      try { await navigator.clipboard.writeText(metin); toast(t('yr.copied'), 'success'); }
      catch { window.prompt(t('yr.copyText'), metin); }
    });
  }

  // Yazma sonrası "Raporu gönder" sayfasını tazele (alıcılar, günlük, kişiler).
  async function refreshSend() {
    try { await loadSend(); } catch (err) { toast(err.message, 'danger'); }
    render();
  }

  // Görev Takibi kişileri: henüz alıcı olmayanlar (telefon / e-posta / ad eşleşmesi yoksa).
  function rakam(x) { return String(x || '').replace(/\D+/g, ''); }
  function aliciMi(p) {
    return recipients.some(r =>
      (p.phone && rakam(r.phone) === rakam(p.phone)) ||
      (p.email && r.email && r.email.toLowerCase() === p.email.toLowerCase()) ||
      r.name.trim().toLocaleLowerCase('tr') === String(p.name || '').trim().toLocaleLowerCase('tr'));
  }
  async function addFromPerson(p, btn) {
    if (!p) return;
    if (btn) btn.disabled = true;
    try {
      await recApi.create({ name: p.name, email: p.email || '', phone: p.phone || '',
        viaEmail: !!p.email, viaWhatsapp: !!p.phone, repProduction: true, repOrders: true, repStock: true, isActive: true });
      toast(t('yr.personAdded', { name: p.name }), 'success');
    } catch (err) {
      if (btn) btn.disabled = false;
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); return;
    }
    await refreshSend();
  }

  async function sendEmail() {
    const n = recipients.filter(r => r.isActive && r.viaEmail && r.email).length;
    const ok = await confirmDialog({ title: t('yr.sendEmail', { n }), body: t('yr.sendConfirm', { date: fmtDateTR(gun), n }), confirmLabel: t('yr.send') });
    if (!ok) return;
    const btn = container.querySelector('#yr-mail');
    if (btn) { btn.disabled = true; btn.textContent = t('yr.sending'); }
    try {
      const r = await request('/management-report', { method: 'POST', body: { date: gun } });
      const d = r.data;
      toast(d.failed ? t('yr.sentPartial', { ok: d.sent, bad: d.failed }) : t('yr.sentOk', { n: d.sent }), d.failed ? 'danger' : 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger');
    }
    await refreshSend();
  }

  // WhatsApp mesajı (17 Aralık): başlık + o günün tam rapor linki; link alıcının seçtiği
  // bölümleri gösterir. Tıklayan giriş yapar, doğrudan o günün raporu açılır.
  async function whatsappText(r) {
    const gs = [r.repProduction && 'u', r.repOrders && 's', r.repStock && 'k'].filter(Boolean);
    return `*${t('yr.waHead', { date: fmtDateTR(gun) })}*\n${linkOf('tum', gs.length && gs.length < 3 ? gs.join(',') : '')}`;
  }

  function openRecipient(r) {
    const yeni = !r;
    openDrawer({
      title: () => yeni ? t('yr.addRecipient') : t('yr.editRecipient'),
      submitLabel: () => t('action.save'),
      values: r ? { ...r, viaEmail: r.viaEmail ? 1 : 0, viaWhatsapp: r.viaWhatsapp ? 1 : 0, repProduction: r.repProduction ? 1 : 0,
        repOrders: r.repOrders ? 1 : 0, repStock: r.repStock ? 1 : 0, isActive: r.isActive ? 1 : 0 }
        : { name: '', email: '', phone: '', viaEmail: 1, viaWhatsapp: 0, repProduction: 1, repOrders: 1, repStock: 1, isActive: 1, note: '' },
      fields: [
        { name: 'name', label: () => t('yr.rName'), type: 'text', required: true },
        { name: 'email', label: () => t('yr.rEmail'), type: 'text', placeholder: () => 'ad@ozmel.com' },
        { name: 'phone', label: () => t('yr.rPhone'), type: 'phone', help: () => t('yr.rPhoneHelp') },
        { name: 'viaEmail', label: () => t('yr.rViaEmail'), type: 'bool' },
        { name: 'viaWhatsapp', label: () => t('yr.rViaWa'), type: 'bool' },
        { name: 'repProduction', label: () => t('yr.tabProduction'), type: 'bool' },
        { name: 'repOrders', label: () => t('yr.tabOrders'), type: 'bool' },
        { name: 'repStock', label: () => t('yr.tabStock'), type: 'bool' },
        { name: 'isActive', label: () => t('yr.rActive'), type: 'bool' },
        { name: 'note', label: () => t('yr.rNote'), type: 'text' },
      ],
      onSubmit: async (v) => {
        const b = { ...v };
        for (const k of ['viaEmail', 'viaWhatsapp', 'repProduction', 'repOrders', 'repStock', 'isActive']) b[k] = !!Number(v[k]);
        return yeni ? (await recApi.create(b)).data : (await recApi.update(r.id, { ...b, updatedAt: r.updatedAt })).data;
      },
      onSaved: async () => { toast(t('toast.saved'), 'success'); await refreshSend(); },
    });
  }

  async function removeRecipient(r) {
    if (!r) return;
    const ok = await confirmDialog({ title: t('yr.delTitle'), body: t('yr.delBody', { name: r.name }), confirmLabel: t('action.delete'), danger: true });
    if (!ok) return;
    try { await recApi.remove(r.id); toast(t('toast.deleted'), 'success'); }
    catch (err) { toast(err instanceof ValidationError || err instanceof ApiError ? err.message : t('err.GENERIC'), 'danger'); }
    await refreshSend();
  }

  // İlk çizim en sonda (TDZ: yukarıdaki const/let tanımları hazır olsun).
  render();
  bindLang(container, render);
}
