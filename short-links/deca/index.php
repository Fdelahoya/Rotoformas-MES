<?php
declare(strict_types=1);

function routeDeca(array $config, string $method, string $path): void
{
    if ($method === 'POST' && in_array($path, ['/api/deca/issue', '/api/deca/list', '/api/deca/detail'], true)) {
        $settingsFile = dirname(__DIR__, 2) . '/rotoformas-deca-private/config.php';
        $hash = is_file($settingsFile) ? (require $settingsFile)['token_sha256'] ?? '' : '';
        $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if (!preg_match('/\A[a-f0-9]{64}\z/', $hash)
            || !preg_match('/\ABearer ([a-f0-9]{64})\z/', $auth, $match)
            || !hash_equals($hash, hash('sha256', $match[1]))) {
            reply(401, ['ok' => false, 'message' => 'Acceso DeCA no autorizado.']);
        }

        header('X-Frame-Options: DENY');
        $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($type !== 'application/json') {
            reply(415, ['ok' => false, 'message' => 'Se requiere JSON.']);
        }

        try {
            $raw = file_get_contents('php://input', false, null, 0, 16385);
            if ($raw === false || strlen($raw) > 16384) {
                reply(413, ['ok' => false, 'message' => 'Solicitud demasiado grande.']);
            }
            $input = json_decode($raw, true, 12, JSON_THROW_ON_ERROR);
            if (!is_array($input)) {
                throw new InvalidArgumentException('Solicitud no válida.');
            }
            require __DIR__ . '/store.php';
            $store = new DecaStore(dirname($settingsFile), $config['public_base']);
            $result = match ($path) {
                '/api/deca/issue' => $store->issue($input),
                '/api/deca/list' => $store->list($input),
                '/api/deca/detail' => $store->detail($input),
            };
            reply(200, ['ok' => true, 'result' => $result]);
        } catch (InvalidArgumentException $error) {
            reply(400, ['ok' => false, 'message' => $error->getMessage()]);
        } catch (DomainException $error) {
            reply(409, ['ok' => false, 'message' => $error->getMessage()]);
        } catch (JsonException $error) {
            reply(400, ['ok' => false, 'message' => 'Solicitud no válida.']);
        }
    }

    if (in_array($method, ['GET', 'HEAD'], true)
        && preg_match('~\A/deca/([0-9a-f]{48})\.pdf(/download)?\z~', $path, $match)) {
        require __DIR__ . '/store.php';
        $directory = dirname(__DIR__, 2) . '/rotoformas-deca-private';
        $pdf = is_file($directory . '/documents.sqlite3')
            ? (new DecaStore($directory, $config['public_base'], true))->download($match[1])
            : null;
        if ($pdf !== null) {
            $disposition = isset($match[2]) ? 'attachment' : 'inline';
            header('Content-Type: application/pdf');
            header('Content-Disposition: ' . $disposition . '; filename="DeCA.pdf"');
            header('Content-Length: ' . strlen($pdf));
            if ($method === 'GET') {
                echo $pdf;
            }
            exit;
        }
    }
    reply(404, ['ok' => false, 'message' => 'Documento no encontrado.']);
}
