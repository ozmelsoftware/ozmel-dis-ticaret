<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\Holiday;
use App\Repository\HolidayRepository;
use App\Validator\HolidayValidator;

/**
 * Uretim Projeksiyonu tatil gunleri — liste, ekle, sil. Tarih + aciklama.
 * Yetki + dogrulama + yanit; SQL Repository'de.
 */
final class HolidayController
{
    private HolidayRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new HolidayRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 1000)
        );
        Response::ok(
            Holiday::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Tatil gunu bulunamadi');
        }
        Response::ok(Holiday::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new HolidayValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = Holiday::toColumns($input);
        if ($this->repo->dateExists($cols['date'])) {
            Response::invalid(['date' => 'Bu tarih zaten tatil listesinde']);
        }

        $id = $this->repo->create($cols);
        Response::created(Holiday::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Tatil gunu bulunamadi');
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
