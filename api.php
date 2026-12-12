<?php

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$config = is_file(__DIR__ . '/api.config.php') ? require __DIR__ . '/api.config.php' : null;
if (!is_array($config) || empty($config['host_password'])) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Sunucu ayarı eksik: api.config.php', 'code' => 'server'], JSON_UNESCAPED_UNICODE);
    exit;
}
define('DB_HOST', (string)($config['db_host'] ?? 'localhost'));
define('DB_NAME', (string)($config['db_name'] ?? ''));
define('DB_USER', (string)($config['db_user'] ?? ''));
define('DB_PASS', (string)($config['db_pass'] ?? ''));
define('HOST_PASSWORD', (string)$config['host_password']);
define('CLIENT_IP_FIELD', (string)($config['client_ip_field'] ?? 'REMOTE_ADDR'));

// assets/js/setup.js RULES ile aynı olmalı
const MAX_SEC = 180;
const MAX_LIVES = 3;
const PER_SEC = 12.375;
const S0 = 140;
const SPEED_STEP = 1.15;
const STEP_SEC = 30;
const MIN_PITCH = 96;
const MAX_LANDING_PTS = (50 + 20) * 2.0;

const SCHEMA_MARKER = __DIR__ . '/.cj_schema_v3';
const RUN_RETRY_MS = 15000; // aynı start_run isteği bu süre içinde tekrar gelirse yeni hak harcanmaz

function out(array $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, string $code = 'bad_request', int $http = 400): void
{
    out(['ok' => false, 'error' => $msg, 'code' => $code], $http);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('Sadece POST desteklenir', 'bad_request', 405);
$raw = (string)file_get_contents('php://input');
if (strlen($raw) > 4096) fail('İstek çok büyük');
$in = $raw === '' ? [] : json_decode($raw, true);
if (!is_array($in)) fail('Geçersiz JSON');
$action = (string)($_GET['action'] ?? '');

function db(): PDO
{
    return new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function ensureSchema(PDO $db): void
{
    if (is_file(SCHEMA_MARKER)) return;
    $db->exec("CREATE TABLE IF NOT EXISTS cj_event (
        id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        pin CHAR(4) NOT NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'waiting',
        round_no INT UNSIGNED NOT NULL DEFAULT 1,
        updated_at BIGINT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS players (
        uuid CHAR(36) NOT NULL PRIMARY KEY,
        name VARCHAR(40) NOT NULL,
        best DECIMAL(10,3) NOT NULL DEFAULT 0,
        best_at BIGINT NOT NULL DEFAULT 0,
        last_score DECIMAL(10,3) NOT NULL DEFAULT 0,
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        run_token CHAR(32) NULL,
        run_started BIGINT NULL,
        run_req CHAR(32) NULL,
        created_at BIGINT NOT NULL,
        ip VARCHAR(45) NULL,
        ua VARCHAR(400) NULL,
        device VARCHAR(400) NULL,
        KEY idx_rank (best, best_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $have = $db->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'players'")
               ->fetchAll(PDO::FETCH_COLUMN);
    foreach (['ip' => 'VARCHAR(45) NULL', 'ua' => 'VARCHAR(400) NULL', 'device' => 'VARCHAR(400) NULL', 'run_req' => 'CHAR(32) NULL'] as $col => $def) {
        if (!in_array($col, $have, true)) $db->exec("ALTER TABLE players ADD COLUMN $col $def");
    }
    $db->exec("CREATE TABLE IF NOT EXISTS banned (
        uuid CHAR(36) NOT NULL PRIMARY KEY,
        name VARCHAR(40) NOT NULL,
        banned_at BIGINT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $db->prepare("INSERT IGNORE INTO cj_event (id, pin, status, round_no, updated_at) VALUES (1, ?, 'waiting', 1, ?)")
       ->execute([randPin(), nowMs()]);
    @file_put_contents(SCHEMA_MARKER, date('c'));
}

function nowMs(): int { return (int)round(microtime(true) * 1000); }
function randPin(): string { return str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT); }

function clientIp(): ?string
{
    $ip = trim(explode(',', (string)($_SERVER[CLIENT_IP_FIELD] ?? $_SERVER['REMOTE_ADDR'] ?? ''))[0]);
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : null;
}
function userAgent(): string
{
    $ua = preg_replace('/[\x00-\x1F\x7F]/', '', (string)($_SERVER['HTTP_USER_AGENT'] ?? ''));
    return mb_substr((string)$ua, 0, 400, 'UTF-8');
}
function cleanDevice($d): string
{
    $out = [];
    if (is_array($d)) {
        foreach (['brand', 'model', 'os', 'browser', 'screen', 'lang'] as $k) {
            if (!isset($d[$k]) || !is_string($d[$k])) continue;
            $v = preg_replace('/[\x00-\x1F\x7F<>"\'`\\\\]/u', '', $d[$k]);
            if ($v !== null) $out[$k] = mb_substr(trim($v), 0, 40, 'UTF-8');
        }
    }
    return json_encode((object)$out, JSON_UNESCAPED_UNICODE);
}

function needUuid($u): string
{
    if (!is_string($u) || !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $u)) {
        fail('Geçersiz oyuncu kimliği');
    }
    return $u;
}
function needHost(array $in): void
{
    if (!hash_equals(HOST_PASSWORD, (string)($in['key'] ?? ''))) {
        usleep(400000);
        fail('Host şifresi hatalı', 'forbidden', 403);
    }
}
function isBanned(PDO $db, string $uuid): bool
{
    $q = $db->prepare('SELECT 1 FROM banned WHERE uuid = ?');
    $q->execute([$uuid]);
    return (bool)$q->fetchColumn();
}
function notBanned(PDO $db, string $uuid): void
{
    if (isBanned($db, $uuid)) fail('Bu cihaz etkinlikten çıkarıldı', 'banned', 403);
}
function event(PDO $db): array
{
    return $db->query('SELECT pin, status, round_no FROM cj_event WHERE id = 1')->fetch();
}
function player(PDO $db, string $uuid): ?array
{
    $q = $db->prepare('SELECT * FROM players WHERE uuid = ?');
    $q->execute([$uuid]);
    $r = $q->fetch();
    return $r ?: null;
}
function pub(array $p): array
{
    return [
        'uuid' => $p['uuid'],
        'name' => $p['name'],
        'best' => (float)$p['best'],
        'attempts' => (int)$p['attempts'],
        'lives' => MAX_LIVES - (int)$p['attempts'],
    ];
}

function maxDistance(float $d): float
{
    $dist = 0.0;
    for ($k = 0; $k * STEP_SEC < $d; $k++) {
        $dist += S0 * pow(SPEED_STEP, $k) * min(STEP_SEC, $d - $k * STEP_SEC);
    }
    return $dist;
}
function maxScore(float $d): float
{
    return $d * PER_SEC + (maxDistance($d) / MIN_PITCH + 2) * MAX_LANDING_PTS + 1;
}
function validateRun(float $score, float $duration, float $elapsed): ?string
{
    if (!is_finite($score) || !is_finite($duration)) return 'Geçersiz skor verisi';
    if ($duration < 0 || $duration > MAX_SEC + 0.05) return 'Oyun süresi 180 saniyeyi aşamaz';
    if ($elapsed + 3 < $duration) return 'Oyun süresi gerçek süreyle tutarsız';
    if ($score < 0 || $score > maxScore($duration)) return 'İmkansız skor tespit edildi';
    return null;
}

const BAD_SUBSTR = ['siktir','sikerim','sikeyim','sikis','sikik','orospu','orosbu','yarrak','amcik','aminako','aminakoy','aminag',
    'ananisik','pezevenk','kahpe','gavat','surtuk','kaltak','yavsak','dalyarak','dalyarrak','tasak','gerizekali',
    'fuck','bitch','pussy','asshole','nigger','nigga','faggot','whore','slut','bastard','dickhead','motherf','porn'];
const BAD_WORD = ['amk','amq','aq','sik','siktim','yarak','pust','ibne','gotveren','sex','rape','nazi','hitler','shit','cunt','dick','cock','fag','penis','vajina'];
const BAD_RAW_WORD = ['göt','piç','oç'];

function isProfane(string $name): bool
{
    $raw = mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], $name), 'UTF-8');
    $raw = strtr($raw, ['0' => 'o', '1' => 'i', '3' => 'e', '4' => 'a', '5' => 's', '7' => 't', '@' => 'a', '$' => 's', '!' => 'i']);
    $folded = strtr($raw, ['ı' => 'i', 'ş' => 's', 'ğ' => 'g', 'ü' => 'u', 'ö' => 'o', 'ç' => 'c', 'â' => 'a', 'î' => 'i', 'û' => 'u']);
    $compact = (string)preg_replace('/[^\p{L}]+/u', '', $folded);
    $re = '/' . implode('|', array_map(function ($w) { return preg_quote($w, '/'); }, BAD_SUBSTR)) . '/u';
    if (preg_match($re, $compact)) return true;
    $split = function (string $s): array { return preg_split('/[^\p{L}\p{N}]+/u', $s, -1, PREG_SPLIT_NO_EMPTY) ?: []; };
    if (array_intersect($split($folded), BAD_WORD)) return true;
    if (array_intersect($split($raw), BAD_RAW_WORD)) return true;
    return false;
}

function cleanName($input): array
{
    $s = is_string($input) ? preg_replace('/[\x00-\x1F\x7F<>"\'`\\\\]/u', '', $input) : null;
    if ($s === null) return [null, false];
    $s = trim((string)preg_replace('/\s+/u', ' ', $s));
    $len = mb_strlen($s, 'UTF-8');
    if ($len < 2 || $len > 20) return [null, false];
    if (isProfane($s)) return ['AWS_Builder_' . str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT), true];
    return [$s, false];
}

try {
    $db = db();
    ensureSchema($db);

    switch ($action) {
        case 'state': {
            $uuid = isset($in['uuid']) && is_string($in['uuid']) && preg_match('/^[0-9a-f-]{36}$/', $in['uuid']) ? $in['uuid'] : null;
            $ev = event($db);
            $banned = $uuid !== null && isBanned($db, $uuid);
            $me = ($uuid !== null && !$banned) ? player($db, $uuid) : null;
            $count = (int)$db->query('SELECT COUNT(*) FROM players')->fetchColumn();
            out(['ok' => true, 'event' => ['status' => $ev['status'], 'round' => (int)$ev['round_no']], 'me' => $me ? pub($me) : null, 'banned' => $banned, 'count' => $count]);
        }

        case 'join': {
            $uuid = needUuid($in['uuid'] ?? null);
            notBanned($db, $uuid);
            $ev = event($db);
            if (!hash_equals($ev['pin'], (string)($in['pin'] ?? ''))) fail('PIN kodu hatalı', 'bad_pin', 403);
            [$name, $replaced] = cleanName($in['name'] ?? '');
            if ($name === null) fail('İsim 2-20 karakter olmalı', 'bad_name');

            $db->prepare('INSERT INTO players (uuid, name, created_at, ip, ua, device) VALUES (?, ?, ?, ?, ?, ?)
                          ON DUPLICATE KEY UPDATE ip = VALUES(ip), ua = VALUES(ua), device = VALUES(device)')
               ->execute([$uuid, $name, nowMs(), clientIp(), userAgent(), cleanDevice($in['device'] ?? null)]);
            $me = player($db, $uuid);
            out(['ok' => true, 'me' => pub($me), 'renamed' => $replaced && $me['name'] === $name]);
        }

        case 'start_run': {
            $uuid = needUuid($in['uuid'] ?? null);
            notBanned($db, $uuid);
            if (event($db)['status'] !== 'running') fail('Oyun şu an aktif değil', 'not_running', 409);
            $req = isset($in['req']) && is_string($in['req']) && preg_match('/^[a-f0-9]{32}$/', $in['req']) ? $in['req'] : null;
            if ($req !== null) {
                $p = player($db, $uuid);
                if ($p && $p['run_req'] === $req && $p['run_token'] !== null && nowMs() - (int)$p['run_started'] < RUN_RETRY_MS) {
                    out(['ok' => true, 'token' => $p['run_token'], 'lives' => MAX_LIVES - (int)$p['attempts']]);
                }
            }
            $token = bin2hex(random_bytes(16));

            $q = $db->prepare('UPDATE players SET attempts = attempts + 1, run_token = ?, run_started = ?, run_req = ?, ip = COALESCE(?, ip) WHERE uuid = ? AND attempts < ?');
            $q->execute([$token, nowMs(), $req, clientIp(), $uuid, MAX_LIVES]);
            if ($q->rowCount() === 0) {
                if (!player($db, $uuid)) fail('Önce oyuna katılmalısın', 'not_joined', 404);
                fail('Deneme hakkın kalmadı', 'no_lives', 409);
            }
            $me = player($db, $uuid);
            out(['ok' => true, 'token' => $token, 'lives' => MAX_LIVES - (int)$me['attempts']]);
        }

        case 'submit': {
            $uuid = needUuid($in['uuid'] ?? null);
            notBanned($db, $uuid);
            $token = (string)($in['token'] ?? '');
            if (!preg_match('/^[a-f0-9]{32}$/', $token)) fail('Geçersiz oyun oturumu', 'bad_run', 409);
            if (!is_numeric($in['score'] ?? null) || !is_numeric($in['duration'] ?? null)) fail('Geçersiz skor verisi', 'rejected', 422);
            $score = (float)$in['score'];
            $duration = (float)$in['duration'];

            $p = player($db, $uuid);
            if (!$p) fail('Oyuncu kaydı bulunamadı (etkinlik sıfırlanmış olabilir)', 'not_joined', 404);
            if ($p['run_token'] === null || !hash_equals($p['run_token'], $token)) fail('Geçersiz veya kullanılmış oyun oturumu', 'bad_run', 409);

            $elapsed = (nowMs() - (int)$p['run_started']) / 1000;
            $why = validateRun($score, $duration, $elapsed);
            if ($why !== null) {
                $db->prepare('UPDATE players SET run_token = NULL WHERE uuid = ? AND run_token = ?')->execute([$uuid, $token]);
                fail($why, 'rejected', 422);
            }
            $s = number_format(round($score, 3), 3, '.', '');

            $q = $db->prepare('UPDATE players
                SET best_at = IF(? > best, ?, best_at), best = GREATEST(best, ?), last_score = ?, run_token = NULL
                WHERE uuid = ? AND run_token = ?');
            $q->execute([$s, nowMs(), $s, $s, $uuid, $token]);
            if ($q->rowCount() === 0) fail('Geçersiz veya kullanılmış oyun oturumu', 'bad_run', 409);
            out(['ok' => true, 'me' => pub(player($db, $uuid))]);
        }

        case 'host_state': {
            needHost($in);
            $ev = event($db);
            $rows = $db->query('SELECT uuid, name, best, best_at, last_score, attempts, created_at, ip, ua, device FROM players ORDER BY best DESC, best_at ASC')->fetchAll();
            $players = array_map(function ($p) {
                $device = json_decode((string)($p['device'] ?? ''), true);
                return pub($p) + [
                    'bestAt' => (int)$p['best_at'], 'lastScore' => (float)$p['last_score'], 'joinedAt' => (int)$p['created_at'],
                    'ip' => $p['ip'], 'ua' => (string)($p['ua'] ?? ''), 'device' => is_array($device) ? (object)$device : (object)[],
                ];
            }, $rows);
            $banned = array_map(function ($b) {
                return ['uuid' => $b['uuid'], 'name' => $b['name'], 'at' => (int)$b['banned_at']];
            }, $db->query('SELECT uuid, name, banned_at FROM banned ORDER BY banned_at DESC')->fetchAll());
            out(['ok' => true, 'event' => ['pin' => $ev['pin'], 'status' => $ev['status'], 'round' => (int)$ev['round_no']], 'players' => $players, 'banned' => $banned]);
        }

        case 'host_action': {
            needHost($in);
            $op = (string)($in['op'] ?? '');
            switch ($op) {
                case 'start':
                case 'stop':
                    $db->prepare('UPDATE cj_event SET status = ?, updated_at = ? WHERE id = 1')
                       ->execute([$op === 'start' ? 'running' : 'stopped', nowMs()]);
                    break;
                case 'reset':
                    $db->beginTransaction();
                    $db->exec('DELETE FROM players');
                    $db->prepare("UPDATE cj_event SET status = 'waiting', pin = ?, round_no = round_no + 1, updated_at = ? WHERE id = 1")
                       ->execute([randPin(), nowMs()]);
                    $db->commit();
                    break;
                case 'rename': {
                    $uuid = needUuid($in['uuid'] ?? null);
                    [$name] = cleanName($in['name'] ?? '');
                    if ($name === null) fail('İsim 2-20 karakter olmalı', 'bad_name');
                    $q = $db->prepare('UPDATE players SET name = ? WHERE uuid = ?');
                    $q->execute([$name, $uuid]);
                    if (!player($db, $uuid)) fail('Oyuncu bulunamadı', 'not_found', 404);
                    break;
                }
                case 'ban': {
                    $uuid = needUuid($in['uuid'] ?? null);
                    $p = player($db, $uuid);
                    $db->beginTransaction();
                    $db->prepare('INSERT INTO banned (uuid, name, banned_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE banned_at = VALUES(banned_at)')
                       ->execute([$uuid, $p ? $p['name'] : '?', nowMs()]);
                    $db->prepare('DELETE FROM players WHERE uuid = ?')->execute([$uuid]);
                    $db->commit();
                    break;
                }
                case 'unban': {

                    $uuid = needUuid($in['uuid'] ?? null);
                    $q = $db->prepare('DELETE FROM banned WHERE uuid = ?');
                    $q->execute([$uuid]);
                    if ($q->rowCount() === 0) fail('Bu cihaz zaten banlı değil', 'not_found', 404);
                    break;
                }
                default:
                    fail('Bilinmeyen işlem');
            }
            out(['ok' => true]);
        }

        default:
            fail('Bilinmeyen işlem');
    }
} catch (Throwable $e) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) $db->rollBack();
    error_log('[cloud-jumper] ' . $e->getMessage());
    fail('Sunucu hatası', 'server', 500);
}
