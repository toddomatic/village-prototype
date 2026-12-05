<?php
/* scorm.php — the server-side way to build the SCORM package (v7). The admin normally builds it in the browser
 * (admin/scorm-export.js); this does the same with PHP's ZipArchive, for big towns or older browsers.
 *   POST {version:'1.2'|'2004', city, vendor?:bool}   (signed in + CSRF)  -> application/zip
 * Only a fixed list of public files goes in: index.html, styles.css, the js/ files the page loads, the draft city, the
 * models it uses, relative scenario pages and imsmanifest.xml. Never admin/, api/, storage/, tools/, config.php or docs.
 * With vendor:true it bundles three.js from jsDelivr (needs outbound https); otherwise the package uses the CDN. */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/';
const THREE_FILES = ['build/three.module.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/BufferGeometryUtils.js'];
const NEVER_RE = '~^(admin|api|storage|tools|reference|node_modules)/|^config(\.sample)?\.php$|\.md$|\.mjs$|^\.|(^|/)\.htaccess$~';

function x(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_XML1, 'UTF-8'); }
function manifest(string $version, string $title, string $id, array $files, $mastery): string {
    $ft = implode("\n", array_map(fn($f) => '      <file href="' . x($f) . '"/>', array_values(array_filter($files, fn($f) => $f !== 'imsmanifest.xml'))));
    $id = x($id); $t = x($title);
    if ($version === '2004') {
        $seq = $mastery === null ? '' : "\n        <imsss:sequencing>\n          <imsss:objectives>\n            <imsss:primaryObjective objectiveID=\"course-mastery\" satisfiedByMeasure=\"false\">\n              <imsss:minNormalizedMeasure>" . number_format($mastery / 100, 2, '.', '') . "</imsss:minNormalizedMeasure>\n            </imsss:primaryObjective>\n          </imsss:objectives>\n        </imsss:sequencing>";
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<manifest identifier=\"$id\" version=\"1\"\n  xmlns=\"http://www.imsglobal.org/xsd/imscp_v1p1\"\n  xmlns:adlcp=\"http://www.adlnet.org/xsd/adlcp_v1p3\"\n  xmlns:adlseq=\"http://www.adlnet.org/xsd/adlseq_v1p3\"\n  xmlns:adlnav=\"http://www.adlnet.org/xsd/adlnav_v1p3\"\n  xmlns:imsss=\"http://www.imsglobal.org/xsd/imsss\"\n  xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"\n  xsi:schemaLocation=\"http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd\">\n  <metadata>\n    <schema>ADL SCORM</schema>\n    <schemaversion>2004 4th Edition</schemaversion>\n  </metadata>\n  <organizations default=\"org-$id\">\n    <organization identifier=\"org-$id\">\n      <title>$t</title>\n      <item identifier=\"item-$id\" identifierref=\"res-$id\">\n        <title>$t</title>$seq\n      </item>\n    </organization>\n  </organizations>\n  <resources>\n    <resource identifier=\"res-$id\" type=\"webcontent\" adlcp:scormType=\"sco\" href=\"index.html\">\n$ft\n    </resource>\n  </resources>\n</manifest>\n";
    }
    $ms = $mastery === null ? '' : "\n        <adlcp:masteryscore>" . (int)round($mastery) . "</adlcp:masteryscore>";
    return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<manifest identifier=\"$id\" version=\"1\"\n  xmlns=\"http://www.imsproject.org/xsd/imscp_rootv1p1p2\"\n  xmlns:adlcp=\"http://www.adlnet.org/xsd/adlcp_rootv1p2\"\n  xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"\n  xsi:schemaLocation=\"http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd\">\n  <metadata>\n    <schema>ADL SCORM</schema>\n    <schemaversion>1.2</schemaversion>\n  </metadata>\n  <organizations default=\"org-$id\">\n    <organization identifier=\"org-$id\">\n      <title>$t</title>\n      <item identifier=\"item-$id\" identifierref=\"res-$id\" isvisible=\"true\">\n        <title>$t</title>$ms\n      </item>\n    </organization>\n  </organizations>\n  <resources>\n    <resource identifier=\"res-$id\" type=\"webcontent\" adlcp:scormtype=\"sco\" href=\"index.html\">\n$ft\n    </resource>\n  </resources>\n</manifest>\n";
}
function fetch_url(string $url): ?string {
    if (function_exists('curl_init')) { $h = curl_init($url); curl_setopt_array($h, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 20]); $b = curl_exec($h); $ok = curl_getinfo($h, CURLINFO_RESPONSE_CODE) === 200; curl_close($h); return $ok && is_string($b) ? $b : null; }
    if (!ini_get('allow_url_fopen')) return null;
    $b = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 20]])); return $b === false ? null : $b;
}

if (method() !== 'POST') fail('Method not allowed.', 405);
require_writer();
if (!class_exists('ZipArchive')) fail('This server has no ZipArchive. Use “Export SCORM package” in the browser instead.', 501, ['code' => 'no_zip']);
$c = cfg();
$in = body_json((int)$c['max_city_kb'] * 1024 + 4096);
$version = (string)($in['version'] ?? '1.2'); if (!in_array($version, ['1.2', '2004'], true)) fail('SCORM version must be 1.2 or 2004.');
$city = clean_city($in['city'] ?? null);
$city['course'] = ($city['course'] ?? []) + []; $city['course']['scormVersion'] = $version;
if (!empty($city['analytics']['enabled'])) {
    $ep = (string)($city['analytics']['endpoint'] ?? '');
    if (!preg_match('~^https://~', $ep)) { if (is_https()) $city['analytics']['endpoint'] = 'https://' . $_SERVER['HTTP_HOST'] . base_path() . 'api/events.php'; else $city['analytics']['enabled'] = false; }
}
$city['packagedAt'] = now_iso();
$site = rtrim($c['site_dir'], '/');
$files = [];
$add = function (string $rel, string $bytes) use (&$files) { if (preg_match(NEVER_RE, $rel)) fail('Refusing to package ' . $rel, 500); $files[$rel] = $bytes; };
$read = function (string $rel) use ($site): string { $p = realpath($site . '/' . $rel); if (!$p || strpos($p, realpath($site) . '/') !== 0 || !is_file($p)) fail('Missing site file: ' . $rel, 500); return (string)file_get_contents($p); };

$idx = $read('index.html');
$vendor = !empty($in['vendor']); $vendored = [];
if ($vendor) foreach (THREE_FILES as $f) { $b = fetch_url(THREE_CDN . $f); if ($b === null) { $vendored = []; break; } $vendored['vendor/three/' . $f] = $b; }
$vendor = (bool)$vendored;
$tag = '<meta name="village-package" content="' . ($version === '2004' ? 'scorm2004' : 'scorm12') . '">';
$pidx = preg_replace('/<meta name="village-package"[^>]*>\s*/', '', $idx);
$pidx = preg_replace('/(<meta charset="[^"]*">)/i', "$1\n" . $tag, $pidx, 1);
if ($vendor) $pidx = str_replace([THREE_CDN . 'build/three.module.js', THREE_CDN . 'examples/jsm/'], ['./vendor/three/build/three.module.js', './vendor/three/examples/jsm/'], $pidx);
$add('index.html', $pidx);
$add('styles.css', $read('styles.css'));
$scripts = [];
preg_match_all('~src="(js/[a-z0-9-]+\.js)~', $idx, $m); foreach ($m[1] as $s) $scripts[$s] = 1;
if (preg_match('/const files = \[([^\]]+)\]/', $idx, $mm)) { preg_match_all("/'([a-z0-9-]+)'/", $mm[1], $m2); foreach ($m2[1] as $s) $scripts['js/' . $s . '.js'] = 1; }
$cityJson = city_json($city);
foreach (array_keys($scripts) as $s) $add($s, $s === 'js/city-default.js' ? "/* city-default.js — GENERATED for this SCORM package. */\nwindow.Village = window.Village || {};\nwindow.Village.CITY_DEFAULT = " . json_encode(json_decode($cityJson), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . ";\n" : $read($s));
$add('data/city.json', $cityJson);
foreach ($city['buildings'] as $id => $b) {
    if (empty($b['model']['url']) || ($b['status'] ?? 'active') === 'empty') continue;
    $add('models/' . $id . '.glb', $read('models/' . $id . '.glb'));
}
foreach ($city['buildings'] as $b) {
    $u = (string)($b['scenario']['url'] ?? ''); if ($u === '' || preg_match('~^([a-z]+:|//|/|\.\./)~i', $u)) continue;
    $p = preg_replace('~[?#].*$~', '', preg_replace('~^\./~', '', $u)); if ($p === '' || preg_match(NEVER_RE, $p)) continue;
    $real = realpath($site . '/' . $p); if ($real && strpos($real, realpath($site) . '/') === 0 && is_file($real)) $add($p, (string)file_get_contents($real));
}
foreach ($vendored as $p => $b) $add($p, $b);
$list = array_keys($files); usort($list, fn($a, $b) => $a === 'index.html' ? -1 : ($b === 'index.html' ? 1 : strcmp($a, $b)));
$town = (string)($city['town']['name'] ?? 'course');
$title = trim((string)($city['course']['title'] ?? '')) ?: 'Welcome to ' . $town;
$ident = 'village-' . (slugify($town) ?: 'course');
$files['imsmanifest.xml'] = manifest($version, $title, $ident, $list, $city['course']['masteryScore'] ?? null);

$tmp = tempnam(sys_get_temp_dir(), 'vscorm');
$z = new ZipArchive();
if ($z->open($tmp, ZipArchive::OVERWRITE) !== true) fail('Could not build the zip.', 500);
foreach ($files as $p => $b) { $z->addFromString($p, $b); if (preg_match('/\.(glb|png|jpg)$/', $p)) $z->setCompressionName($p, ZipArchive::CM_STORE); }
$z->close();
$name = $ident . '-scorm' . ($version === '2004' ? '2004' : '12') . '.zip';
header('Content-Type: application/zip');
header('Content-Disposition: attachment; filename="' . $name . '"');
header('Content-Length: ' . filesize($tmp));
header('Cache-Control: no-store');
header('X-Village-Vendored: ' . ($vendor ? '1' : '0'));
readfile($tmp); @unlink($tmp);
