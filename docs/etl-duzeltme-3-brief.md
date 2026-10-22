# Claude Code brief — ETL düzeltme 3: reconcile kilidine tek bir SET NULL istisnası

Staging dry-run (22 Ekim, yedek `qfw_konsol_yedek_2026-10-22`) uzlaştırmayı durdurdu:

```
FK kontrolu (silinecegi olan tablolara gelen baglar):
  routes <- route_variants.route_id (CASCADE)
  work_orders <- machine_plans.work_order_id (SET NULL)
  work_orders <- production.work_order_id (CASCADE)
!!! UZLASTIRMA ATLANDI: beklenmeyen FK (CASCADE disi) — hicbir sey silinmedi
    engel: work_orders <- machine_plans.work_order_id (SET NULL)
```

## Neden oluyor

Yedekte 3 iş emri silinmiş (`mu5bh3lw29xfo`, `munvir9r7w0xv`, `munvisqd58cqe`). Kilit
(`tools/etl.php` ~1069–1081) silinecek tablolara gelen her FK'nın `CASCADE` olmasını şart
koşuyor. `machine_plans.work_order_id` ise **bilerek** `ON DELETE SET NULL` tasarlandı
(`migrations/015_machine_plans.sql` başındaki not: plan kaydı tarih / iş merkezi / ürüne
bağlıdır, iş emri bağı isteğe bağlıdır). Kilit 2 Ekim'de yazıldığında iş emri silme durumu
yoktu; bu FK hiç sınanmadı.

Yedekte bu 3 iş emrine bağlı plan yok. Silme güvenli.

## Karar

**Yalnız bu tek FK** izinli listeye girer. "SET NULL genel olarak serbest" **değil**:
başka her CASCADE dışı FK (başka bir SET NULL, RESTRICT, NO ACTION) eskisi gibi uzlaştırmayı
durdurur. Kilidin amacı korunur; sadece tasarım gereği bildiğimiz bir bağı tanıtıyoruz.

---

## Yapılacaklar

### 1. `tools/etl.php` — kilit (~1069–1081)

- Reconcile bloğundan önce izinli liste tanımla:
  ```php
  // CASCADE disi ama tasarim geregi guvenli FK'lar: "tablo.sutun" => kural
  $reconcileFkAllowed = ['machine_plans.work_order_id' => 'SET NULL'];
  ```
- Döngüdeki koşul:
  - `CASCADE` → geçer (bugünkü gibi)
  - kural `SET NULL` **ve** `"{$fk['table']}.{$fk['column']}"` listede, kuralı da eşleşiyor → geçer;
    `$reconcileReport['setNull'][]` içine `['line' => $line, 'count' => <2. maddedeki sayı>]` ekle
  - diğer her şey → `fkBlocked` + `$blocked = true` (bugünkü gibi)
- `$reconcileReport` başlangıcına `'setNull' => []` ekle.
- Sayım **silme transaction'ından önce** yapılır (dry-run'da da, canlıda da).

### 2. `src/Core/BaseRepository.php` — sayım metodu

SQL yalnız Repository katmanında kalır (CLAUDE.md). `etlReferencingForeignKeys()`'in yanına:

```php
/**
 * Bu tablodaki legacy_id'si listede olan satirlara, $refTable.$refColumn uzerinden
 * bagli kac satir var (tenant kapsamli). Reconcile'da SET NULL ile bagi bosalacak
 * kayitlari raporlamak icin.
 */
public function etlCountReferencing(string $refTable, string $refColumn, array $legacyIds): int
```

- `$legacyIds` boşsa `0` döndür.
- `$refTable` ve `$refColumn` information_schema'dan gelse de SQL'e koymadan önce
  `/^[a-z0-9_]+$/` ile doğrula, uymuyorsa `RuntimeException`.
- Sorgu: `$refTable` satırlarını bu tabloya `id = $refColumn` üzerinden bağla; iki tarafta
  `tenant_id = ?`, bu tabloda `legacy_id IS NOT NULL AND legacy_id IN (…)`. Mevcut
  `etlDeleteByLegacyIds` ile aynı yer tutucu deseni.

### 3. `tools/etl.php` — rapor (~1216–1222)

- "FK kontrolu" listesinde izinli satırın sonuna ` — izinli` ekle.
- `UZLASTIRMA ATLANDI` / silinecekler bloğundan önce, `setNull` boş değilse:
  ```
  SET NULL (izinli): work_orders <- machine_plans.work_order_id — N kaydin is emri bagi bosalir
  ```

### 4. Açıklamalar

Yalnız bu değişikliğin yanlış hale getirdiği iki yorumu güncelle:
- `tools/etl.php` reconcile bloğunun başındaki "FK: … CASCADE degilse DUR" satırı →
  izinli liste istisnasını ekle.
- `etlReferencingForeignKeys()` docblock'undaki "CASCADE disi bir bag varsa silme
  engellenir" → aynı istisna.

---

## Dokunma

- `$refTables` listesi (iş merkezleri referans tablo olarak kalır; yedekte silinmiş 3 eski
  iş merkezi ayrı karar)
- Upsert sırası, rota çakışması (iki tur yazma ile çözülüyor, kod değişikliği gerekmez)
- `tools/etl_web.php`, migration'lar, başka hiçbir dosya
- Biçim, tırnak, mevcut yorumlar (4. maddedeki iki satır dışında)

## Doğrulama

1. `php -l tools/etl.php src/Core/BaseRepository.php` temiz; CI yeşil.
2. Tek commit: `ETL düzeltme 3: reconcile kilidine machine_plans.work_order_id (SET NULL) istisnası`
   → `krc-port`'a push.
3. **Dur.** Raporla: `git show --stat HEAD` ve tam diff.

Staging dry-run'da (dağıtımdan sonra Oytun çalıştıracak) beklenen:
- `UZLASTIRMA ATLANDI` **yok**
- `SET NULL (izinli): … — N kaydin is emri bagi bosalir` satırı var (N büyük ihtimalle 0 ya da 1)
- `SILINECEK (dry-run — geri alindi):` altında: routes 2, capacities 21, work_orders 3,
  machine_plans 1, production 5'e kadar. Production sayısı düşük çıkabilir: iş emri silinince
  bağlı üretim kayıtları CASCADE ile gider ve sayıya girmez (2 Ekim'deki ağaç sayısı farkıyla
  aynı durum).
