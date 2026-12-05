<?php
/* presets.php — saved versions of the whole town ("Spring onboarding", "Branch training"…) for the admin (v7).
 *   GET                                   -> {presets:[{slug,name,saved_at,user,buildings}]}   (signed in)
 *   GET ?slug=…                           -> {slug,name,saved_at,user,city}                     (signed in)
 *   POST {action:'save', name, city, slug?}  (CSRF) new preset, or overwrite slug
 *   POST {action:'duplicate', slug, name}    (CSRF)
 *   POST {action:'delete', slug}             (CSRF)
 * Loading a preset only puts it into the admin's draft; nothing goes live until you publish. */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

$c = cfg();
if (method() === 'GET') {
    require_reader();
    if (isset($_GET['slug'])) {
        $p = store()->preset((string)$_GET['slug']); if (!$p) fail('That preset is gone.', 404);
        send_json(['ok' => true, 'slug' => $p['slug'], 'name' => $p['name'], 'saved_at' => $p['saved_at'], 'user' => $p['user'], 'city' => json_decode($p['json'])]);
    }
    send_json(['ok' => true, 'presets' => store()->presets()]);
}
if (method() !== 'POST') fail('Method not allowed.', 405);
$user = require_writer();
$in = body_json((int)$c['max_city_kb'] * 1024 + 4096);
$action = (string)($in['action'] ?? '');
$name = trim(preg_replace('/\s+/', ' ', (string)($in['name'] ?? '')));
$unique = function (string $base): string { $all = array_column(store()->presets(), 'slug'); $s = $base; $i = 2; while (in_array($s, $all, true)) $s = substr($base, 0, 44) . '-' . $i++; return $s; };

if ($action === 'save') {
    if ($name === '' || mb_strlen($name) > 80) fail('Give the preset a name (up to 80 characters).');
    $city = clean_city($in['city'] ?? null);
    $slug = (string)($in['slug'] ?? '');
    if ($slug !== '' && (!preg_match(SLUG_RE, $slug) || !store()->preset($slug))) fail('That preset is gone.', 404);
    if ($slug === '') { if (count(store()->presets()) >= (int)$c['max_presets']) fail('That is a lot of presets. Delete one first.'); $slug = $unique(slugify($name)); }
    store()->putPreset($slug, $name, city_json($city), $user);
    send_json(['ok' => true, 'slug' => $slug, 'presets' => store()->presets()]);
}
if ($action === 'duplicate') {
    $p = store()->preset((string)($in['slug'] ?? '')); if (!$p) fail('That preset is gone.', 404);
    if ($name === '') $name = mb_substr($p['name'] . ' (copy)', 0, 80);
    if (count(store()->presets()) >= (int)$c['max_presets']) fail('That is a lot of presets. Delete one first.');
    $slug = $unique(slugify($name)); store()->putPreset($slug, $name, $p['json'], $user);
    send_json(['ok' => true, 'slug' => $slug, 'presets' => store()->presets()]);
}
if ($action === 'delete') {
    if (!store()->deletePreset((string)($in['slug'] ?? ''))) fail('That preset is gone.', 404);
    send_json(['ok' => true, 'presets' => store()->presets()]);
}
fail('Unknown action.');
