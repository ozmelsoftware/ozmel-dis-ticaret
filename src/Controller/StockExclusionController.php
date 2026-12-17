<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\StockExclusion;
use App\Repository\StockExclusionRepository;
use App\Validator\StockExclusionValidator;
use RuntimeException;

/**
 * Stok hesabinda hammaddeden dusulmeyen uretim gunleri (052) — basit CRUD. Tarih + aciklama.
 * Bu gunlerin uretimi siparisin kalan ihtiyacindan yine dusulur (hesap FE'de, stok.js).
 * Yetki + dogrulama + yanit; SQL Repository'de. Haric kaydi baska tabloca referans
 * verilmez, silme serbest (hard delete).
 */
final class StockExclusionController
{
    private StockExclusionRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new StockExclusionRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 1000)
        );
        Response::ok(
            StockExclusion::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Haric tarih bulunamadi');
        }
        Response::ok(StockExclusion::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new StockExclusionValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = StockExclusion::toColumns($input);
        if ($this->repo->dateExists($cols['date'])) {
            Response::invalid(['date' => 'Bu tarih zaten haric listesinde']);
        }

        $id = $this->repo->create($cols);
        Response::created(StockExclusion::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new StockExclusionValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = StockExclusion::toColumns($input);
        if (isset($cols['date']) && $this->repo->dateExists($cols['date'], $id)) {
            Response::invalid(['date' => 'Bu tarih zaten haric listesinde']);
        }

        try {
            $this->repo->update($id, $cols, $input['updatedAt'] ?? null);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Haric tarih bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        Response::ok(StockExclusion::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Haric tarih bulunamadi');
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
