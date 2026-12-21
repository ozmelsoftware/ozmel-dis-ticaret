// hesapKatalog.js — "Nasıl hesaplandı" kutusunun metrik kataloğu (docs/hesap-kutusu-brief.md).
//
// Tür başına: txt = metin öneki başka türle ortaksa (hk.<txt>.*), f = formül satırı sayısı (hk.<tür>.f1..fN), n = not sayısı (hk.<tür>.n1..nN),
// src = sade kaynak anahtarları (hk.src.<ad>), tech = tablo/alan satırları (çevrilmez;
// {değer} ham değerle dolar), where = hesabın yapıldığı dosya/fonksiyon (çevrilmez).
// Başlık her zaman hk.<tür>.t. Metinler i18n.js'te TR + EN.
//
// KURAL: kutu BUGÜNKÜ formülü anlatır. Hesap satırında "// hesapKatalog: <tür>" yorumu
// vardır; formülü değiştiren buradaki ve i18n'deki metni de günceller.

export const KATALOG = {
  // ---------- Yönetim Raporu (BE: src/Service/ManagementReport.php) ----------
  woProgressDay: {
    txt: 'woProgress', f: 1, n: 2, src: ['prodWo', 'woTarget'],
    tech: ['production.actual_quantity · SUM · work_order = {label} · date ≤ {date}', 'work_orders.target_quantity'],
    where: ['src/Service/ManagementReport.php → summary()', 'src/Repository/ManagementReportRepository.php → dayPlan / dayUnplannedProduced / workOrdersWithProduced'],
  },
  dayPct: {
    f: 2, n: 2, src: ['prodDay', 'planDay'],
    tech: ['production.actual_quantity · SUM · work_order = {label} · date = {date} · shift', 'machine_plans.target_quantity · work_order = {label} · date = {date}'],
    where: 'src/Service/ManagementReport.php → summary() (dayPct)',
  },
  dayTotalPct: {
    f: 2, n: 1, src: ['prodDayAll', 'planDayAll'],
    tech: ['production.actual_quantity · SUM · date = {date}', 'machine_plans.target_quantity · SUM · date = {date}'],
    where: 'src/Service/ManagementReport.php → summary() (totals.pct)',
  },
  orderStepsPct: {
    f: 1, n: 2, src: ['orderWos', 'prodOrderWos'],
    tech: ['work_orders.target_quantity · order = {orderNo}', 'production.actual_quantity · SUM GROUP BY work_order_id'],
    where: ['src/Service/ManagementReport.php → summary() (Yönetim Raporu)', 'public/js/modules/salesReports.js → genelYuzde (Satış Raporları)'],
  },
  orderAvgPct: {
    f: 1, n: 2, src: ['salesOrdersOpen'],
    tech: ["orders · source = 'satis' · shipped_at IS NULL · status <> 'Tamamlandı'"],
    where: 'src/Service/ManagementReport.php → summary() (orders.avgPct)',
  },

  // ---------- İş Emirleri (public/js/modules/workOrders.js) ----------
  woProgress: {
    f: 1, n: 2, src: ['prodWo', 'woTarget'],
    tech: ['production.actual_quantity · SUM · work_order = {label}', 'work_orders.target_quantity'],
    where: ['public/js/modules/workOrders.js (İş Emirleri)', 'public/js/modules/_orderReport.js (Satış Siparişleri detay)'],
  },
  orderQtyPct: {
    f: 1, n: 2, src: ['orderWos', 'prodOrderWos'],
    tech: ['work_orders.target_quantity · order = {orderNo}', 'production.actual_quantity · SUM GROUP BY work_order_id'],
    where: 'public/js/modules/workOrders.js → summaryOf()',
  },
  stepPct: {
    f: 1, n: 2, src: ['prodStepWos', 'stepTarget'],
    tech: ['production.actual_quantity · SUM · work_order IN ({labels})', 'work_orders.target_quantity · SUM · sequence = {seq}'],
    where: 'public/js/modules/workOrders.js → stepsOf() / buildStep()',
  },

  // ---------- Üretim Girişi (public/js/modules/production.js) ----------
  woProgressEntry: {
    f: 2, n: 2, src: ['prodWo', 'woTarget'],
    tech: ['production.actual_quantity · SUM · work_order = {label}', 'work_orders.target_quantity'],
    where: 'public/js/modules/production.js → paintProgress()',
  },
  shiftHeaderPct: {
    f: 2, n: 2, src: ['prodShift', 'planDayAll', 'workingHours'],
    tech: ['production.actual_quantity · SUM · date = {date} · shift = {shiftDb}', 'machine_plans.target_quantity × shiftRatio (working_hours)'],
    where: ['public/js/modules/production.js → render() (gunPct)', 'public/js/core/capacity.js → shiftTarget()'],
  },

  // ---------- Satış Siparişleri / Üretim Siparişleri ----------
  orderLastStepPct: {
    f: 1, n: 2, src: ['lastStepProd', 'lastStepTarget'],
    tech: ['production.actual_quantity · SUM · work_order.sequence = MAX(sequence) · order = {orderNo}', 'work_orders.target_quantity · SUM · sequence = MAX(sequence)'],
    where: 'public/js/modules/_orderReport.js → orderSummary()',
  },
  orderRouteLastStepPct: {
    f: 1, n: 2, src: ['lastStepProd', 'orderQty', 'routeLast'],
    tech: ['production.actual_quantity · SUM · work_order.sequence = {seq} · order = {orderNo}', 'orders.target_quantity', 'routes.sequence · MAX · product_code'],
    where: 'public/js/modules/orders.js → summary()',
  },

  // ---------- Üretim Panosu / Verimlilik / Üretim Raporu ----------
  dayPlanPct: {
    f: 1, n: 2, src: ['prodDay', 'planDay'],
    tech: ['production.actual_quantity · SUM · work_order = {label} · date = {date}', 'machine_plans.target_quantity · work_order = {label} · date = {date}'],
    where: ['public/js/modules/uretimPanosu.js → dayRecords()', 'public/js/modules/verimlilik.js → compute()'],
  },
  dayPlanTotalPct: {
    f: 1, n: 2, src: ['prodDayPlanned', 'planDayAll'],
    tech: ['production.actual_quantity · SUM · date = {date} · work_order ∈ machine_plans(date)', 'machine_plans.target_quantity · SUM · date = {date}'],
    where: 'public/js/modules/uretimPanosu.js → render()',
  },
  periodPlanPct: {
    f: 1, n: 2, src: ['prodPeriodPlanned', 'planPeriod'],
    tech: ['production.actual_quantity · SUM · (date, work_order) ∈ machine_plans', 'machine_plans.target_quantity · SUM · date ∈ [{from}, {to}] · work_order_id IS NOT NULL'],
    where: 'public/js/modules/verimlilik.js → compute()',
  },
  periodAllPct: {
    f: 2, n: 2, src: ['prodPeriodAll', 'planPeriodAll'],
    tech: ['production.actual_quantity · SUM · date ∈ [{from}, {to}]', 'machine_plans.target_quantity · SUM · date ∈ [{from}, {to}]'],
    where: 'public/js/modules/uretimRaporu.js → compute()',
  },
  scrapPct: {
    f: 1, n: 1, src: ['prodPeriodScrap'],
    tech: ['production.scrap_quantity · SUM · date ∈ [{from}, {to}]', 'production.actual_quantity · SUM · date ∈ [{from}, {to}]'],
    where: 'public/js/modules/uretimRaporu.js → compute()',
  },

  // ---------- Genel Bakış / Kapasiteler / Görev Takibi / Operatör Performans ----------
  wcLoad: {
    f: 2, n: 2, src: ['planWeek', 'capacityDom'],
    tech: ['machine_plans.target_quantity · SUM · work_center = {name} · date ∈ [{from}, {to}]', 'capacities.capacity · product_code = {code} · work_center = {name} (× 5)'],
    where: 'public/js/modules/dashboard.js → workCenterLoad()',
  },
  bottleneckRel: {
    f: 2, n: 2, src: ['routesCaps'],
    tech: ['routes (sequence, work_center, operation, is_active) · product_code = {code}', 'capacities.capacity · MIN(adımlar)'],
    where: ['public/js/modules/dashboard.js → render() (bnRows)', 'public/js/core/bottleneck.js → productBottleneck()'],
  },
  riskFinalWoPct: {
    f: 1, n: 2, src: ['prodFinalWo', 'woTarget'],
    tech: ['production.actual_quantity · SUM · work_order = {label}', 'work_orders.target_quantity · sequence = MAX(sequence) · order = {orderNo}'],
    where: ['public/js/modules/dashboard.js → render() (risky)', 'public/js/core/eta.js → estimateCompletion()'],
  },
  machineRemainingShare: {
    f: 2, n: 2, src: ['openWoRemaining'],
    tech: ['work_orders.target_quantity − SUM(production.actual_quantity) · status = Aktif · work_center = {name} · kalan > 0'],
    where: 'public/js/modules/capacities.js → makineDurumu() / machineCard()',
  },
  taskCompletion: {
    f: 1, n: 1, src: ['taskRatio'],
    tech: ['tasks.completion_ratio (0–1) × 100'],
    where: 'public/js/modules/tasks.js → tabTasks()',
  },
  operatorTargetPct: {
    f: 1, n: 2, src: ['prodOperator'],
    tech: ['production.actual_quantity · SUM · operator = {name} · {period}', 'production.target_quantity · SUM · operator = {name} · {period}'],
    where: 'public/js/modules/operators.js → renderPerf()',
  },
};
