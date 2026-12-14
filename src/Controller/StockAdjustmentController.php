<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\StockAdjustment;
use App\Repository\ProductCodeRepository;
use App\Repository\StockAdjustmentRepository;
use App\Validator\StockAdjustmentValidator;
use RuntimeException;

/**
 * Stok sayim duzeltmeleri (053) — basit CRUD. FE "Sayim" farki (sayilan - sistem net)
 * hesaplayip gonderir; silmek stogu duzeltme oncesine dondurur. Hesap FE'de (stok.js).
 * Yetki + dogrulama + yanit; SQL Repository'de. Duzeltme kaydina baska tablo referans
 * verilmez, silme serbest (hard delete).
 */
final class StockAdjustmentController
{
    private StockAdjustmentRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new StockAdjustmentRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 1000)
        );
        Response::ok(
            StockAdjustment::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Sayim duzeltmesi bulunamadi');
        }
        Response::ok(StockAdjustment::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new StockAdjustmentValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = StockAdjustment::toColumns($input);
        if (isset($cols['product_code_id']) && (new ProductCodeRepository($this->ctx))->find($cols['product_code_id']) === null) {
            Response::invalid(['productCodeId' => 'Malzeme kodu bulunamadi']);
        }

        $id = $this->repo->create($cols);
        Response::created(StockAdjustment::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new StockAdjustmentValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = StockAdjustment::toColumns($input);
        if (isset($cols['product_code_id']) && (new ProductCodeRepository($this->ctx))->find($cols['product_code_id']) === null) {
            Response::invalid(['productCodeId' => 'Malzeme kodu bulunamadi']);
        }

        try {
            $this->repo->update($id, $cols, $input['updatedAt'] ?? null);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Sayim duzeltmesi bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        Response::ok(StockAdjustment::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Sayim duzeltmesi bulunamadi');
        }
        Response::ok(['id' => $id]);
    }

    private function requireEditor(): void
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin duzenleme yetkisi gerekiyor', 'READ_ONLY');
        }
    }
}
