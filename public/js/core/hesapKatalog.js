// hesapKatalog.js — "Nasıl hesaplandı" kutusunun metrik kataloğu (docs/hesap-kutusu-brief.md).
//
// Tür başına: txt = metin öneki başka türle ortaksa (hk.<txt>.*), f = formül satırı sayısı
// (hk.<tür>.f1..fN), n = not sayısı (hk.<tür>.n1..nN), src = sade kaynak anahtarları
// (hk.src.<ad>). Yönetici bölümü: d = alınan veri satırı sayısı (hk.<tür>.d1..dN —
// "Sayfa → Alan: hangi kayıtlar"), x = genel formül satırı sayısı (hk.<tür>.x1..xN —
// yuvarlama ve sınırlar dahil). Başlık her zaman hk.<tür>.t. Metinler i18n.js'te TR + EN.
//
// KURAL: kutu BUGÜNKÜ formülü anlatır. Hesap satırında "// hesapKatalog: <tür>" yorumu
// vardır; formülü değiştiren buradaki ve i18n'deki metni de günceller.

export const KATALOG = {
  // ---------- Yönetim Raporu (BE: src/Service/ManagementReport.php) ----------
  woProgressDay: { txt: 'woProgress', f: 1, n: 2, d: 2, x: 2, src: ['prodWo', 'woTarget'], },
  dayPct: { f: 2, n: 2, d: 2, x: 2, src: ['prodDay', 'planDay'], },
  dayTotalPct: { f: 2, n: 1, d: 2, x: 2, src: ['prodDayAll', 'planDayAll'], },
  orderStepsPct: { f: 1, n: 2, d: 2, x: 2, src: ['orderWos', 'prodOrderWos'], },
  orderAvgPct: { f: 1, n: 2, d: 1, x: 2, src: ['salesOrdersOpen'], },

  // ---------- İş Emirleri (public/js/modules/workOrders.js) ----------
  woProgress: { f: 1, n: 2, d: 2, x: 2, src: ['prodWo', 'woTarget'], },
  orderQtyPct: { f: 1, n: 2, d: 2, x: 1, src: ['orderWos', 'prodOrderWos'], },
  stepPct: { f: 1, n: 2, d: 2, x: 1, src: ['prodStepWos', 'stepTarget'], },

  // ---------- Üretim Girişi (public/js/modules/production.js) ----------
  woProgressEntry: { f: 2, n: 2, d: 3, x: 2, src: ['prodWo', 'woTarget'], },
  shiftHeaderPct: { f: 2, n: 2, d: 3, x: 3, src: ['prodShift', 'planDayAll', 'workingHours'], },

  // ---------- Satış Siparişleri / Üretim Siparişleri ----------
  orderLastStepPct: { f: 1, n: 2, d: 2, x: 1, src: ['lastStepProd', 'lastStepTarget'], },
  orderRouteLastStepPct: { f: 1, n: 2, d: 4, x: 1, src: ['lastStepProd', 'orderQty', 'routeLast'], },

  // ---------- Üretim Panosu / Verimlilik / Üretim Raporu ----------
  dayPlanPct: { f: 1, n: 2, d: 2, x: 1, src: ['prodDay', 'planDay'], },
  dayPlanTotalPct: { f: 1, n: 2, d: 2, x: 1, src: ['prodDayPlanned', 'planDayAll'], },
  periodPlanPct: { f: 1, n: 2, d: 2, x: 1, src: ['prodPeriodPlanned', 'planPeriod'], },
  periodAllPct: { f: 2, n: 2, d: 2, x: 1, src: ['prodPeriodAll', 'planPeriodAll'], },
  scrapPct: { f: 1, n: 1, d: 1, x: 1, src: ['prodPeriodScrap'], },

  // ---------- Genel Bakış / Kapasiteler / Görev Takibi / Operatör Performans ----------
  wcLoad: { f: 2, n: 2, d: 2, x: 3, src: ['planWeek', 'capacityDom'], },
  bottleneckRel: { f: 2, n: 2, d: 2, x: 2, src: ['routesCaps'], },
  riskFinalWoPct: { f: 1, n: 2, d: 2, x: 1, src: ['prodFinalWo', 'woTarget'], },
  machineRemainingShare: { f: 2, n: 2, d: 2, x: 2, src: ['openWoRemaining'], },
  capStepRel: { f: 2, n: 2, d: 2, x: 2, src: ['routesCaps'], },
  taskCompletion: { f: 1, n: 1, d: 1, x: 1, src: ['taskRatio'], },
  operatorTargetPct: { f: 1, n: 2, d: 1, x: 1, src: ['prodOperator'], },
};
