// hesapKatalog.js — "Nasıl hesaplandı" kutusunun metrik kataloğu (docs/hesap-kutusu-brief.md).
//
// Tür başına: f = formül satırı sayısı (hk.<tür>.f1..fN), n = not sayısı (hk.<tür>.n1..nN),
// src = sade kaynak anahtarları (hk.src.<ad>), tech = tablo/alan satırları (çevrilmez;
// {değer} ham değerle dolar), where = hesabın yapıldığı dosya/fonksiyon (çevrilmez).
// Başlık her zaman hk.<tür>.t. Metinler i18n.js'te TR + EN.
//
// KURAL: kutu BUGÜNKÜ formülü anlatır. Hesap satırında "// hesapKatalog: <tür>" yorumu
// vardır; formülü değiştiren buradaki ve i18n'deki metni de günceller.

export const KATALOG = {
  // ---------- Yönetim Raporu (BE: src/Service/ManagementReport.php) ----------
  woProgressDay: {
    f: 1, n: 2, src: ['prodWo', 'woTarget'],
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
};
