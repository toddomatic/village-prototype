<?php
/* events.php — anonymous usage counts for the Usage tab (v7). Off unless the admin turns "Count visits" on.
 *   GET  ?ping=1                     -> {api:'village-events', collecting}  (public, CORS: also answers from inside an LMS)
 *   POST {v:1, sid, learner?, events:[{k, b, t, s?}]}  (public, text/plain so browsers send it without a pre-flight)
 *   GET  ?from=YYYY-MM-DD&to=…       -> the dashboard summary (signed in)
 *   POST ?admin=clear                -> delete all usage rows (signed in + CSRF)
 * Stored per event: day, time, the random per-visit id the page made up, kind, building id, score. Never the IP address,
 * the user agent or any name. An LMS learner id is only kept (as a salted hash) when the admin opted in. */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

function cors(): void {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Max-Age: 86400');
}
/** The city's own switch (admin → Usage) plus config.php's master switch. */
function collecting(): array {
    $cur = store()->current();
    $city = $cur ? (json_decode($cur['json'], true) ?: []) : [];
    $a = is_array($city['analytics'] ?? null) ? $city['analytics'] : [];
    return [!empty(cfg()['analytics']) && !empty($a['enabled']), $city, !empty($a['includeLearnerId'])];
}
function learner_hash(string $id): string {
    $f = cfg()['storage_dir'] . '/analytics-salt.txt';
    if (!is_file($f)) { ensure_dir(dirname($f)); file_put_contents($f, bin2hex(random_bytes(32)), LOCK_EX); @chmod($f, 0600); }
    return substr(hash_hmac('sha256', $id, trim((string)file_get_contents($f))), 0, 16);
}
function day_param(string $k, string $def): string { $v = (string)($_GET[$k] ?? ''); return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : $def; }

$m = method();
if ($m === 'OPTIONS') { cors(); http_response_code(204); exit; }

if ($m === 'GET' && isset($_GET['ping'])) { cors(); [$on] = collecting(); send_json(['ok' => true, 'api' => 'village-events', 'version' => VILLAGE_API_VERSION, 'collecting' => $on]); }

if ($m === 'GET') {
    require_reader();
    $to = day_param('to', gmdate('Y-m-d')); $from = day_param('from', gmdate('Y-m-d', time() - 86400 * 29));
    if ($from > $to) [$from, $to] = [$to, $from];
    [$on] = collecting();
    send_json(['ok' => true, 'collecting' => $on, 'masterSwitch' => !empty(cfg()['analytics'])] + store()->eventSummary($from, $to));
}

if ($m !== 'POST') fail('Method not allowed.', 405);

if (($_GET['admin'] ?? '') === 'clear') { require_writer(); store()->clearEvents(); send_json(['ok' => true]); }

cors();
[$on, $city, $withLearner] = collecting();
if (!$on) { http_response_code(204); exit; } // switched off: accept and drop, quietly
$in = body_json(32768);
$sid = (string)($in['sid'] ?? '');
if (!preg_match('/^[a-f0-9]{16}$/', $sid)) fail('Bad visit id.');
$events = $in['events'] ?? null;
if (!is_array($events) || !$events) fail('No events.');
if (count($events) > 50) fail('Too many events in one batch.', 413);

// light abuse guard: per-IP hourly count, kept as a hashed file name only
$rk = cfg()['storage_dir'] . '/ratelimit'; ensure_dir($rk);
$rf = $rk . '/ev-' . substr(hash('sha256', client_ip() . gmdate('YmdH')), 0, 24);
$n = is_file($rf) ? (int)file_get_contents($rf) : 0;
if ($n + count($events) > (int)cfg()['analytics_max_per_hour']) fail('Slow down a little.', 429);
file_put_contents($rf, (string)($n + count($events)), LOCK_EX);
if (random_int(1, 40) === 1) foreach (glob($rk . '/ev-*') ?: [] as $old) if (filemtime($old) < time() - 7200) @unlink($old);

$known = is_array($city['buildings'] ?? null) ? $city['buildings'] : [];
$learner = null;
if ($withLearner && is_string($in['learner'] ?? null) && $in['learner'] !== '') $learner = learner_hash(mb_substr($in['learner'], 0, 255));
$rows = []; $now = time();
foreach ($events as $e) {
    if (!is_array($e)) continue;
    $k = (string)($e['k'] ?? ''); if (!in_array($k, EVENT_KINDS, true)) continue;
    $b = (string)($e['b'] ?? '');
    if ($k !== 'course_complete' && (!valid_id($b) || !isset($known[$b]))) continue;
    if ($k === 'course_complete') $b = '';
    $t = (int)($e['t'] ?? $now); if ($t > $now + 300 || $t < $now - 86400) $t = $now; // trust the browser clock only a little
    $s = $e['s'] ?? null; $s = is_numeric($s) ? max(0, min(100, (int)round((float)$s))) : null;
    $rows[] = ['day' => gmdate('Y-m-d', $t), 'at' => gmdate('Y-m-d\TH:i:s\Z', $t), 'sid' => $sid, 'kind' => $k, 'building' => $b, 'score' => $s, 'learner' => $learner];
}
if ($rows) store()->addEvents($rows);
send_json(['ok' => true, 'stored' => count($rows)]);
