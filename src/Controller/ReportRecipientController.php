<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\ReportRecipient;
use App\Repository\ReportRecipientRepository;
use App\Validator\ReportRecipientValidator;
use RuntimeException;

/**
 * Yonetim Raporu alicilari (055) — basit CRUD. Kanal secildiyse adres zorunlu.
 * Silinen alicinin gonderim gunlugu satirlari kalir (recipient_id SET NULL).
 */
final class ReportRecipientController
{
    private ReportRecipientRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new ReportRecipientRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 1000)
        );
        Response::ok(
            ReportRecipient::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Alici bulunamadi');
        }
        Response::ok(ReportRecipient::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new ReportRecipientValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = ReportRecipient::toColumns($input);
        $merged = $cols + ['via_email' => 1, 'via_whatsapp' => 0];
        $c = (new ReportRecipientValidator())->channels($merged);
        if ($c->fails()) {
            Response::invalid($c->errors());
        }

        $id = $this->repo->create($cols);
        Response::created(ReportRecipient::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new ReportRecipientValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        $cols = ReportRecipient::toColumns($input);
        $mevcut = $this->repo->find($id);
        if ($mevcut === null) {
            Response::fail(404, 'Alici bulunamadi');
        }
        $c = (new ReportRecipientValidator())->channels($cols + $mevcut);
        if ($c->fails()) {
            Response::invalid($c->errors());
        }

        try {
            $this->repo->update($id, $cols, $input['updatedAt'] ?? null);
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Alici bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        Response::ok(ReportRecipient::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Alici bulunamadi');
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
