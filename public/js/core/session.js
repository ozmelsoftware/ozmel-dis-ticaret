// Oturumu temizleyip giriş ekranına döner. İki yerden kullanılır: kabuk açılışında jeton
// yokken (index.html) ve API 401 verince (api.js — oturum süresi doldu). Tek kopya olsun
// diye burada.
export function toLogin() {
  localStorage.removeItem('sessionToken');
  localStorage.removeItem('sessionRole');
  localStorage.removeItem('sessionUser');
  location.replace('login.html');
}
