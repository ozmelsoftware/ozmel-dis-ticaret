# Brief — Kullanıcı yetkisi: Yazma / Salt okuma (17 Aralık)

Branch: `mel-kullanici-rol` (`krc-port`'tan). İstek: Oytun — "kullanıcıların salt okuma ya da
yazma izinleri ayarlanması gerekiyor" (Yönetim Raporu linkini açacak yöneticiler için).

## Mevcut durum (değişiklikten önce)

- `users.role` v1 şemasından gelen `ENUM('editor','viewer')` — **şema değişikliği yok**.
- BE: tüm yazma uçları `Context::isEditor()` ile korunuyordu (33 controller); salt-okuma
  controller'larında yazma metodu yok.
- FE: düzenleme düğmeleri `window.SESSION_ROLE` (girişte `sessionRole`) ile gizleniyordu.
- Eksik: Kullanıcı Yönetimi her hesabı `editor` açıyordu, yetki seçilemiyordu.

## Yapılan

| # | İş |
|---|---|
| 1 | Kullanıcı Yönetimi: listede **Yetki** sütunu; yeni / düzenle formunda **Yazma / Salt okuma** seçimi (yeni hesapta varsayılan salt okuma). |
| 2 | BE kuralları: kendi yetkini değiştiremezsin; son etkin yazma yetkili kullanıcı salt okumaya çekilemez / pasife alınamaz; yetki değişince kullanıcının oturumları kapanır (yeni yetkiyle yeniden girer). |
| 3 | Router: kaynakta olmayan yazma işlemi 500 yerine **405 NOT_SUPPORTED**. |
| 4 | Salt okumada görünen son kısayol (İş Emirleri → "+ Üretim Girişi") gizlendi; `err.READ_ONLY` metni netleşti. |

Doğrulama: salt okuma kullanıcısıyla tüm API kaynaklarına ekle / güncelle / sil denendi —
hepsi `READ_ONLY` ya da `NOT_SUPPORTED`; 12 ana ekranda açık yazma düğmesi kalmadı.

## Kapsam dışı

- Modül bazlı yetki matrisi (ör. operatör yalnız Üretim Girişi) — kullanıcı başına iki seviye.
- v1 (index.html) aynı `users` tablosunu kullanır; v1'de `viewer` zaten salt okumadır.
