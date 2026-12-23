<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\Production;
use App\Repository\ProductionRepository;
use App\Validator\ProductionValidator;
use RuntimeException;

/**
 * Yetki + dogrulama + yanit. Is mantigi Repository'de, SQL burada YOK.
 */
final class ProductionController
{
    private ProductionRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new ProductionRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 50)
        );

        Response::ok(
            Production::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Uretim kaydi bulunamadi');
        }
        Response::ok(Production::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new ProductionValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $id = $this->repo->create($this->columns($input));
        $this->recalc((int) $this->repo->find($id)['work_order_id']);
        Response::created(Production::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new ProductionValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $eski = $this->repo->find($id);
        try {
            $this->repo->update($id, $this->columns($input), $input['updatedAt'] ?? null);
        } catch (\PDOException $e) {
            // 1062: operator degisince (is emri, tarih, vardiya, operator) baska kayitla cakisti.
            if (($e->errorInfo[1] ?? null) === 1062) {
                Response::fail(409, 'Bu operatorun bu is emri icin ayni tarih ve vardiyada zaten kaydi var. O kaydi duzenleyin ya da silin.', 'DUPLICATE');
            }
            throw $e;
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Uretim kaydi bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        $yeni = $this->repo->find($id);
        $this->recalc((int) $yeni['work_order_id']);
        if ($eski !== null && (int) $eski['work_order_id'] !== (int) $yeni['work_order_id']) {
            $this->recalc((int) $eski['work_order_id']);
        }
        // Kayit baska gune / vardiyaya / is emrine tasindiysa eski vardiya grubu da yeniden (23 Aralik)
        $eg = $this->repo->shiftGroupOf($eski);
        if ($eg !== null && $eg !== $this->repo->shiftGroupOf($yeni)) $this->repo->recalcShiftGroup(...$eg);
        Response::ok(Production::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        $eski = $this->repo->find($id);
        $eg = $this->repo->shiftGroupOf($eski);
        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Uretim kaydi bulunamadi');
        }
        if ($eski !== null) $this->recalc((int) $eski['work_order_id']);
        if ($eg !== null) $this->repo->recalcShiftGroup(...$eg);   // grupta kalan is emirleri (23 Aralik)
        Response::ok(['id' => $id]);
    }

    /**
     * Gelen targetQuantity = kapasiteden gelen vardiya hedefi → capacity_target'a da yazilir;
     * target_quantity ardindan recalcTargets ile is emrinde kalan miktara gore tavanlanir (18 Aralik).
     */
    private function columns(array $input): array
    {
        $cols = Production::toColumns($input);
        if (array_key_exists('target_quantity', $cols) && $this->repo->hasCapacityTarget()) {
            $cols['capacity_target'] = $cols['target_quantity'];
        }
        return $cols;
    }

    private function recalc(int $workOrderId): void
    {
        if ($workOrderId <= 0) return;
        $this->repo->recalcTargets($workOrderId);
        // Plan gunluk hedefi de bu is emrinin uretimine bagli (060): onceki gun uretimi degisince sonraki planlar
        (new \App\Repository\MachinePlanRepository($this->ctx))->recalcTargets($workOrderId);
    }

    private function requireEditor(): void
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin duzenleme yetkisi gerekiyor', 'READ_ONLY');
        }
    }
}
