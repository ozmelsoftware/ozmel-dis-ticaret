<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Db;
use App\Core\Response;
use App\Dto\Task;
use App\Dto\TaskEvent;
use App\Repository\TaskEventRepository;
use App\Repository\TaskPersonRepository;
use App\Repository\TaskRepository;
use App\Validator\TaskValidator;
use RuntimeException;

/**
 * Yetki + dogrulama + yanit. Is mantigi Repository'de, SQL burada YOK.
 * Sorumlular task_people'a FK (paylasimli dizin); atama bagi opsiyonel.
 *
 * Gorev gecmisi (task_events, migration 061 — docs/yeni-tasarim-brief.md ekran 23):
 * olusturma ve guncelleme ayni transaction'da gecmis satiri da yazar (degisen her alan icin
 * bir 'degisti'); GET tasks/{id}?op=gecmis gecmisi, POST tasks/{id}?op=not not ekler.
 */
final class TaskController
{
    /** Gecmiste izlenen sutunlar → API alan adi. */
    private const IZLENEN = [
        'status' => 'status', 'completion_ratio' => 'completionRatio', 'due_date' => 'dueDate',
        'priority' => 'priority', 'primary_assignee_id' => 'primaryAssigneeId',
        'secondary_assignee_id' => 'secondaryAssigneeId', 'description' => 'description',
        'department' => 'department', 'sequence' => 'sequence', 'notes' => 'notes',
    ];
    private const NOT_UZUNLUK = 5000;

    private TaskRepository $repo;
    private TaskEventRepository $events;

    public function __construct(private Context $ctx)
    {
        $this->repo = new TaskRepository($ctx);
        $this->events = new TaskEventRepository($ctx);
    }

    public function index(array $query): never
    {
        $result = $this->repo->paginate(
            (int) ($query['page'] ?? 1),
            (int) ($query['limit'] ?? 50)
        );

        // Liste icin not sayisi ("n not"); gecmis tablosundan, gorev satirina dokunmadan.
        $notlar = $this->events->noteCounts();
        $rows = array_map(static fn(array $g) => $g + ['noteCount' => $notlar[$g['id']] ?? 0], Task::fromRows($result['rows']));
        Response::ok(
            $rows,
            ['page' => (int) ($query['page'] ?? 1), 'total' => $result['total']]
        );
    }

    public function show(int $id): never
    {
        $row = $this->repo->find($id);
        if ($row === null) {
            Response::fail(404, 'Gorev bulunamadi');
        }
        Response::ok(Task::fromRow($row));
    }

    public function store(array $input): never
    {
        $this->requireEditor();

        $v = (new TaskValidator())->validate($input, isCreate: true);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }
        $this->requireKnownPeople($input);

        $cols = Task::toColumns($input);
        $id = Db::transaction(function () use ($cols): int {
            $id = $this->repo->create($cols);
            $this->events->add($id, 'olusturdu', null, null, $cols['due_date'] ?? null);
            return $id;
        });
        Response::created(Task::fromRow($this->repo->find($id)));
    }

    public function update(int $id, array $input): never
    {
        $this->requireEditor();

        $v = (new TaskValidator())->validate($input, isCreate: false);
        if ($v->fails()) {
            Response::invalid($v->errors());
        }
        $this->requireKnownPeople($input);

        try {
            Db::transaction(function () use ($id, $input): void {
                $once = $this->repo->find($id);
                $this->repo->update($id, Task::toColumns($input), $input['updatedAt'] ?? null);
                $sonra = $this->repo->find($id);
                if ($once === null || $sonra === null) {
                    return;
                }
                foreach (self::IZLENEN as $col => $alan) {
                    $a = self::metin($col, $once[$col] ?? null);
                    $b = self::metin($col, $sonra[$col] ?? null);
                    if ($a !== $b) {
                        $this->events->add($id, 'degisti', $alan, $a, $b);
                    }
                }
            });
        } catch (RuntimeException $e) {
            if ($e->getMessage() === 'NOT_FOUND') {
                Response::fail(404, 'Gorev bulunamadi');
            }
            if ($e->getMessage() === 'STALE') {
                Response::fail(409, 'Bu kayit siz acdiktan sonra baskasi tarafindan degistirildi. Sayfayi yenileyip tekrar deneyin.', 'STALE');
            }
            throw $e;
        }

        Response::ok(Task::fromRow($this->repo->find($id)));
    }

    public function destroy(int $id): never
    {
        $this->requireEditor();

        if (!$this->repo->delete($id)) {
            Response::fail(404, 'Gorev bulunamadi');
        }
        Response::ok(['id' => $id]);
    }

    /** GET tasks/{id}?op=gecmis — notlar + degisiklikler (en yenisi ustte), olusturan/guncelleyen. */
    public function history(int $id): never
    {
        if ($this->repo->find($id) === null) {
            Response::fail(404, 'Gorev bulunamadi');
        }
        $k = $this->events->taskPeople($id);
        Response::ok(TaskEvent::fromRows($this->events->forTask($id)), [
            'createdAt' => $k['created_at'] ?? null, 'createdBy' => $k['created_name'] ?? null,
            'updatedAt' => $k['updated_at'] ?? null, 'updatedBy' => $k['updated_name'] ?? null,
        ]);
    }

    /** POST tasks/{id}?op=not — not ekler (yalniz duzenleyici). Gorevin updated_at'i degismez. */
    public function addNote(int $id, array $input): never
    {
        $this->requireEditor();
        if ($this->repo->find($id) === null) {
            Response::fail(404, 'Gorev bulunamadi');
        }
        $body = trim((string) ($input['body'] ?? ''));
        if ($body === '') {
            Response::invalid(['body' => 'Not bos olamaz']);
        }
        if (mb_strlen($body) > self::NOT_UZUNLUK) {
            Response::invalid(['body' => 'Not en fazla ' . self::NOT_UZUNLUK . ' karakter olabilir']);
        }
        $this->events->add($id, 'not', null, null, null, $body);
        Response::created(TaskEvent::fromRow($this->events->forTask($id)[0]));
    }

    /** Karsilastirma ve kayit icin alan degerinin metin hali (bos = null; oran sondaki sifirsiz). */
    private static function metin(string $col, mixed $v): ?string
    {
        if ($v === null) {
            return null;
        }
        $s = trim((string) $v);
        if ($s === '') {
            return null;
        }
        if ($col === 'completion_ratio' && is_numeric($s)) {
            return rtrim(rtrim(number_format((float) $s, 4, '.', ''), '0'), '.');
        }
        return $s;
    }

    /**
     * Sorumlu kisiler var olmali. Kisi silinince gorevdeki atama FK ile NULL olur; ama acik kalan
     * bir ekran silinmis kisinin id'sini geri gonderebilir — FK hatasi 500 yerine anlamli 422.
     */
    private function requireKnownPeople(array $input): void
    {
        $people = null;
        $errors = [];
        foreach (['primaryAssigneeId' => 'Ana sorumlu', 'secondaryAssigneeId' => 'Yardimci'] as $key => $label) {
            $id = (int) ($input[$key] ?? 0);
            if ($id <= 0) {
                continue;
            }
            $people ??= new TaskPersonRepository($this->ctx);
            if ($people->find($id) === null) {
                $errors[$key] = "$label bulunamadi (silinmis olabilir); listeden yeniden secin";
            }
        }
        if ($errors) {
            Response::invalid($errors);
        }
    }

    private function requireEditor(): void
    {
        if (!$this->ctx->isEditor()) {
            Response::fail(403, 'Bu islem icin duzenleme yetkisi gerekiyor', 'READ_ONLY');
        }
    }
}
