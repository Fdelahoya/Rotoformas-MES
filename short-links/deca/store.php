<?php
declare(strict_types=1);

final class DecaStore
{
    private PDO $db;
    private string $base;
    private const FIELDS = [
        'loaderName' => ['Cargador contractual', 180, true],
        'loaderNif' => ['NIF del cargador contractual', 24, true],
        'loaderAddress' => ['Domicilio del cargador contractual', 300, true],
        'carrierName' => ['Transportista efectivo', 180, true],
        'carrierNif' => ['NIF del transportista efectivo', 24, true],
        'origin' => ['Lugar de origen', 300, true],
        'destination' => ['Lugar de destino', 300, true],
        'goods' => ['Naturaleza de la mercancía', 500, true],
        'weightKg' => ['Peso (kg)', 18, false],
        'alternativeMeasure' => ['Magnitud alternativa y motivo', 350, false],
        'transportDate' => ['Fecha del transporte', 10, true],
        'plate' => ['Matrícula del vehículo o tractora', 24, true],
        'trailerPlate' => ['Matrícula del remolque o semirremolque', 24, false],
        'permit' => ['Autorización especial de circulación', 150, false],
        'notes' => ['Observaciones y reservas', 700, false],
    ];

    public function __construct(string $directory, string $base, bool $readOnly = false)
    {
        $this->base = $base;
        umask(0077);
        $this->db = new PDO('sqlite:' . $directory . '/documents.sqlite3', null, null, $readOnly
            ? [PDO::SQLITE_ATTR_OPEN_FLAGS => PDO::SQLITE_OPEN_READONLY]
            : []);
        $this->db->exec('PRAGMA busy_timeout = 5000');
        if (!$readOnly) {
            $this->db->exec('PRAGMA foreign_keys = ON');
            $this->db->exec('CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY, public_token TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE,
                request_hash TEXT NOT NULL, created_at INTEGER NOT NULL, actor TEXT NOT NULL,
                previous_id INTEGER UNIQUE REFERENCES documents(id), revision INTEGER NOT NULL,
                change_reason TEXT NOT NULL, fields TEXT NOT NULL, pdf BLOB NOT NULL, qr TEXT NOT NULL
            )');
        }
    }

    public function download(string $token): ?string
    {
        $query = $this->db->prepare('SELECT pdf FROM documents WHERE public_token = ?');
        $query->execute([$token]);
        $pdf = $query->fetchColumn();
        return $pdf === false ? null : $pdf;
    }

    public function issue(array $input): array
    {
        $request = $input['requestId'] ?? '';
        $actor = $input['actor'] ?? '';
        $previous = $this->reference($input['previousId'] ?? 0, true);
        $reason = $this->text($input['changeReason'] ?? '', 'Motivo del cambio', 500, $previous !== 0);
        if (!is_string($request) || !preg_match('/\A[a-f0-9]{32}\z/', $request)
            || !is_string($actor) || !preg_match('/\A[^@\s]+@rotoformas\.com\z/i', $actor)
            || !is_array($input['fields'] ?? null)
            || ($previous === 0 && ($input['beforeStart'] ?? null) !== true)) {
            throw new InvalidArgumentException('Completa los datos y confirma que el transporte aún no ha comenzado.');
        }

        $fields = $this->validate($input['fields']);
        $json = json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $hash = hash('sha256', json_encode([$actor, $previous, $reason, $fields], JSON_THROW_ON_ERROR));
        $this->db->exec('BEGIN IMMEDIATE');
        try {
            $query = $this->db->prepare('SELECT id, request_hash FROM documents WHERE request_id = ?');
            $query->execute([$request]);
            $existing = $query->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                if (!hash_equals($existing['request_hash'], $hash)) {
                    throw new DomainException('La solicitud ya se usó con otros datos.');
                }
                $result = $this->summary($this->get((int) $existing['id']));
                $this->db->exec('COMMIT');
                return $result;
            }

            $now = time();
            $revision = 1;
            if ($previous !== 0) {
                $original = $this->get($previous);
                if (!$original || $original['replaced']) {
                    throw new DomainException('Selecciona la última versión del DeCA para corregirlo.');
                }
                $revision = $original['revision'] + 1;
            } elseif ($fields['transportDate'] < $this->localDate($now)->format('Y-m-d')) {
                throw new InvalidArgumentException('La fecha del transporte debe ser hoy o posterior para un DeCA nuevo.');
            }

            $token = bin2hex(random_bytes(24));
            require_once __DIR__ . '/pdf.php';
            $url = $this->url($token);
            $pdf = decaPdf($fields, self::FIELDS, $url, $now, $revision, $previous, $reason);
            if (strlen($pdf) > 5000000) {
                throw new RuntimeException('Tamaño del PDF excedido.');
            }

            $insert = $this->db->prepare('INSERT INTO documents
                (public_token, request_id, request_hash, created_at, actor, previous_id, revision, change_reason, fields, pdf, qr)
                VALUES (:token, :request, :hash, :now, :actor, :previous, :revision, :reason, :fields, :pdf, :qr)');
            $insert->bindValue(':token', $token);
            $insert->bindValue(':request', $request);
            $insert->bindValue(':hash', $hash);
            $insert->bindValue(':now', $now, PDO::PARAM_INT);
            $insert->bindValue(':actor', $actor);
            $insert->bindValue(':previous', $previous ?: null, $previous ? PDO::PARAM_INT : PDO::PARAM_NULL);
            $insert->bindValue(':revision', $revision, PDO::PARAM_INT);
            $insert->bindValue(':reason', $reason);
            $insert->bindValue(':fields', $json);
            $insert->bindValue(':pdf', $pdf, PDO::PARAM_LOB);
            $insert->bindValue(':qr', decaQrSvg($url));
            $insert->execute();
            $id = (int) $this->db->lastInsertId();
            $result = $this->summary($this->get($id));
            $this->db->exec('COMMIT');
            return $result;
        } catch (Throwable $error) {
            $this->db->exec('ROLLBACK');
            throw $error;
        }
    }

    public function list(array $input): array
    {
        $before = $this->reference($input['beforeId'] ?? 0, true);
        $query = $this->db->prepare($this->summarySql()
            . ' WHERE (:before = 0 OR d.id < :before) ORDER BY d.id DESC LIMIT 26');
        $query->bindValue(':before', $before, PDO::PARAM_INT);
        $query->execute();
        $items = $query->fetchAll(PDO::FETCH_ASSOC);
        $more = count($items) > 25;
        $items = array_slice($items, 0, 25);
        return [
            'items' => array_map([$this, 'summary'], $items),
            'next' => $more ? (int) end($items)['id'] : 0,
        ];
    }

    public function detail(array $input): array
    {
        $id = $this->reference($input['id'] ?? null);
        $query = $this->db->prepare($this->summarySql(', d.qr') . ' WHERE d.id = ?');
        $query->execute([$id]);
        $row = $query->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException('DeCA no encontrado.');
        }
        return $this->summary($row) + [
            'fields' => json_decode($row['fields'], true, 12, JSON_THROW_ON_ERROR),
            'qr' => $row['qr'],
        ];
    }

    private function get(int $id): ?array
    {
        $query = $this->db->prepare($this->summarySql() . ' WHERE d.id = ?');
        $query->execute([$id]);
        return $query->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    private function summarySql(string $extraFields = ''): string
    {
        return 'SELECT d.id, d.public_token, d.created_at, d.actor, d.previous_id, d.revision, d.fields' . $extraFields . ',
            EXISTS (SELECT 1 FROM documents n WHERE n.previous_id = d.id) AS replaced FROM documents d';
    }

    private function summary(array $row): array
    {
        $fields = json_decode($row['fields'], true, 12, JSON_THROW_ON_ERROR);
        return [
            'id' => (int) $row['id'],
            'revision' => (int) $row['revision'],
            'previousId' => (int) ($row['previous_id'] ?? 0),
            'replaced' => (bool) ($row['replaced'] ?? false),
            'createdAt' => $this->localDate((int) $row['created_at'])->format('d/m/Y H:i:s T'),
            'actor' => $row['actor'],
            'transportDate' => $fields['transportDate'],
            'destination' => $fields['destination'],
            'plate' => $fields['plate'],
            'url' => $this->url($row['public_token']),
        ];
    }

    private function validate(array $input): array
    {
        $fields = [];
        foreach (self::FIELDS as $key => [$label, $limit, $required]) {
            $fields[$key] = $this->text($input[$key] ?? '', $label, $limit, $required);
        }
        $fields['weightKg'] = str_replace(',', '.', $fields['weightKg']);
        $weight = $fields['weightKg'];
        if (($weight === '') === ($fields['alternativeMeasure'] === '')
            || ($weight !== '' && (!preg_match('/\A[0-9]{1,12}(\.[0-9]{1,3})?\z/', $weight) || (float) $weight <= 0))) {
            throw new InvalidArgumentException('Indica el peso positivo en kg o una magnitud alternativa justificada.');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $fields['transportDate']);
        if (!$date || $date->format('Y-m-d') !== $fields['transportDate']) {
            throw new InvalidArgumentException('La fecha del transporte no es válida.');
        }
        foreach (['loaderNif', 'carrierNif', 'plate', 'trailerPlate'] as $key) {
            $fields[$key] = strtoupper($fields[$key]);
            if ($fields[$key] !== '' && !preg_match('/\A[A-Z0-9]+(?:[ -][A-Z0-9]+)*\z/', $fields[$key])) {
                throw new InvalidArgumentException(self::FIELDS[$key][0] . ' no válido.');
            }
        }
        if (!in_array($input['articulated'] ?? null, ['yes', 'no'], true)
            || !in_array($input['specialPermit'] ?? null, ['yes', 'no'], true)) {
            throw new InvalidArgumentException('Indica si circula con remolque o con autorización especial.');
        }
        foreach (['articulated' => 'trailerPlate', 'specialPermit' => 'permit'] as $flag => $key) {
            if (($fields[$key] !== '') !== ($input[$flag] === 'yes')) {
                throw new InvalidArgumentException('Revisa el campo ' . self::FIELDS[$key][0] . '.');
            }
        }
        return $fields;
    }

    private function text($value, string $label, int $limit, bool $required): string
    {
        if (!is_string($value) || strlen($value) > $limit * 4) {
            throw new InvalidArgumentException('Revisa el campo ' . $label . '.');
        }
        $value = preg_replace('/[\p{Z}\s]+/u', ' ', trim($value));
        $value = is_string($value) ? trim($value) : null;
        if ($value === null || ($required && $value === '') || preg_match('/\p{C}/u', $value)
            || preg_match_all('/./us', $value) > $limit) {
            throw new InvalidArgumentException('Revisa el campo ' . $label . '.');
        }
        return $value;
    }

    private function reference($value, bool $allowZero = false): int
    {
        if (!is_int($value) || $value < ($allowZero ? 0 : 1)) {
            throw new InvalidArgumentException('Referencia de documento no válida.');
        }
        return $value;
    }

    private function localDate(int $time): DateTimeImmutable
    {
        return (new DateTimeImmutable('@' . $time))->setTimezone(new DateTimeZone('Europe/Madrid'));
    }

    private function url(string $token): string
    {
        return $this->base . '/deca/' . $token . '.pdf';
    }
}
