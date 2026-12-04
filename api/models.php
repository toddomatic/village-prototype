<?php
/* models.php — replacement building models, stored as models/<id>.glb (public, the site loads them directly).
 *   GET                         -> list of models on the server (signed in)
 *   GET ?backups=<id>           -> earlier versions of one model (signed in)
 *   POST multipart: action=upload, id, file      (CSRF)  validates the .glb header + size, writes atomically, backs up the old one
 *   POST JSON {action:'delete', id}               (CSRF)  backs up, then removes
 *   POST JSON {action:'restore', id, backup}      (CSRF)  puts a backed-up version back */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

$c = cfg(); $dir = $c['models_dir']; $max = (int)$c['max_model_mb'] * 1048576;
function bdir(string $id): string { $d = cfg()['storage_dir'] . '/history/models/' . $id; ensure_dir($d); return $d; }
function backup_model(string $id): ?string {
    $f = cfg()['models_dir'] . '/' . $id . '.glb'; if (!is_file($f)) return null;
    $name = stamp() . '.glb'; if (!@copy($f, bdir($id) . '/' . $name)) fail('Could not back up the old model.', 500);
    return $name;
}
/** glTF 2.0 binary: "glTF", version 2, total length == file size, first chunk is JSON. */
function check_glb(string $path, int $size): ?string {
    $h = fopen($path, 'rb'); if (!$h) return 'Could not read the upload.';
    $head = fread($h, 20); fclose($h);
    if (strlen($head) < 20) return 'File is too small to be a .glb.';
    $u = unpack('a4magic/Vversion/Vlength/VchunkLen/VchunkType', $head);
    if ($u['magic'] !== 'glTF') return 'Not a binary glTF (.glb) file. Export as glTF Binary (.glb).';
    if ($u['version'] !== 2) return 'Only glTF 2.0 .glb files are supported.';
    if ($u['length'] !== $size) return 'The .glb looks truncated (header says ' . $u['length'] . ' bytes, got ' . $size . ').';
    if ($u['chunkType'] !== 0x4E4F534A) return 'The .glb is missing its JSON chunk.';
    return null;
}

if (method() === 'GET') {
    require_reader();
    if (isset($_GET['backups'])) {
        $id = (string)$_GET['backups']; if (!valid_id($id)) fail('Bad building id.');
        $list = []; foreach (glob(bdir($id) . '/*.glb') ?: [] as $f) $list[] = ['backup' => basename($f), 'size' => filesize($f), 'saved_at' => gmdate('Y-m-d\TH:i:s\Z', (int)filemtime($f))];
        usort($list, fn($a, $b) => strcmp($b['backup'], $a['backup']));
        send_json(['ok' => true, 'id' => $id, 'backups' => $list]);
    }
    $out = []; foreach (glob($dir . '/*.glb') ?: [] as $f) { $id = basename($f, '.glb'); if (valid_id($id)) $out[] = ['id' => $id, 'url' => 'models/' . $id . '.glb', 'size' => filesize($f), 'saved_at' => gmdate('Y-m-d\TH:i:s\Z', (int)filemtime($f))]; }
    send_json(['ok' => true, 'models' => $out, 'maxMb' => $c['max_model_mb']]);
}
if (method() !== 'POST') fail('Method not allowed.', 405);
$user = require_writer();

if (str_starts_with((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/form-data')) {
    if (($_POST['action'] ?? '') !== 'upload') fail('Unknown action.');
    $id = (string)($_POST['id'] ?? ''); if (!valid_id($id)) fail('Bad building id.');
    $f = $_FILES['file'] ?? null;
    if (!$f || !is_array($f) || ($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        $e = $f['error'] ?? UPLOAD_ERR_NO_FILE;
        fail(in_array($e, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'That file is bigger than the server allows (see upload_max_filesize).' : 'No file arrived.', in_array($e, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400);
    }
    $size = (int)$f['size'];
    if ($size > $max) fail('Models are limited to ' . $c['max_model_mb'] . ' MB.', 413);
    if (!is_uploaded_file($f['tmp_name'])) fail('Upload refused.', 400);
    $bad = check_glb($f['tmp_name'], $size); if ($bad) fail($bad, 415, ['code' => 'bad_glb']);
    ensure_dir($dir);
    $prev = backup_model($id);
    $tmp = $dir . '/.' . $id . '.' . bin2hex(random_bytes(6)) . '.tmp';
    if (!@move_uploaded_file($f['tmp_name'], $tmp)) fail('Could not store the upload.', 500);
    @chmod($tmp, 0644);
    if (!@rename($tmp, $dir . '/' . $id . '.glb')) { @unlink($tmp); fail('Could not replace the model.', 500); }
    send_json(['ok' => true, 'id' => $id, 'url' => 'models/' . $id . '.glb', 'size' => $size, 'sha256' => hash_file('sha256', $dir . '/' . $id . '.glb'), 'backup' => $prev, 'by' => $user]);
}

$in = body_json(4096);
$id = (string)($in['id'] ?? ''); if (!valid_id($id)) fail('Bad building id.');
$action = (string)($in['action'] ?? '');
if ($action === 'delete') {
    $f = $dir . '/' . $id . '.glb';
    if (!is_file($f)) send_json(['ok' => true, 'id' => $id, 'deleted' => false]);
    $b = backup_model($id); @unlink($f);
    send_json(['ok' => true, 'id' => $id, 'deleted' => true, 'backup' => $b]);
}
if ($action === 'restore') {
    $name = (string)($in['backup'] ?? '');
    if (!preg_match('/^\d{8}-\d{6}(\d{6})?-[a-f0-9]{5}\.glb$/', $name)) fail('Bad backup name.');
    $src = bdir($id) . '/' . $name; if (!is_file($src)) fail('No such backup.', 404);
    $prev = backup_model($id);
    write_atomic($dir . '/' . $id . '.glb', (string)file_get_contents($src));
    send_json(['ok' => true, 'id' => $id, 'url' => 'models/' . $id . '.glb', 'backup' => $prev]);
}
fail('Unknown action.');
