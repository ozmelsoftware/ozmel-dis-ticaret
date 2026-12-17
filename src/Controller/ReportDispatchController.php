<?php
declare(strict_types=1);

namespace App\Controller;

use App\Core\Context;
use App\Core\Response;
use App\Repository\ReportDispatchRepository;

/** Yonetim Raporu e-posta gonderim gunlugu (055) — salt okuma. */
final class ReportDispatchController
{
    public function __construct(private Context $ctx) {}

    public function index(array $query): never
    {
        $rows = (new ReportDispatchRepository($this->ctx))->latest((int) ($query['limit'] ?? 50));
        Response::ok(array_map(static fn(array $r) => [
            'id' => (int) $r['id'], 'reportDate' => (string) $r['report_date'], 'trigger' => (string) $r['trigger_type'],
            'channel' => (string) $r['channel'], 'recipientId' => $r['recipient_id'] !== null ? (int) $r['recipient_id'] : null,
            'address' => (string) $r['address'], 'status' => (string) $r['status'], 'error' => $r['error'],
            'createdAt' => (string) $r['created_at'],
        ], $rows));
    }

    public function show(int $id): never
    {
        Response::fail(404, 'Bulunamadi');
    }
}
