<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\User;
use App\Repository\UserRepository;
use App\Validator\UserValidator;
use RuntimeException;

/**
 * Kullanici Yonetimi — hesap yonetimi + yetki: 'editor' (yazma) | 'viewer' (salt okuma).
 * Kurallar (17 Aralik): kendi yetkinizi degistiremez / kendinizi pasife alamazsiniz;
 * son etkin yazma yetkili kullanici salt okumaya cekilemez ya da pasife alinamaz.
 * Yetki degisince kullanicinin oturumlari kapanir (yeni yetkiyle yeniden girer).
 *
 * Kullanici yonetimi (056 admin_level; Oytun, 17 Aralik):
 *   - Kullanici acma / duzenleme / sifre sifirlama yalniz yoneticiler (admin_level >= 1).
 *   - Bir yonetici yalniz kendinden DUSUK seviyedeki kullanicilara dokunur; kendi hesabinda
 *     yalniz ad ve sifre. Yonetici (1) digerlerine ve sistem adminine (2) dokunamaz.
 *   - Yonetici atamayi / kaldirmayi yalniz sistem admini yapar; seviye 2 arayuzden verilmez.
 *   - Yonetici en az 'editor' olmalidir.
 * Kimlik kaynagi v1 ile paylasilan `users`/`sessions` tablolaridir.
 *
 * Rotalar:
 *   GET  api/users                 liste (password_hash donmez)
 *   POST api/users                 yeni kullanici (parola hash'lenir)
 *   POST api/users/{id}?op=guncelle ad, kullanici adi, durum, yetki, yoneticilik
 *   POST api/users/{id}?op=sil      kaldir (17 Aralik)
 *   POST api/users/{id}?op=sifre    sifre sifirlama
 */
final class UserController
{
    private UserRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new UserRepository($ctx);
    }

    public function index(array $query): never
    {
        $rows = $this->repo->all();
        Response::ok(User::fromRows($rows), ['total' => count($rows)]);
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Kullanici bulunamadi');
        }
        Response::ok(User::fromRow($row));
    }

    public function store(array $input): never
    {
        $ben = $this->requireUserAdmin();

        $v = (new UserValidator())->validate($input, mode: 'create');
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $username = trim((string) ($input['username'] ?? ''));
        if ($this->repo->usernameExists($username)) {
            Response::invalid(['username' => 'Bu kullanici adi zaten alinmis']);
        }

        $role = in_array($input['role'] ?? null, User::ROLES, true) ? (string) $input['role'] : 'viewer';
        $adminLevel = (int) ($input['adminLevel'] ?? 0);
        if ($adminLevel > 0 && (int) $ben['admin_level'] < 2) {
            Response::fail(403, 'Yonetici atamayi yalniz sistem admini yapabilir', 'NOT_SYSTEM_ADMIN');
        }
        if ($adminLevel > 0 && $role !== 'editor') {
            Response::invalid(['adminLevel' => 'Yonetici olacak kullanicinin yazma yetkisi olmali']);
        }
        $hash = password_hash((string) $input['password'], PASSWORD_DEFAULT);
        $id = $this->repo->create(
            $username,
            $hash,
            trim((string) ($input['displayName'] ?? '')),
            $role,
            $adminLevel
        );

        Response::created(User::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $ben = $this->requireUserAdmin();

        $v = (new UserValidator())->validate($input, mode: 'update');
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        // Kendi hesabini pasife alma engeli — yoneticinin kendini kilitlemesini onler.
        if ($id === $this->ctx->userId
            && array_key_exists('isActive', $input)
            && (int) (bool) $input['isActive'] === 0) {
            Response::invalid(['isActive' => 'Kendi hesabinizi pasife alamazsiniz']);
        }

        $cols = User::toColumns($input);
        $mevcut = $this->repo->find($id);
        if ($mevcut === null) {
            Response::fail(404, 'Kullanici bulunamadi');
        }
        $this->requireCanManage($ben, $mevcut);
        if (isset($cols['username']) && $cols['username'] !== $mevcut['username']
            && $this->repo->usernameExists($cols['username'], $id)) {
            Response::invalid(['username' => 'Bu kullanici adi zaten alinmis']);
        }
        if ($id === $this->ctx->userId && isset($cols['role']) && $cols['role'] !== $mevcut['role']) {
            Response::invalid(['role' => 'Kendi yetkinizi degistiremezsiniz']);
        }
        if ($id === $this->ctx->userId && isset($cols['admin_level']) && $cols['admin_level'] !== (int) $mevcut['admin_level']) {
            Response::invalid(['adminLevel' => 'Kendi yonetim yetkinizi degistiremezsiniz']);
        }
        if (isset($cols['admin_level']) && $cols['admin_level'] !== (int) $mevcut['admin_level'] && (int) $ben['admin_level'] < 2) {
            Response::fail(403, 'Yonetici atamayi yalniz sistem admini yapabilir', 'NOT_SYSTEM_ADMIN');
        }
        $sonRol = $cols['role'] ?? $mevcut['role'];
        $sonAdmin = $cols['admin_level'] ?? (int) $mevcut['admin_level'];
        if ($sonAdmin > 0 && $sonRol !== 'editor') {
            Response::invalid(['role' => 'Yoneticinin yazma yetkisi olmali; once yoneticiligini kaldirin']);
        }
        $rolDusuyor = isset($cols['role']) && $cols['role'] !== 'editor' && $mevcut['role'] === 'editor';
        $pasifOluyor = isset($cols['is_active']) && $cols['is_active'] === 0 && (int) $mevcut['is_active'] === 1;
        if ($id === $this->ctx->userId && isset($cols['role']) && $cols['role'] !== $mevcut['role']) {
            Response::invalid(['role' => 'Kendi yetkinizi degistiremezsiniz']);
        }
        if (($rolDusuyor || $pasifOluyor) && $mevcut['role'] === 'editor' && (int) $mevcut['is_active'] === 1
            && $this->repo->activeEditorCount() <= 1) {
            Response::invalid([$rolDusuyor ? 'role' : 'isActive' => 'Son yazma yetkili kullanici; once baska birine yazma yetkisi verin']);
        }
        try {
            $this->repo->updateProfile($id, $cols, $input['updatedAt'] ?? null);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Kullanici bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        Response::ok(User::fromRow($this->repo->find($id)));
    }

    /** POST api/users/{id}?op=sifre — router bu op'u resetPassword'a yonlendirir. */
    public function resetPassword(int $id, array $input): never
    {
        $ben = $this->requireUserAdmin();
        $hedef = $this->repo->find($id);
        if ($hedef === null) {
            Response::fail(404, 'Kullanici bulunamadi');
        }
        $this->requireCanManage($ben, $hedef);

        $v = (new UserValidator())->validate($input, mode: 'password');
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $hash = password_hash((string) $input['password'], PASSWORD_DEFAULT);
        if (!$this->repo->resetPassword($id, $hash)) {
            Response::fail(404, 'Kullanici bulunamadi');
        }

        Response::ok(['id' => $id]);
    }

    /**
     * Kullaniciyi kaldir (17 Aralik). Yalniz yoneticiler, yalniz kendinden dusuk seviyedekileri;
     * kendini kaldiramaz; son etkin yazma yetkili kaldirilamaz. Oturumlari da silinir.
     * users tablosu v1 ile ortak: kaldirilan kullanici v1'e de giremez.
     */
    public function destroy(int $id): never
    {
        $ben = $this->requireUserAdmin();
        $hedef = $this->repo->find($id);
        if ($hedef === null) {
            Response::fail(404, 'Kullanici bulunamadi');
        }
        if ($id === $this->ctx->userId) {
            Response::invalid(['_' => 'Kendi hesabinizi kaldiramazsiniz']);
        }
        $this->requireCanManage($ben, $hedef);
        if ($hedef['role'] === 'editor' && (int) $hedef['is_active'] === 1 && $this->repo->activeEditorCount() <= 1) {
            Response::invalid(['_' => 'Son yazma yetkili kullanici kaldirilamaz']);
        }
        $this->repo->deleteUser($id);
        Response::ok(['id' => $id]);
    }

    /** Islemi yapan kullanici yonetici mi (yazma + admin_level >= 1)? Satirini dondurur. */
    private function requireUserAdmin(): array
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin yetkiniz yok', 'READ_ONLY');
        }
        $ben = $this->repo->find($this->ctx->userId);
        if ($ben === null || (int) ($ben['admin_level'] ?? 0) < 1) {
            Response::fail(403, 'Kullanici yonetimi yalniz yoneticilere acik', 'NOT_USER_ADMIN');
        }
        return $ben;
    }

    /** Kendi hesabi ya da kendinden dusuk seviyedeki kullanici. */
    private function requireCanManage(array $ben, array $hedef): void
    {
        if ((int) $hedef['id'] === (int) $ben['id']) {
            return;
        }
        if ((int) ($hedef['admin_level'] ?? 0) >= (int) ($ben['admin_level'] ?? 0)) {
            Response::fail(403, 'Bu kullanicinin hesabini yalniz sistem admini degistirebilir', 'NOT_SYSTEM_ADMIN');
        }
    }
}
