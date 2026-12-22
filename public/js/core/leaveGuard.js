// Kaydedilmemiş değişiklik koruması.
// Bir ekran "çıkarsam kaybolacak kaç şey var?" sorusunu setLeaveGuard ile kaydeder (0 = yok).
// - Kabuk (index.html) başka sayfaya geçmeden önce confirmLeave() ile sorar; vazgeçilirse adres
//   geri alınır ve ekran olduğu gibi kalır.
// - Sekme/pencere kapanırken ya da sayfa yenilenirken tarayıcının kendi uyarısı çıkar.
// Ekran sayfadan kalkınca (container.isConnected false) koruma kendiliğinden düşer.
import { t } from './i18n.js';
import { confirmDialog } from './states.js';

let guard = null;   // { count: () => number, container: Element }

export function setLeaveGuard(container, count) { guard = { container, count }; }

function pending() {
  if (!guard) return 0;
  if (!guard.container.isConnected) { guard = null; return 0; }
  try { return Number(guard.count()) || 0; } catch { return 0; }
}

// Sayfa değişmeden önce: kaybolacak bir şey yoksa ya da kişi "çık" derse true.
export async function confirmLeave() {
  const n = pending();
  if (!n) return true;
  const ok = await confirmDialog({
    title: t('leave.title'), body: t('leave.body', { n }),
    confirmLabel: t('leave.confirm'), cancelLabel: t('leave.stay'), danger: true,
  });
  if (ok) guard = null;
  return ok;
}

window.addEventListener('beforeunload', (e) => {
  if (!pending()) return;
  e.preventDefault();
  e.returnValue = '';   // eski tarayıcılar için
});
