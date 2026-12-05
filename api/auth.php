<?php
/* auth.php — sign-in for the admin.
 *   GET                      -> status: backend, signed-in user, CSRF token (only when signed in), setup state
 *   POST {action:'login', username, password}
 *   POST {action:'logout'}                       (CSRF)
 *   POST {action:'password', current, next}      (CSRF) change your password */
declare(strict_types=1);
require __DIR__ . '/_lib.php';

$c = cfg();
if (method() === 'GET') {
    $u = current_user();
    send_json(['ok' => true, 'api' => 'village', 'version' => VILLAGE_API_VERSION, 'backend' => store()->name(),
        'https' => is_https(), 'httpsRequired' => (bool)$c['require_https'], 'configured' => $c['configured'],
        'setupNeeded' => store()->userCount() === 0, 'user' => $u, 'csrf' => $u ? csrf_token() : null,
        'limits' => ['maxModelMb' => $c['max_model_mb'], 'maxCityKb' => $c['max_city_kb']],
        'features' => ['presets' => true, 'usage' => !empty($c['analytics']), 'scormZip' => class_exists('ZipArchive')]]);
}
if (method() !== 'POST') fail('Method not allowed.', 405);
$in = body_json(8192);
$action = (string)($in['action'] ?? '');

if ($action === 'login') {
    require_https(); same_origin();
    $user = trim((string)($in['username'] ?? '')); $pass = (string)($in['password'] ?? '');
    $ipKey = 'ip:' . client_ip(); $userKey = 'user:' . strtolower($user);
    $wait = max(rl_blocked($ipKey, (int)$c['login_max_failures']), rl_blocked($userKey, (int)$c['login_max_failures'] * 3));
    if ($wait > 0) { header('Retry-After: ' . $wait); fail('Too many tries. Please wait ' . (int)ceil($wait / 60) . ' min and try again.', 429, ['retryAfter' => $wait]); }
    $rec = $user !== '' ? store()->findUser($user) : null;
    $ok = $rec && password_verify($pass, $rec['hash']);
    if (!$ok) {
        if (!$rec) password_verify($pass, '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG'); // keep timing similar
        rl_hit($ipKey); rl_hit($userKey); usleep(300000);
        fail('That username and password did not match.', 401, ['code' => 'bad_login']);
    }
    rl_clear($ipKey); rl_clear($userKey);
    if (password_needs_rehash($rec['hash'], PASSWORD_DEFAULT)) store()->putUser($rec['username'], password_hash($pass, PASSWORD_DEFAULT));
    start_session(); session_regenerate_id(true);
    $_SESSION = ['user' => $rec['username'], 'seen' => time()];
    send_json(['ok' => true, 'user' => $rec['username'], 'csrf' => csrf_token()]);
}
if ($action === 'logout') {
    require_writer();
    $_SESSION = []; session_regenerate_id(true); session_destroy();
    send_json(['ok' => true]);
}
if ($action === 'password') {
    $u = require_writer();
    $rec = store()->findUser($u);
    if (!$rec || !password_verify((string)($in['current'] ?? ''), $rec['hash'])) fail('Your current password did not match.', 400);
    $next = (string)($in['next'] ?? '');
    if (strlen($next) < 10) fail('Please use at least 10 characters.');
    store()->putUser($rec['username'], password_hash($next, PASSWORD_DEFAULT));
    session_regenerate_id(true);
    send_json(['ok' => true, 'csrf' => csrf_token()]);
}
fail('Unknown action.');
