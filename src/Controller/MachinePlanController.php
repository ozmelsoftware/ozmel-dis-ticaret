<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\MachinePlan;
use App\Repository\MachinePlanRepository;
use App\Validator\MachinePlanValidator;
use RuntimeException;

/**
 * Yetki + dogrulama + yanit. Is mantigi Repository'de, SQL burada YOK.
 */
final class MachinePlanController
{
    private MachinePlanRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new MachinePlanRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 50)
        );

        Response::ok(
            MachinePlan::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Makine plani bulunamadi');
        }
        Response::ok(MachinePlan::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new MachinePlanValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        try {
            $id = $this->repo->create($this->columns($input));
        } catch (\PDOException $e) {
            // 061 uygulanmamissa eski (tarih, makine) tekilligi ikinci is emrini reddeder
            if ($e->getCode() === '23000') {
                Response::fail(409, 'Bu makineye bu gün ikinci iş emri eklenemedi: veritabanında 061 güncellemesi henüz yüklenmemiş.', 'DUPLICATE');
            }
            throw $e;
        }
        $this->recalc($this->repo->find($id));
        Response::created(MachinePlan::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new MachinePlanValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $eski = $this->repo->find($id);
        try {
            $this->repo->update($id, $this->columns($input), $input['updatedAt'] ?? null);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Makine plani bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        } catch (\PDOException $e) {
            // 061: ayni gun ayni makinede ayni is emri iki kez olamaz
            if ($e->getCode() === '23000') {
                Response::fail(409, 'Bu iş emri bu gün bu makinede zaten planlı.', 'DUPLICATE');
            }
            throw $e;
        }

        $this->recalc($this->repo->find($id));
        if ($eski !== null && ((int) $eski['work_center_id'] !== (int) ($this->repo->find($id)['work_center_id'] ?? 0)
                || (string) $eski['date'] !== (string) ($this->repo->find($id)['date'] ?? ''))) {
            $this->recalcShifts($eski);
        }
        Response::ok(MachinePlan::fromRow($this->repo->find($id)));
    }

    /**
     * Gelen targetQuantity = ham hedef (kapasiteden ya da elle) → capacity_target'a da yazilir;
     * target_quantity ardindan recalcTargets ile is emrinde kalan miktara gore tavanlanir (21 Aralik, 060).
     */
    private function columns(array $input): array
    {
        $cols = MachinePlan::toColumns($input);
        if (array_key_exists('target_quantity', $cols) && $this->repo->hasCapacityTarget()) {
            $cols['capacity_target'] = $cols['target_quantity'];
        }
        return $cols;
    }

    private function recalc(?array $row): void
    {
        if ($row !== null && !empty($row['work_order_id'])) $this->repo->recalcTargets((int) $row['work_order_id']);
        $this->recalcShifts($row);
    }

    /**
     * Ortak vardiya hedefi plana bagli (23 Aralik): hucreye is emri eklenince / cikarilinca o
     * makine-gunun iki vardiyasindaki uretim kayitlarinin hedefleri yeniden paylastirilir.
     */
    private function recalcShifts(?array $row): void
    {
        if ($row === null || empty($row['work_center_id']) || empty($row['date'])) return;
        $prod = new \App\Repository\ProductionRepository($this->ctx);
        foreach (['Sabah', 'Öğleden Sonra', 'Mesai'] as $sh) {
            $prod->recalcShiftGroup((int) $row['work_center_id'], (string) $row['date'], $sh);
        }
        // Plandan cikan is emrinin o gunku kayitlari artik gruba girmez → tek basina hedefine doner
        if (!empty($row['work_order_id'])) $prod->recalcTargets((int) $row['work_order_id']);
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        $eski = $this->repo->find($id);
        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Makine plani bulunamadi');
        }
        $this->recalcShifts($eski);   // ortak vardiya hedefi: kalanlar yeniden paylasir (23 Aralik)
        Response::ok(['id' => $id]);
    }

    private function requireEditor(): void
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin duzenleme yetkisi gerekiyor', 'READ_ONLY');
        }
    }
}
