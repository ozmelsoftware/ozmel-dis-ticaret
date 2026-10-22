<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Dto\ProjectionDecision;
use App\Repository\ProjectionDecisionRepository;
use App\Repository\WorkCenterRepository;
use App\Validator\ProjectionDecisionValidator;
use RuntimeException;

/**
 * Uretim Projeksiyonu dagilim kararlari — liste, ekle-ya-da-guncelle, sil.
 * Dogal anahtar (order_id, sequence): ayni siparis+sira icin ikinci kayit yerine
 * mevcut karar guncellenir. Yetki + dogrulama + yanit; SQL Repository'de.
 */
final class ProjectionDecisionController
{
    private ProjectionDecisionRepository $repo;

    public function __construct(private Context $ctx)
    {
        $this->repo = new ProjectionDecisionRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 1000)
        );
        Response::ok(
            ProjectionDecision::fromRows($result['rows']),
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Karar bulunamadi');
        }
        Response::ok(ProjectionDecision::fromRow($row));
    }

    /** Ekle-ya-da-guncelle: (order_id, sequence) varsa gunceller, yoksa ekler. */
    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new ProjectionDecisionValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }

        // distribution anahtarlari gercek is merkezi id'si olmali (istemciye guvenme).
        $dist = $input['distribution'] ?? [];
        if (is_array($dist) && $dist !== []) {
            $valid = (new WorkCenterRepository($this->ctx))->idSet();
            foreach (array_keys($dist) as $wcId) {
                if (!isset($valid[(int) $wcId])) {
                    Response::invalid(['distribution' => "Dagilimda gecersiz is merkezi: {$wcId}"]);
                }
            }
        }

        $cols = ProjectionDecision::toColumns($input);
        $existing = $this->repo->findByOrderSeq((int) $cols['order_id'], (float) $cols['sequence']);
        if ($existing !== null) {
            $this->repo->update((int) $existing['id'], $cols, null);
            Response::ok(ProjectionDecision::fromRow($this->repo->find((int) $existing['id'])));
        }

        $id = $this->repo->create($cols);
        Response::created(ProjectionDecision::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Karar bulunamadi');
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
