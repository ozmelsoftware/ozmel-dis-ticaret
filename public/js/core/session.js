// Oturumu temizleyip giriş ekranına döner. İki yerden kullanılır: kabuk açılışında jeton
// yokken (index.html) ve API 401 verince (api.js — oturum süresi doldu). Tek kopya olsun
// diye burada.
export function toLogin() {
  // Girişten sonra aynı sayfaya dönülsün (ör. Yönetim Raporu e-postasındaki link). Yalnız
  // uygulama içi hash saklanır; giriş ekranı kullanır ve siler.
  try { if (location.hash && location.hash.length > 1) sessionStorage.setItem('loginNext', location.hash); } catch {}
  localStorage.removeItem('sessionToken');
  localStorage.removeItem('sessionRole');
  localStorage.removeItem('sessionUser');
  location.replace('login.html');
}
