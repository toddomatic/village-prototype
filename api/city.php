<?php
/* city.php — the city data.
 *   GET   public: the current city JSON (what the site renders). Header X-Village-Rev carries its revision.
 *   POST  signed-in + CSRF: {city, message, baseRev, force?} -> saves a new revision (older ones stay in history). */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

if (method() === 'GET') {
    $cur = store()->current();
    if (!$cur) fail('No city has been published yet.', 404);
    header('X-Village-Rev: ' . $cur['rev']);
    header('ETag: "' . $cur['rev'] . '"');
    header('Access-Control-Expose-Headers: X-Village-Rev');
    if (trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''), '" ') === $cur['rev']) { http_response_code(304); exit; }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-cache');
    header('X-Content-Type-Options: nosniff');
    echo $cur['json'];
    exit;
}
if (method() !== 'POST') fail('Method not allowed.', 405);
$user = require_writer();
$max = (int)cfg()['max_city_kb'] * 1024;
$in = body_json($max + 4096);
$city = clean_city($in['city'] ?? null);
$cur = store()->current();
$base = (string)($in['baseRev'] ?? '');
if ($cur && $base !== $cur['rev'] && empty($in['force'])) fail('The city changed since you opened the admin (maybe on another device). Reload to get the latest, or publish anyway to overwrite it.', 409, ['code' => 'conflict', 'currentRev' => $cur['rev']]);
$city['rev'] = null; $city['updatedAt'] = now_iso(); $city['updatedBy'] = $user;
$json = city_json($city);
if (strlen($json) > $max) fail('The city file is larger than ' . cfg()['max_city_kb'] . ' KB.', 413);
// models listed in the city must exist
foreach ($city['buildings'] as $id => $b) if (!empty($b['model']) && !is_file(cfg()['models_dir'] . '/' . $id . '.glb')) fail("Building $id points at models/$id.glb, which is not on the server. Upload it first.", 400, ['code' => 'missing_model', 'id' => $id]);
$msg = trim((string)($in['message'] ?? '')) ?: 'Update the city';
$r = store()->save($json, $user, mb_substr($msg, 0, 500));
send_json(['ok' => true] + $r);
