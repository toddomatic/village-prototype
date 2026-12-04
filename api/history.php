<?php
/* history.php — published revisions of the city (newest first) and restore.
 *   GET                -> list (signed in)
 *   GET ?rev=<rev>     -> that revision's city JSON (signed in)
 *   POST {action:'restore', rev}  (CSRF) -> publishes that revision again as the newest one */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

if (method() === 'GET') {
    require_reader();
    if (isset($_GET['rev'])) {
        $r = store()->revision((string)$_GET['rev']); if (!$r) fail('No such revision.', 404);
        send_json(['ok' => true, 'rev' => $r['rev'], 'saved_at' => $r['saved_at'], 'user' => $r['user'], 'message' => $r['message'], 'city' => json_decode($r['json'], true)]);
    }
    $cur = store()->current();
    send_json(['ok' => true, 'current' => $cur ? $cur['rev'] : null, 'revisions' => store()->history(min(200, max(1, (int)($_GET['limit'] ?? 50))))]);
}
if (method() !== 'POST') fail('Method not allowed.', 405);
$user = require_writer();
$in = body_json(4096);
if (($in['action'] ?? '') !== 'restore') fail('Unknown action.');
$r = store()->revision((string)($in['rev'] ?? ''));
if (!$r) fail('No such revision.', 404);
$city = clean_city(json_decode($r['json'], true));
foreach ($city['buildings'] as $id => $b) if (!empty($b['model']) && !is_file(cfg()['models_dir'] . '/' . $id . '.glb')) $city['buildings'][$id]['model'] = null; // its model was removed since: fall back to the blockout
$city['updatedAt'] = now_iso(); $city['updatedBy'] = $user;
$out = store()->save(city_json($city), $user, 'Restored revision ' . $r['rev'] . ' from ' . $r['saved_at']);
send_json(['ok' => true] + $out);
