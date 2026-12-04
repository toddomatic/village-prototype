<?php
/* setup.php — one-time setup: creates config.php (files or MySQL) and the first admin user. DELETE THIS FILE AFTERWARDS.
 *
 * Web:  open https://your-site/admin/setup.php. To prove you own the server it asks for a one-time code that it writes to
 *       storage/setup-code.txt (read that file over SFTP or the DreamHost file manager).
 * Shell (SSH):  php admin/setup.php --username=todd [--password=...]   (asks for the password if you leave it out) */
declare(strict_types=1);
require dirname(__DIR__) . '/api/_lib.php';

$configFile = getenv('VILLAGE_CONFIG') ?: SITE_ROOT . '/config.php';
function valid_user(string $u): bool { return (bool)preg_match('/^[A-Za-z0-9._-]{3,64}$/', $u); }
function write_config(string $file, ?array $db): void {
    $sample = SITE_ROOT . '/config.sample.php';
    $base = is_file($sample) ? (require $sample) : [];
    $base['db'] = $db;
    $php = "<?php\n/* config.php — written by admin/setup.php on " . now_iso() . ". Blocked from the web by .htaccess. */\nreturn " . var_export($base, true) . ";\n";
    write_atomic($file, $php); @chmod($file, 0600);
}

// ---- command line --------------------------------------------------------------------------------------------------
if (PHP_SAPI === 'cli') {
    $o = getopt('', ['username:', 'password::']);
    $u = (string)($o['username'] ?? ''); if (!valid_user($u)) { fwrite(STDERR, "Usage: php admin/setup.php --username=NAME [--password=...]\n"); exit(1); }
    $p = (string)($o['password'] ?? '');
    if ($p === '') { fwrite(STDOUT, 'Password (10+ characters): '); $p = trim((string)fgets(STDIN)); }
    if (strlen($p) < 10) { fwrite(STDERR, "Password must be at least 10 characters.\n"); exit(1); }
    if (!is_file($configFile)) write_config($configFile, null);
    store()->putUser($u, password_hash($p, PASSWORD_DEFAULT));
    fwrite(STDOUT, "Admin user '$u' saved (" . store()->name() . " storage). Now delete admin/setup.php.\n");
    exit(0);
}

// ---- web ---------------------------------------------------------------------------------------------------------------
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store'); header('X-Frame-Options: DENY');
$c = cfg();
$codeFile = $c['storage_dir'] . '/setup-code.txt';
$msg = ''; $done = false; $err = '';
$already = $c['configured'] && store()->userCount() > 0;
if (!$already && !is_file($codeFile)) { ensure_dir($c['storage_dir']); file_put_contents($codeFile, strtoupper(substr(bin2hex(random_bytes(6)), 0, 10)) . "\n"); @chmod($codeFile, 0600); }

if (!$already && method() === 'POST') {
    if ($c['require_https'] && !is_https()) $err = 'Please open this page with https://.';
    elseif (!hash_equals(trim((string)@file_get_contents($codeFile)), strtoupper(trim((string)($_POST['code'] ?? ''))))) $err = 'That setup code does not match storage/setup-code.txt.';
    else {
        $u = trim((string)($_POST['username'] ?? '')); $p = (string)($_POST['password'] ?? ''); $p2 = (string)($_POST['password2'] ?? '');
        if (!valid_user($u)) $err = 'Username: 3–64 letters, numbers, dots, dashes or underscores.';
        elseif (strlen($p) < 10) $err = 'Password: at least 10 characters.';
        elseif ($p !== $p2) $err = 'The two passwords differ.';
        else {
            $db = null;
            if (!$c['configured'] && ($_POST['storage'] ?? 'files') === 'mysql') {
                $db = ['dsn' => 'mysql:host=' . trim((string)$_POST['db_host']) . ';dbname=' . trim((string)$_POST['db_name']) . ';charset=utf8mb4', 'user' => (string)$_POST['db_user'], 'pass' => (string)$_POST['db_pass']];
                try { new PDO($db['dsn'], $db['user'], $db['pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]); }
                catch (Throwable $e) { $err = 'Could not connect to MySQL with those details: ' . $e->getMessage(); }
            }
            if (!$err) {
                if (!$c['configured']) write_config($configFile, $db);
                $cc = $c; if (!$c['configured']) $cc['db'] = $db;
                $s = is_array($cc['db']) && !empty($cc['db']['dsn']) ? new PdoStore($cc) : new FileStore($cc);
                $s->putUser($u, password_hash($p, PASSWORD_DEFAULT));
                @unlink($codeFile); $done = true; $msg = "Admin user '$u' is ready (" . $s->name() . ' storage).';
            }
        }
    }
}
$h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Village admin · setup</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070709;color:#e9e9ee;font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;padding:24px}
.card{width:min(520px,100%);background:rgba(20,20,28,.92);border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:26px 24px;box-shadow:0 24px 70px rgba(0,0,0,.6),0 0 40px rgba(217,70,239,.14)}
h1{margin:0 0 4px;font-size:20px}p{color:#b9b9c2}label{display:block;margin:12px 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#9a9aa6}
input,select{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:#101018;color:#fff;font:inherit}
button{margin-top:18px;width:100%;min-height:44px;border-radius:10px;border:1px solid rgba(217,70,239,.55);background:rgba(217,70,239,.16);color:#fff;font-weight:700;box-shadow:0 0 18px rgba(217,70,239,.25);cursor:pointer}
.ok{color:#4ade80}.bad{color:#f87171}code{background:#101018;padding:2px 6px;border-radius:6px}.mysql{display:none}.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
a{color:#e879f9}
</style></head><body><div class="card">
<?php if ($already): ?>
  <h1>Already set up</h1><p>An admin user exists. For safety, <b>delete <code>admin/setup.php</code></b> from the server now.</p><p><a href="./">Open the admin</a></p>
<?php elseif ($done): ?>
  <h1 class="ok">All set</h1><p><?= $h($msg) ?></p><p><b>Now delete <code>admin/setup.php</code></b> from the server (SFTP or the DreamHost file manager).</p><p><a href="./">Open the admin and sign in</a></p>
<?php else: ?>
  <h1>Set up the Village admin</h1>
  <p>This creates your admin sign-in<?= $c['configured'] ? '' : ' and <code>config.php</code>' ?>. To prove it’s you, open <code>storage/setup-code.txt</code> on the server (SFTP or the DreamHost file manager) and paste the code below.</p>
  <?php if ($err): ?><p class="bad"><?= $h($err) ?></p><?php endif; ?>
  <?php if ($c['require_https'] && !is_https()): ?><p class="bad">You’re on http://. Switch to https:// first.</p><?php endif; ?>
  <form method="post" autocomplete="off">
    <label>Setup code</label><input name="code" required>
    <label>Admin username</label><input name="username" required minlength="3" maxlength="64" autocomplete="username">
    <div class="row"><div><label>Password</label><input type="password" name="password" required minlength="10" autocomplete="new-password"></div>
    <div><label>Again</label><input type="password" name="password2" required minlength="10" autocomplete="new-password"></div></div>
    <?php if (!$c['configured']): ?>
    <label>Where to keep the city data</label>
    <select name="storage" id="storage"><option value="files">Files on this server (simplest)</option><option value="mysql">MySQL database</option></select>
    <div class="mysql" id="mysql">
      <label>MySQL hostname</label><input name="db_host" placeholder="mysql.yourdomain.com">
      <div class="row"><div><label>Database</label><input name="db_name"></div><div><label>DB user</label><input name="db_user"></div></div>
      <label>DB password</label><input type="password" name="db_pass" autocomplete="off">
    </div>
    <?php else: ?><p>Storage: <b><?= $h(store()->name()) ?></b> (from config.php).</p><?php endif; ?>
    <button type="submit">Create admin</button>
  </form>
  <script>const s=document.getElementById('storage');if(s)s.onchange=()=>{document.getElementById('mysql').style.display=s.value==='mysql'?'block':'none'};</script>
<?php endif; ?>
</div></body></html>
