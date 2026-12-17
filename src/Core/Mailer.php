<?php
declare(strict_types=1);

namespace App\Core;

use RuntimeException;

/**
 * Kucuk SMTP istemcisi (bagimlilik yok). config.php 'mail' anahtari:
 *   host, port, secure ('ssl' | 'tls' | ''), user, pass, from, from_name
 * HTML e-posta (UTF-8, base64). Hata olursa RuntimeException (mesaj ekrana/gunluge gider).
 */
final class Mailer
{
    /** @var resource|null */
    private $sock = null;

    public function __construct(private array $cfg)
    {
        foreach (['host', 'port', 'from'] as $k) {
            if (empty($cfg[$k])) {
                throw new RuntimeException("E-posta ayari eksik: mail.$k");
            }
        }
    }

    public static function fromConfig(): ?self
    {
        $config = require dirname(__DIR__, 2) . '/config.php';
        $mail = $config['mail'] ?? null;
        return is_array($mail) && !empty($mail['host']) ? new self($mail) : null;
    }

    public function send(string $to, string $subject, string $html): void
    {
        $this->connect();
        try {
            $this->cmd('MAIL FROM:<' . $this->cfg['from'] . '>', [250]);
            $this->cmd('RCPT TO:<' . $to . '>', [250, 251]);
            $this->cmd('DATA', [354]);
            $fromName = '=?UTF-8?B?' . base64_encode((string) ($this->cfg['from_name'] ?? 'Ozmel')) . '?=';
            $headers = [
                'Date: ' . date('r'),
                'From: ' . $fromName . ' <' . $this->cfg['from'] . '>',
                'To: <' . $to . '>',
                'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
                'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . (explode('@', $this->cfg['from'])[1] ?? 'ozmel') . '>',
                'MIME-Version: 1.0',
                'Content-Type: text/html; charset=UTF-8',
                'Content-Transfer-Encoding: base64',
            ];
            $body = implode("\r\n", $headers) . "\r\n\r\n" . rtrim(chunk_split(base64_encode($html)));
            $this->write($body . "\r\n.");
            $this->expect([250]);
        } finally {
            $this->quit();
        }
    }

    private function connect(): void
    {
        $secure = strtolower((string) ($this->cfg['secure'] ?? ''));
        $host = ($secure === 'ssl' ? 'ssl://' : '') . $this->cfg['host'];
        $errno = 0; $errstr = '';
        $sock = @stream_socket_client($host . ':' . (int) $this->cfg['port'], $errno, $errstr, 20);
        if ($sock === false) {
            throw new RuntimeException("SMTP sunucusuna baglanilamadi ({$this->cfg['host']}:{$this->cfg['port']}): $errstr");
        }
        stream_set_timeout($sock, 20);
        $this->sock = $sock;
        $this->expect([220]);
        $ehlo = 'EHLO ' . (gethostname() ?: 'localhost');
        $this->cmd($ehlo, [250]);
        if ($secure === 'tls') {
            $this->cmd('STARTTLS', [220]);
            if (!stream_socket_enable_crypto($this->sock, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                throw new RuntimeException('SMTP TLS baslatilamadi');
            }
            $this->cmd($ehlo, [250]);
        }
        if (!empty($this->cfg['user'])) {
            $this->cmd('AUTH LOGIN', [334]);
            $this->cmd(base64_encode((string) $this->cfg['user']), [334]);
            $this->cmd(base64_encode((string) ($this->cfg['pass'] ?? '')), [235]);
        }
    }

    private function quit(): void
    {
        if ($this->sock) {
            @fwrite($this->sock, "QUIT\r\n");
            @fclose($this->sock);
            $this->sock = null;
        }
    }

    private function cmd(string $line, array $ok): string
    {
        $this->write($line);
        return $this->expect($ok);
    }

    private function write(string $data): void
    {
        // Nokta ile baslayan satirlar (SMTP seffafligi) — yalniz govdede olur, base64'te olmaz.
        if (fwrite($this->sock, $data . "\r\n") === false) {
            throw new RuntimeException('SMTP yazma hatasi');
        }
    }

    private function expect(array $ok): string
    {
        $resp = '';
        while (($line = fgets($this->sock, 1024)) !== false) {
            $resp .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }
        $code = (int) substr($resp, 0, 3);
        if (!in_array($code, $ok, true)) {
            throw new RuntimeException('SMTP hatasi: ' . trim($resp ?: 'yanit yok'));
        }
        return $resp;
    }
}
