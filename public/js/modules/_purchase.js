// _purchase.js — Satın Alma İstekleri ve Satın Alma Girişleri ortak yardımcıları (yeni tasarım).
// Giriş kalite eşlemesi Stok Durumu (core/stokModel.js) ile aynı kural: bir girişin kalite
// sonucu, o girişi kapsayan İLK kalite kaydından gelir (referans .find); bir kayıt birden çok
// girişi kapsayabilir (purchaseReceiptIds, migration 054).

import { esc } from '../core/states.js';
import { t } from '../core/i18n.js';

// Kalite sonucu → rozet sınıfı. Kayıt yok = "Kontrol yok".
const QC_CLS = { 'Kabul': 'success', 'Şartlı Kabul': 'warn', 'Red': 'danger' };

/** incoming-inspections listesi → Map(girişId → { ins, n }); n = kaydın kapsadığı giriş sayısı. */
export function mapInspections(list) {
  const m = new Map();
  for (const i of list || []) {
    const ids = (i.purchaseReceiptIds && i.purchaseReceiptIds.length) ? i.purchaseReceiptIds
      : (i.purchaseReceiptId != null ? [i.purchaseReceiptId] : []);
    for (const rid of ids) if (!m.has(rid)) m.set(rid, { ins: i, n: ids.length });
  }
  return m;
}

/** Bir girişin kalite durumu: { label, cls, v, n, ins, none }. map null ise (okunamadı) null. */
export function qcOf(map, receiptId) {
  if (!map) return null;
  const hit = map.get(receiptId);
  if (!hit) return { label: t('pr.qcNone'), cls: 'neutral', none: true };
  const v = hit.ins.overallResult;
  if (!v) return { label: t('pr.qcPending'), cls: 'neutral', n: hit.n, ins: hit.ins };
  const k = 'qc.' + v, s = t(k);
  return { label: s === k ? v : s, cls: QC_CLS[v] || 'neutral', n: hit.n, ins: hit.ins, v };
}

/** Rozet + (birden çok girişi kapsıyorsa) "ortak rapor · n giriş". */
export function qcHtml(q) {
  if (!q) return `<span class="text-muted">${esc(t('common.dash'))}</span>`;
  return `<span class="status-badge ${q.cls}">${esc(q.label)}</span>` +
    (q.n > 1 ? `<span class="cell-sub">${esc(t('pr.qcShared', { n: q.n }))}</span>` : '');
}

/** 1500 → "1.500", 12.5 → "12,5" (tr) — miktar gösterimi. */
export function fmtNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString('tr-TR', { maximumFractionDigits: 3 }) : String(n);
}
