<?php
/* _lib.php — shared plumbing for the Village admin API (PHP 8.x, no framework, no Composer).
 * Storage: flat files by default (data/city.json + models/ + storage/), or PDO (MySQL, or SQLite for testing) for the city
 * data, users and revision history when config.php has a 'db' block. Models are always files (models/<id>.glb).
 * Never served directly (see api/.htaccess). */
declare(strict_types=1);

const VILLAGE_API_VERSION = 6;
define('SITE_ROOT', dirname(__DIR__));
const ID_RE = '/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/';

function cfg(): array {
    static $c = null;
    if ($c !== null) return $c;
    $file = getenv('VILLAGE_CONFIG') ?: SITE_ROOT . '/config.php';
    $c = is_file($file) ? (require $file) : [];
    if (!is_array($c)) $c = [];
    $c += [
        'storage_dir' => SITE_ROOT . '/storage',      // users, history, rate limits, sessions. Keep it unreachable from the web.
        'data_dir' => SITE_ROOT . '/data',            // data/city.json (public, read by the site)
        'models_dir' => SITE_ROOT . '/models',        // models/<id>.glb (public)
        'site_dir' => SITE_ROOT,                      // where js/city-default.js lives
        'db' => null,                                 // ['dsn' => 'mysql:host=...;dbname=...;charset=utf8mb4', 'user' => '', 'pass' => '']
        'require_https' => true,                      // refuse sign-in and writes over plain http
        'max_model_mb' => 20,
        'max_city_kb' => 1024,
        'history_keep' => 200,
        'session_minutes' => 120,
        'login_max_failures' => 5,                    // per IP per window
        'login_window_minutes' => 15,
        'write_embedded_default' => true,             // also refresh js/city-default.js on save (keeps file:// copies current)
    ];
    $c['configured'] = is_file($file);
    return $c;
}

// ---- responses -----------------------------------------------------------------------------------------------------
function send_json($data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400, array $extra = []): void { send_json(['ok' => false, 'error' => $msg] + $extra, $code); }
function method(): string { return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'); }
function body_json(int $maxBytes): array {
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if ($raw === false || strlen($raw) > $maxBytes) fail('Request is too large.', 413);
    $d = json_decode($raw ?: '{}', true);
    if (!is_array($d)) fail('Expected a JSON body.');
    return $d;
}

// ---- transport + session ---------------------------------------------------------------------------------------------
function is_https(): bool {
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') return true;
    if (strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') return true;
    return (string)($_SERVER['SERVER_PORT'] ?? '') === '443';
}
function require_https(): void {
    if (cfg()['require_https'] && !is_https()) fail('Please use https:// for the admin.', 403, ['code' => 'https_required']);
}
function base_path(): string { // URL path of the site root, e.g. "/" or "/village/"
    $d = dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/x.php'));
    return rtrim(str_replace('\\', '/', $d), '/') . '/';
}
function ensure_dir(string $d): void { if (!is_dir($d) && !@mkdir($d, 0750, true) && !is_dir($d)) fail('Server cannot create ' . basename($d) . '/. Check folder permissions.', 500); }
function start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $c = cfg();
    $dir = $c['storage_dir'] . '/sessions'; ensure_dir($dir); session_save_path($dir);
    ini_set('session.use_strict_mode', '1'); ini_set('session.use_only_cookies', '1'); ini_set('session.gc_maxlifetime', (string)($c['session_minutes'] * 60));
    session_name('village_admin');
    session_set_cookie_params(['lifetime' => 0, 'path' => base_path(), 'secure' => is_https() || $c['require_https'], 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
    if (!empty($_SESSION['user']) && time() - (int)($_SESSION['seen'] ?? 0) > $c['session_minutes'] * 60) { $_SESSION = []; session_regenerate_id(true); }
    $_SESSION['seen'] = time();
}
function current_user(): ?string { start_session(); return isset($_SESSION['user']) ? (string)$_SESSION['user'] : null; }
function csrf_token(): string { start_session(); if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32)); return $_SESSION['csrf']; }
function same_origin(): void {
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($o === '') return; // not all browsers send it on same-origin requests; the CSRF token still applies
    $host = parse_url($o, PHP_URL_HOST) . (parse_url($o, PHP_URL_PORT) ? ':' . parse_url($o, PHP_URL_PORT) : '');
    if (strcasecmp($host, (string)($_SERVER['HTTP_HOST'] ?? '')) !== 0) fail('Cross-site request refused.', 403);
}
/** Signed-in + https + same origin + CSRF header: everything that changes data goes through this. */
function require_writer(): string {
    require_https(); same_origin();
    $u = current_user();
    if ($u === null) fail('Please sign in again.', 401, ['code' => 'signed_out']);
    $t = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($t) || $t === '' || !hash_equals(csrf_token(), $t)) fail('Security token expired. Reload the admin and try again.', 403, ['code' => 'csrf']);
    return $u;
}
function require_reader(): string {
    require_https();
    $u = current_user(); if ($u === null) fail('Please sign in again.', 401, ['code' => 'signed_out']);
    return $u;
}

// ---- small file helpers ------------------------------------------------------------------------------------------------
function write_atomic(string $path, string $bytes): void {
    ensure_dir(dirname($path));
    $tmp = dirname($path) . '/.' . basename($path) . '.' . bin2hex(random_bytes(6)) . '.tmp';
    if (file_put_contents($tmp, $bytes, LOCK_EX) !== strlen($bytes)) { @unlink($tmp); fail('Could not write ' . basename($path) . '.', 500); }
    @chmod($tmp, 0644);
    if (!@rename($tmp, $path)) { @unlink($tmp); fail('Could not replace ' . basename($path) . '.', 500); }
}
function stamp(): string { $t = microtime(true); return gmdate('Ymd-His', (int)$t) . sprintf('%06d', (int)(($t - floor($t)) * 1e6)) . '-' . substr(bin2hex(random_bytes(3)), 0, 5); } // sortable to the microsecond
function now_iso(): string { return gmdate('Y-m-d\TH:i:s\Z'); }
function valid_id($id): bool { return is_string($id) && preg_match(ID_RE, $id) === 1; }

// ---- login rate limiting (files, works with either backend) -----------------------------------------------------------
function rl_file(string $key): string { $d = cfg()['storage_dir'] . '/ratelimit'; ensure_dir($d); return $d . '/' . hash('sha256', $key) . '.json'; }
function rl_recent(string $key): array {
    $w = cfg()['login_window_minutes'] * 60; $f = rl_file($key);
    $a = is_file($f) ? (json_decode((string)file_get_contents($f), true) ?: []) : [];
    return array_values(array_filter($a, fn($t) => is_int($t) && $t > time() - $w));
}
function rl_blocked(string $key, int $max): int {
    $a = rl_recent($key); if (count($a) < $max) return 0;
    return max(1, min($a) + cfg()['login_window_minutes'] * 60 - time());
}
function rl_hit(string $key): void { $a = rl_recent($key); $a[] = time(); file_put_contents(rl_file($key), json_encode($a), LOCK_EX); }
function rl_clear(string $key): void { @unlink(rl_file($key)); }
function client_ip(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'); }

// ---- city validation -------------------------------------------------------------------------------------------------
/** Light schema check + clean-up. Returns the cleaned city or calls fail(). */
function clean_city($city): array {
    if (!is_array($city) || !isset($city['buildings']) || !is_array($city['buildings'])) fail('That does not look like a city file (no buildings).');
    $out = $city;
    $out['schema'] = 1;
    foreach ($city['buildings'] as $id => $b) {
        if (!valid_id((string)$id) || !is_array($b)) fail('Bad building id: ' . substr((string)$id, 0, 40));
        foreach (['name' => 80, 'sign' => 40, 'description' => 600, 'category' => 32] as $k => $max)
            if (isset($b[$k]) && (!is_string($b[$k]) || mb_strlen($b[$k]) > $max)) fail("Building $id: $k is too long.");
        if (isset($b['model']) && $b['model'] !== null) {
            $u = is_array($b['model']) ? ($b['model']['url'] ?? '') : '';
            if ($u !== 'models/' . $id . '.glb') fail("Building $id: model url must be models/$id.glb.");
        }
        if (isset($b['scenario']['url']) && $b['scenario']['url'] !== '' && !preg_match('~^(https?://|\.{0,2}/|[a-z0-9_-]+/)~i', (string)$b['scenario']['url'])) fail("Building $id: scenario link must start with https:// or be a relative path.");
        if (isset($b['stats']) && !is_array($b['stats'])) fail("Building $id: stats must be an object.");
    }
    if (isset($out['quests']) && !is_array($out['quests'])) fail('Quests must be a list.');
    return $out;
}
/** PHP decodes {} and [] alike; put the empty objects back so the file round-trips with JS. */
function city_objects(array $c): array {
    $o = fn($v) => (is_array($v) && $v === []) ? new stdClass() : $v;
    foreach (['town', 'economy', 'happiness', 'progress', 'overlay', 'scenarios', 'buildings'] as $k) if (array_key_exists($k, $c)) $c[$k] = $o($c[$k]);
    if (isset($c['scenarios']) && is_array($c['scenarios']) && array_key_exists('byCategory', $c['scenarios'])) $c['scenarios']['byCategory'] = $o($c['scenarios']['byCategory']);
    if (isset($c['buildings']) && is_array($c['buildings'])) foreach ($c['buildings'] as $id => $b) {
        if (!is_array($b)) continue;
        foreach (['stats', 'scenario'] as $k) if (array_key_exists($k, $b)) $c['buildings'][$id][$k] = $o($b[$k]);
    }
    return $c;
}
function city_json(array $city): string { return json_encode(city_objects($city), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n"; }
function city_rev(string $json): string { return substr(hash('sha256', $json), 0, 16); }

/** Mirror the current city to data/city.json (static fallback) and js/city-default.js (file:// fallback). */
function mirror_city(string $json): void {
    $c = cfg();
    write_atomic($c['data_dir'] . '/city.json', $json);
    if ($c['write_embedded_default'] && is_dir($c['site_dir'] . '/js')) {
        $js = "/* city-default.js — GENERATED from data/city.json by the admin. Do not edit by hand.\n * Embedded so a double-clicked index.html (file://) still has the latest city. */\nwindow.Village = window.Village || {};\nwindow.Village.CITY_DEFAULT = " . json_encode(json_decode($json), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . ";\n";
        write_atomic($c['site_dir'] . '/js/city-default.js', $js);
    }
}

// ---- storage backends ------------------------------------------------------------------------------------------------
interface Store {
    public function name(): string;
    public function current(): ?array;                 // ['rev','json','saved_at','user','message']
    public function save(string $json, string $user, string $message): array;
    public function history(int $limit): array;        // newest first, without bodies
    public function revision(string $rev): ?array;     // with 'json'
    public function userCount(): int;
    public function findUser(string $username): ?array;   // ['username','hash']
    public function putUser(string $username, string $hash): void;
}

final class FileStore implements Store {
    private string $s; private string $data;
    public function __construct(array $c) { $this->s = $c['storage_dir']; $this->data = $c['data_dir']; }
    public function name(): string { return 'files'; }
    private function hdir(): string { $d = $this->s . '/history/city'; ensure_dir($d); return $d; }
    public function current(): ?array {
        $f = $this->data . '/city.json'; if (!is_file($f)) return null;
        $json = (string)file_get_contents($f); $meta = ['saved_at' => gmdate('Y-m-d\TH:i:s\Z', (int)filemtime($f)), 'user' => '', 'message' => ''];
        $rev = city_rev($json);
        foreach (glob($this->hdir() . '/*-' . $rev . '.json') ?: [] as $h) { $m = json_decode((string)file_get_contents($h), true); if ($m) $meta = ['saved_at' => $m['saved_at'] ?? $meta['saved_at'], 'user' => $m['user'] ?? '', 'message' => $m['message'] ?? '']; break; }
        return ['rev' => $rev, 'json' => $json] + $meta;
    }
    private function record(string $json, string $user, string $message, string $at): void {
        write_atomic($this->hdir() . '/' . stamp() . '-' . city_rev($json) . '.json', json_encode(['rev' => city_rev($json), 'saved_at' => $at, 'user' => $user, 'message' => $message, 'city' => json_decode($json, true)], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }
    public function save(string $json, string $user, string $message): array {
        $cur = $this->current();
        if ($cur && !$this->history(1)) $this->record($cur['json'], 'original', 'The city as first uploaded', $cur['saved_at']);
        $at = now_iso(); $this->record($json, $user, $message, $at); mirror_city($json); $this->prune();
        return ['rev' => city_rev($json), 'saved_at' => $at];
    }
    private function prune(): void { $f = glob($this->hdir() . '/*.json') ?: []; rsort($f); foreach (array_slice($f, (int)cfg()['history_keep']) as $old) @unlink($old); }
    public function history(int $limit): array {
        $f = glob($this->hdir() . '/*.json') ?: []; rsort($f); $out = [];
        foreach (array_slice($f, 0, $limit) as $h) { $m = json_decode((string)file_get_contents($h), true); if ($m) $out[] = ['rev' => $m['rev'], 'saved_at' => $m['saved_at'], 'user' => $m['user'], 'message' => $m['message']]; }
        return $out;
    }
    public function revision(string $rev): ?array {
        if (!preg_match('/^[a-f0-9]{16}$/', $rev)) return null;
        foreach (glob($this->hdir() . '/*-' . $rev . '.json') ?: [] as $h) { $m = json_decode((string)file_get_contents($h), true); if ($m) return ['rev' => $rev, 'saved_at' => $m['saved_at'], 'user' => $m['user'], 'message' => $m['message'], 'json' => city_json($m['city'])]; }
        return null;
    }
    private function ufile(): string { ensure_dir($this->s); return $this->s . '/users.json'; }
    private function users(): array { $f = $this->ufile(); return is_file($f) ? (json_decode((string)file_get_contents($f), true)['users'] ?? []) : []; }
    public function userCount(): int { return count($this->users()); }
    public function findUser(string $u): ?array { foreach ($this->users() as $x) if (strcasecmp($x['username'], $u) === 0) return $x; return null; }
    public function putUser(string $u, string $hash): void {
        $all = array_values(array_filter($this->users(), fn($x) => strcasecmp($x['username'], $u) !== 0));
        $all[] = ['username' => $u, 'hash' => $hash, 'created' => now_iso()];
        write_atomic($this->ufile(), json_encode(['users' => $all], JSON_PRETTY_PRINT));
        @chmod($this->ufile(), 0600);
    }
}

final class PdoStore implements Store {
    private PDO $db; private string $driver; private string $data;
    public function __construct(array $c) {
        $d = $c['db'];
        try { $this->db = new PDO($d['dsn'], $d['user'] ?? null, $d['pass'] ?? null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]); }
        catch (Throwable $e) { fail('Could not connect to the database. Check config.php.', 500); }
        $this->driver = $this->db->getAttribute(PDO::ATTR_DRIVER_NAME); $this->data = $c['data_dir'];
        $pk = $this->driver === 'sqlite' ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY';
        $body = $this->driver === 'mysql' ? 'MEDIUMTEXT' : 'TEXT';
        $tail = $this->driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
        $this->db->exec("CREATE TABLE IF NOT EXISTS village_revisions (id $pk, rev VARCHAR(40) NOT NULL, saved_at VARCHAR(32) NOT NULL, username VARCHAR(64) NOT NULL, message VARCHAR(500) NOT NULL, body $body NOT NULL)$tail");
        $this->db->exec("CREATE TABLE IF NOT EXISTS village_users (id $pk, username VARCHAR(64) NOT NULL UNIQUE, pass_hash VARCHAR(255) NOT NULL, created_at VARCHAR(32) NOT NULL)$tail");
    }
    public function name(): string { return $this->driver === 'mysql' ? 'mysql' : $this->driver; }
    public function current(): ?array {
        $r = $this->db->query('SELECT rev, saved_at, username, message, body FROM village_revisions ORDER BY id DESC LIMIT 1')->fetch();
        if ($r) return ['rev' => $r['rev'], 'json' => $r['body'], 'saved_at' => $r['saved_at'], 'user' => $r['username'], 'message' => $r['message']];
        $f = $this->data . '/city.json'; if (!is_file($f)) return null;
        $json = (string)file_get_contents($f);
        return ['rev' => city_rev($json), 'json' => $json, 'saved_at' => gmdate('Y-m-d\TH:i:s\Z', (int)filemtime($f)), 'user' => '', 'message' => ''];
    }
    private function insert(string $json, string $user, string $message, string $at): void {
        $st = $this->db->prepare('INSERT INTO village_revisions (rev, saved_at, username, message, body) VALUES (?, ?, ?, ?, ?)');
        $st->execute([city_rev($json), $at, substr($user, 0, 64), mb_substr($message, 0, 500), $json]);
    }
    public function save(string $json, string $user, string $message): array {
        $first = !$this->db->query('SELECT 1 FROM village_revisions LIMIT 1')->fetch();
        $cur = $first ? $this->current() : null;
        $this->db->beginTransaction();
        if ($cur) $this->insert($cur['json'], 'original', 'The city as first uploaded', $cur['saved_at']);
        $at = now_iso(); $this->insert($json, $user, $message, $at);
        $keep = (int)cfg()['history_keep'];
        $cut = $this->db->query('SELECT id FROM village_revisions ORDER BY id DESC LIMIT 1 OFFSET ' . $keep)->fetch();
        if ($cut) $this->db->prepare('DELETE FROM village_revisions WHERE id <= ?')->execute([$cut['id']]);
        $this->db->commit();
        mirror_city($json);
        return ['rev' => city_rev($json), 'saved_at' => $at];
    }
    public function history(int $limit): array {
        $st = $this->db->prepare('SELECT rev, saved_at, username AS user, message FROM village_revisions ORDER BY id DESC LIMIT ' . max(1, min(500, $limit)));
        $st->execute(); return $st->fetchAll();
    }
    public function revision(string $rev): ?array {
        $st = $this->db->prepare('SELECT rev, saved_at, username, message, body FROM village_revisions WHERE rev = ? ORDER BY id DESC LIMIT 1'); $st->execute([$rev]); $r = $st->fetch();
        return $r ? ['rev' => $r['rev'], 'saved_at' => $r['saved_at'], 'user' => $r['username'], 'message' => $r['message'], 'json' => $r['body']] : null;
    }
    public function userCount(): int { return (int)$this->db->query('SELECT COUNT(*) AS n FROM village_users')->fetch()['n']; }
    public function findUser(string $u): ?array {
        $st = $this->db->prepare('SELECT username, pass_hash FROM village_users WHERE LOWER(username) = LOWER(?)'); $st->execute([$u]); $r = $st->fetch();
        return $r ? ['username' => $r['username'], 'hash' => $r['pass_hash']] : null;
    }
    public function putUser(string $u, string $hash): void {
        $this->db->prepare('DELETE FROM village_users WHERE LOWER(username) = LOWER(?)')->execute([$u]);
        $this->db->prepare('INSERT INTO village_users (username, pass_hash, created_at) VALUES (?, ?, ?)')->execute([$u, $hash, now_iso()]);
    }
}

function store(): Store {
    static $s = null;
    if ($s) return $s;
    $c = cfg();
    return $s = (is_array($c['db']) && !empty($c['db']['dsn'])) ? new PdoStore($c) : new FileStore($c);
}
