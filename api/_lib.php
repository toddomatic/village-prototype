<?php
/* _lib.php — shared plumbing for the Village admin API (PHP 8.x, no framework, no Composer).
 * Storage: flat files by default (data/city.json + models/ + storage/), or PDO (MySQL, or SQLite for testing) for the city
 * data, users and revision history when config.php has a 'db' block. Models are always files (models/<id>.glb).
 * Never served directly (see api/.htaccess). */
declare(strict_types=1);

const VILLAGE_API_VERSION = 7;
const EVENT_KINDS = ['visit', 'scenario_start', 'module_complete', 'course_complete'];
const SLUG_RE = '/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/';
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
        'analytics' => true,                          // api/events.php may collect, but only while the admin's Usage switch is on too
        'analytics_keep_days' => 400,                 // older usage rows are dropped
        'analytics_max_per_hour' => 900,              // events per IP per hour (the IP itself is never stored)
        'max_presets' => 60,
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
    $out['schema'] = 3;   // v8: theme wording (sales & support / classic), labels.modules, economy.monthlyGoal
    foreach ($city['buildings'] as $id => $b) {
        if (!valid_id((string)$id) || !is_array($b)) fail('Bad building id: ' . substr((string)$id, 0, 40));
        // v7: status replaces the old "hidden" flag (hidden:true becomes an empty lot)
        $st = $b['status'] ?? (!empty($b['hidden']) ? 'empty' : 'active');
        if (!in_array($st, ['active', 'soon', 'empty'], true)) fail("Building $id: status must be active, soon or empty.");
        $out['buildings'][$id]['status'] = $st; unset($out['buildings'][$id]['hidden']);
        if (isset($b['signMatchesName']) && !is_bool($b['signMatchesName'])) fail("Building $id: signMatchesName must be true or false.");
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
    if (isset($out['course'])) $out['course'] = clean_course($out['course'], array_keys($city['buildings']));
    if (isset($out['analytics'])) {
        $a = $out['analytics']; if (!is_array($a)) fail('Usage settings must be an object.');
        $ep = (string)($a['endpoint'] ?? '');
        if ($ep !== '' && !preg_match('~^(https://|api/|\.{0,2}/)~', $ep)) fail('The usage endpoint must start with https:// or be a relative path.');
        $out['analytics'] = ['enabled' => !empty($a['enabled']), 'includeLearnerId' => !empty($a['includeLearnerId'])] + ($ep !== '' ? ['endpoint' => mb_substr($ep, 0, 300)] : []);
    }
    if (isset($out['labels'])) {
        if (!is_array($out['labels'])) fail('Labels must be an object.');
        foreach ($out['labels'] as $k => $v) if (!in_array($k, ['population', 'happiness', 'budget', 'modules'], true) || !is_string($v) || mb_strlen($v) > 24) fail('Stat labels: top stats 1–3 and the course counter, up to 24 characters each.');
    }
    if (isset($out['theme'])) $out['theme'] = clean_theme($out['theme']);
    if (isset($out['economy'])) { if (!is_array($out['economy'])) fail('Economy must be an object.'); foreach ($out['economy'] as $k => $v) if (!is_numeric($v) || $v < 0 || $v > 1e9) fail("Economy: $k must be a number from 0 to 1,000,000,000."); }
    return $out;
}
/** v8: the theme block: a built-in wording preset id plus sparse text overrides (groups, segments, names, building stat labels, overlays, stat tips). */
function clean_theme($t): array {
    if (!is_array($t) || ($t !== [] && array_keys($t) === range(0, count($t) - 1))) fail('Theme wording must be an object.');
    $presets = ['sales-support', 'classic'];
    $out = ['preset' => (string)($t['preset'] ?? 'sales-support')];
    if (!in_array($out['preset'], $presets, true)) fail('Theme: unknown wording preset.');
    $str = function ($v, int $max, string $what): ?string {
        if ($v === null) return null;
        if (!is_string($v) || mb_strlen($v) > $max) fail("Theme: $what must be text up to $max characters.");
        $v = trim($v); return $v === '' ? null : $v;
    };
    $key = function ($k, string $what): string { $k = (string)$k; if (!preg_match('/^[A-Za-z0-9_-]{1,32}$/', $k)) fail("Theme: bad $what name."); return $k; };
    foreach (['groups' => 40, 'zones' => 40, 'names' => 40, 'fields' => 48] as $g => $max) {
        if (!isset($t[$g])) continue;
        if (!is_array($t[$g])) fail("Theme: $g must be an object.");
        $out[$g] = [];
        foreach ($t[$g] as $k => $v) { $s = $str($v, $max, "$g " . $key($k, $g)); if ($s !== null) $out[$g][$k] = $s; }
    }
    if (isset($t['layers'])) {
        if (!is_array($t['layers'])) fail('Theme: layers must be an object.');
        $out['layers'] = [];
        foreach ($t['layers'] as $id => $l) {
            $key($id, 'layer'); if (!is_array($l)) fail('Theme: each overlay must be an object.');
            $c = [];
            foreach (['label' => 32, 'desc' => 120, 'low' => 24, 'high' => 24, 'note' => 80, 'unit' => 16] as $k => $max) { $s = $str($l[$k] ?? null, $max, "overlay $id $k"); if ($s !== null) $c[$k] = $s; }
            if (isset($l['items'])) { if (!is_array($l['items']) || count($l['items']) > 6) fail("Theme: overlay $id legend entries must be a short list."); $c['items'] = array_map(fn($x) => (string)$str($x, 40, "overlay $id legend entry"), array_values($l['items'])); }
            if (isset($l['hidden'])) { if (!is_bool($l['hidden'])) fail("Theme: overlay $id hidden must be true or false."); $c['hidden'] = $l['hidden']; }
            if ($c) $out['layers'][$id] = $c;
        }
    }
    if (isset($t['stats'])) {
        if (!is_array($t['stats'])) fail('Theme: stats must be an object.');
        $out['stats'] = [];
        foreach ($t['stats'] as $k => $v) {
            if (!in_array($k, ['population', 'happiness', 'budget'], true) || !is_array($v)) fail('Theme: stat tips are for the three top stats.');
            $c = []; foreach (['short' => 12, 'tip' => 120, 'unit' => 8] as $kk => $max) { $s = $str($v[$kk] ?? null, $max, "stat $k $kk"); if ($s !== null) $c[$kk] = $s; }
            if ($c) $out['stats'][$k] = $c;
        }
    }
    return $out;
}
/** The course block: which Active buildings are required, the rule, the mastery score, SCORM version and learning path. */
function clean_course($c, array $ids): array {
    if (!is_array($c)) fail('Course settings must be an object.');
    $list = function ($v, string $what) use ($ids): array {
        if ($v === null) return [];
        if (!is_array($v)) fail("Course: $what must be a list of building ids.");
        $o = [];
        foreach ($v as $id) { if (!is_string($id) || !in_array($id, $ids, true)) fail("Course: $what has an unknown building."); if (!in_array($id, $o, true)) $o[] = $id; }
        return $o;
    };
    $out = ['title' => mb_substr(trim((string)($c['title'] ?? '')), 0, 120)];
    $v = (string)($c['scormVersion'] ?? '1.2'); if (!in_array($v, ['1.2', '2004'], true)) fail('Course: SCORM version must be 1.2 or 2004.');
    $out['scormVersion'] = $v;
    if (array_key_exists('required', $c) && $c['required'] !== null) $out['required'] = $list($c['required'], 'required modules');
    $out['order'] = $list($c['order'] ?? [], 'the order');
    $rule = (string)($c['rule'] ?? 'all'); if (!in_array($rule, ['all', 'count'], true)) fail('Course: rule must be all or count.');
    $out['rule'] = $rule;
    $out['count'] = max(1, min(500, (int)($c['count'] ?? 1)));
    $m = $c['masteryScore'] ?? null;
    if ($m !== null && $m !== '' && (!is_numeric($m) || $m < 0 || $m > 100)) fail('Course: mastery score must be 0–100 (or empty).');
    $out['masteryScore'] = ($m === null || $m === '') ? null : (int)round((float)$m);
    $out['freeRoam'] = !array_key_exists('freeRoam', $c) || $c['freeRoam'] !== false;
    $pr = $c['prereqs'] ?? [];
    if (!is_array($pr)) fail('Course: prerequisites must be an object.');
    $out['prereqs'] = [];
    foreach ($pr as $id => $need) { if (!in_array((string)$id, $ids, true)) fail('Course: prerequisites name an unknown building.'); $n = array_values(array_filter($list($need, 'prerequisites'), fn($x) => $x !== (string)$id)); $out['prereqs'][(string)$id] = $n; }
    return $out;
}
/** PHP decodes {} and [] alike; put the empty objects back so the file round-trips with JS. */
function city_objects(array $c): array {
    $o = fn($v) => (is_array($v) && $v === []) ? new stdClass() : $v;
    if (isset($c['course']) && is_array($c['course']) && array_key_exists('prereqs', $c['course'])) $c['course']['prereqs'] = $o($c['course']['prereqs']);
    foreach (['town', 'economy', 'happiness', 'progress', 'overlay', 'scenarios', 'buildings', 'labels', 'analytics', 'theme'] as $k) if (array_key_exists($k, $c)) $c[$k] = $o($c[$k]);
    if (isset($c['theme']) && is_array($c['theme'])) { foreach (['groups', 'zones', 'names', 'fields', 'layers', 'stats'] as $k) if (array_key_exists($k, $c['theme'])) $c['theme'][$k] = $o($c['theme'][$k]); }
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
    // v7: anonymous usage events + town presets
    public function addEvents(array $rows): void;        // rows: ['day','at','sid','kind','building','score','learner']
    public function eventSummary(string $from, string $to): array;
    public function clearEvents(): void;
    public function presets(): array;                    // [['slug','name','saved_at','user','buildings']]
    public function preset(string $slug): ?array;        // + 'json'
    public function putPreset(string $slug, string $name, string $json, string $user): void;
    public function deletePreset(string $slug): bool;
}

/** Fold event rows (any iterable) into the dashboard shape. Shared by both stores. */
function summarize_events(iterable $rows, string $from, string $to): array {
    $tot = []; $sess = []; $b = []; $days = []; $all = [];
    foreach (EVENT_KINDS as $k) { $tot[$k] = 0; $sess[$k] = []; }
    foreach ($rows as $r) {
        $k = $r['kind']; if (!isset($tot[$k])) continue;
        $tot[$k]++; $sess[$k][$r['sid']] = 1; $all[$r['sid']] = 1;
        $d = $r['day']; if (!isset($days[$d])) $days[$d] = array_fill_keys(EVENT_KINDS, 0); $days[$d][$k]++;
        if ($r['building'] !== '' && $k !== 'course_complete') {
            $id = $r['building']; if (!isset($b[$id])) $b[$id] = ['visit' => 0, 'scenario_start' => 0, 'module_complete' => 0, 'scores' => 0, 'scoreN' => 0];
            $b[$id][$k]++;
            if ($k === 'module_complete' && $r['score'] !== null && $r['score'] !== '') { $b[$id]['scores'] += (float)$r['score']; $b[$id]['scoreN']++; }
        }
    }
    foreach ($b as $id => $x) { $b[$id]['avgScore'] = $x['scoreN'] ? round($x['scores'] / $x['scoreN']) : null; unset($b[$id]['scores'], $b[$id]['scoreN']); }
    ksort($days); $dl = []; foreach ($days as $d => $x) $dl[] = ['day' => $d] + $x;
    $labels = ['visit' => 'Visited a building', 'scenario_start' => 'Started a training scenario', 'module_complete' => 'Completed a module', 'course_complete' => 'Completed the course'];
    $funnel = []; foreach (EVENT_KINDS as $k) $funnel[] = ['step' => $k, 'label' => $labels[$k], 'sessions' => count($sess[$k])];
    return ['from' => $from, 'to' => $to, 'sessions' => count($all), 'totals' => $tot, 'funnel' => $funnel, 'buildings' => $b ?: new stdClass(), 'days' => $dl];
}
function slugify(string $name): string { $s = strtolower(trim(preg_replace('/[^a-z0-9]+/i', '-', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $name) ?: $name), '-')); return substr($s !== '' ? $s : 'preset', 0, 48); }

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
    // usage: one JSON line per event in storage/events/YYYY-MM-DD.jsonl (append + lock; old days are deleted)
    private function edir(): string { $d = $this->s . '/events'; ensure_dir($d); return $d; }
    public function addEvents(array $rows): void {
        $by = []; foreach ($rows as $r) $by[$r['day']][] = json_encode($r, JSON_UNESCAPED_SLASHES);
        foreach ($by as $day => $lines) file_put_contents($this->edir() . '/' . $day . '.jsonl', implode("\n", $lines) . "\n", FILE_APPEND | LOCK_EX);
        if (random_int(1, 50) === 1) { $cut = gmdate('Y-m-d', time() - 86400 * (int)cfg()['analytics_keep_days']); foreach (glob($this->edir() . '/*.jsonl') ?: [] as $f) if (basename($f, '.jsonl') < $cut) @unlink($f); }
    }
    public function eventSummary(string $from, string $to): array {
        $dir = $this->edir();
        $gen = function () use ($dir, $from, $to) {
            foreach (glob($dir . '/*.jsonl') ?: [] as $f) {
                $d = basename($f, '.jsonl'); if ($d < $from || $d > $to) continue;
                $h = fopen($f, 'rb'); if (!$h) continue;
                while (($line = fgets($h)) !== false) { $r = json_decode($line, true); if (is_array($r) && isset($r['kind'], $r['sid'], $r['day'])) yield $r + ['building' => '', 'score' => null]; }
                fclose($h);
            }
        };
        return summarize_events($gen(), $from, $to);
    }
    public function clearEvents(): void { foreach (glob($this->edir() . '/*.jsonl') ?: [] as $f) @unlink($f); }
    // presets: storage/presets/<slug>.json = {name, saved_at, user, city}
    private function pdir(): string { $d = $this->s . '/presets'; ensure_dir($d); return $d; }
    public function presets(): array {
        $out = [];
        foreach (glob($this->pdir() . '/*.json') ?: [] as $f) { $m = json_decode((string)file_get_contents($f), true); if ($m) $out[] = ['slug' => basename($f, '.json'), 'name' => $m['name'] ?? '', 'saved_at' => $m['saved_at'] ?? '', 'user' => $m['user'] ?? '', 'buildings' => count($m['city']['buildings'] ?? [])]; }
        usort($out, fn($a, $b) => strcmp($b['saved_at'], $a['saved_at'])); return $out;
    }
    public function preset(string $slug): ?array {
        if (!preg_match(SLUG_RE, $slug)) return null; $f = $this->pdir() . '/' . $slug . '.json'; if (!is_file($f)) return null;
        $m = json_decode((string)file_get_contents($f), true); if (!$m) return null;
        return ['slug' => $slug, 'name' => $m['name'] ?? '', 'saved_at' => $m['saved_at'] ?? '', 'user' => $m['user'] ?? '', 'json' => city_json($m['city'])];
    }
    public function putPreset(string $slug, string $name, string $json, string $user): void {
        write_atomic($this->pdir() . '/' . $slug . '.json', json_encode(['name' => $name, 'saved_at' => now_iso(), 'user' => $user, 'city' => json_decode($json)], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    }
    public function deletePreset(string $slug): bool { if (!preg_match(SLUG_RE, $slug)) return false; $f = $this->pdir() . '/' . $slug . '.json'; return is_file($f) && @unlink($f); }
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
        // v7: anonymous usage events (no IPs, no names) and saved town presets
        $this->db->exec("CREATE TABLE IF NOT EXISTS village_events (id $pk, day CHAR(10) NOT NULL, at VARCHAR(32) NOT NULL, sid CHAR(16) NOT NULL, kind VARCHAR(20) NOT NULL, building VARCHAR(64) NOT NULL, score SMALLINT NULL, learner CHAR(16) NULL)$tail");
        try { $this->db->exec('CREATE INDEX village_events_day ON village_events (day)'); } catch (Throwable $e) { /* already there */ }
        $this->db->exec("CREATE TABLE IF NOT EXISTS village_presets (id $pk, slug VARCHAR(48) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL, saved_at VARCHAR(32) NOT NULL, username VARCHAR(64) NOT NULL, buildings INT NOT NULL, body $body NOT NULL)$tail");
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
    public function addEvents(array $rows): void {
        $st = $this->db->prepare('INSERT INTO village_events (day, at, sid, kind, building, score, learner) VALUES (?, ?, ?, ?, ?, ?, ?)');
        $this->db->beginTransaction();
        foreach ($rows as $r) $st->execute([$r['day'], $r['at'], $r['sid'], $r['kind'], $r['building'], $r['score'], $r['learner']]);
        $this->db->commit();
        if (random_int(1, 50) === 1) $this->db->prepare('DELETE FROM village_events WHERE day < ?')->execute([gmdate('Y-m-d', time() - 86400 * (int)cfg()['analytics_keep_days'])]);
    }
    public function eventSummary(string $from, string $to): array {
        $st = $this->db->prepare('SELECT day, sid, kind, building, score FROM village_events WHERE day >= ? AND day <= ? ORDER BY id');
        $st->execute([$from, $to]);
        $gen = function () use ($st) { while ($r = $st->fetch()) yield $r; };
        return summarize_events($gen(), $from, $to);
    }
    public function clearEvents(): void { $this->db->exec('DELETE FROM village_events'); }
    public function presets(): array {
        return array_map(fn($r) => $r + ['buildings' => (int)$r['buildings']], $this->db->query('SELECT slug, name, saved_at, username AS user, buildings FROM village_presets ORDER BY saved_at DESC, id DESC')->fetchAll());
    }
    public function preset(string $slug): ?array {
        $st = $this->db->prepare('SELECT slug, name, saved_at, username, body FROM village_presets WHERE slug = ?'); $st->execute([$slug]); $r = $st->fetch();
        return $r ? ['slug' => $r['slug'], 'name' => $r['name'], 'saved_at' => $r['saved_at'], 'user' => $r['username'], 'json' => $r['body']] : null;
    }
    public function putPreset(string $slug, string $name, string $json, string $user): void {
        $n = count((array)(json_decode($json, true)['buildings'] ?? []));
        $this->db->beginTransaction();
        $this->db->prepare('DELETE FROM village_presets WHERE slug = ?')->execute([$slug]);
        $this->db->prepare('INSERT INTO village_presets (slug, name, saved_at, username, buildings, body) VALUES (?, ?, ?, ?, ?, ?)')->execute([$slug, mb_substr($name, 0, 80), now_iso(), substr($user, 0, 64), $n, $json]);
        $this->db->commit();
    }
    public function deletePreset(string $slug): bool { $st = $this->db->prepare('DELETE FROM village_presets WHERE slug = ?'); $st->execute([$slug]); return $st->rowCount() > 0; }
}

function store(): Store {
    static $s = null;
    if ($s) return $s;
    $c = cfg();
    return $s = (is_array($c['db']) && !empty($c['db']['dsn'])) ? new PdoStore($c) : new FileStore($c);
}
