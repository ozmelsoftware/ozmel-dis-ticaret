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

## Kullanıcı yönetimi yetkisi (Oytun, 17 Aralık)

Kullanıcı açıp yetki değiştirebilecek 3 kişi; biri sistem admini. `users.role` ENUM'una
dokunulmaz (v1 ortak); ayrı sütun `users.admin_level` (**migration 056**, yüksek risk):

| Seviye | Kim | Ne yapar |
|---|---|---|
| 2 Sistem admini | emreozmel | Her şey + yönetici atar / kaldırır. Seviye 2 arayüzden verilmez (yalnız DB). |
| 1 Yönetici | meliherten, oytunozmel | Kullanıcı açar, yazma / salt okuma verir, şifre sıfırlar — yalnız yönetici olmayanlara. |
| 0 | diğerleri | Kullanıcı listesini görür, değiştiremez. |

Kurallar: herkes yalnız kendinden düşük seviyedekilere dokunur (kendi hesabında yalnız ad);
yönetici en az `editor` olmalı; kendi yetkini / yöneticiliğini değiştiremezsin.
056 başlangıç atamasını kullanıcı adıyla yapar (hiç atama yoksa).

**Sıra:** 056 kod yüklenmeden ÖNCE çalışmalı — yoksa Kullanıcı Yönetimi ve `/me` hata verir.

## Kullanıcı adı güncelleme ve kaldırma (Oytun, 17 Aralık)

- Düzenle'de **Kullanıcı Adı** değiştirilebilir (benzersiz; kurallar yeni hesaptakiyle aynı). Şifre değişmez.
- **Kaldır**: onaylı, kalıcı. Yalnız yöneticiler, yalnız kendinden düşük seviyedekileri; kendini ve
  son yazma yetkiliyi kaldıramazsın. Oturumları da silinir. `users`'a FK yok — girdiği kayıtlar
  kalır (created_by yalnız id). `users` v1 ile ortak: kaldırılan kişi eski sürüme de giremez.
  Geçici durdurma için Pasif hâlâ var.

## Kapsam dışı

- Modül bazlı yetki matrisi (ör. operatör yalnız Üretim Girişi) — kullanıcı başına iki seviye.
- v1 (index.html) aynı `users` tablosunu kullanır; v1'de `viewer` zaten salt okumadır.
