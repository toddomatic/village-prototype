// api-test.mjs — exercises the PHP admin API with PHP's built-in server (php -S): setup, sign-in + rate limiting, CSRF,
// saving the city, history + restore, model upload / validation / backup / delete. Runs once with flat files and once
// with PDO (SQLite stands in for MySQL: same code path apart from CREATE TABLE).
//   node tools/api-test.mjs        (needs php-cli with pdo_sqlite)
// verify.mjs imports startPhp() and runApiTests() from here.
import fs from 'fs'; import os from 'os'; import path from 'path'; import net from 'net'; import { spawn, execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
import { boxGlb } from './sample-glb.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Optional MySQL/MariaDB run: VILLAGE_TEST_MYSQL="mysql:host=127.0.0.1;port=3307;dbname=village;charset=utf8mb4|user|pass".
 *  Its village_* tables are dropped before each run, so point it at a throwaway database. */
export const MYSQL = process.env.VILLAGE_TEST_MYSQL ? (([dsn, user, pass]) => ({ dsn, user, pass }))(process.env.VILLAGE_TEST_MYSQL.split('|')) : null;
export function hasMysql() {
  if (!MYSQL) return false;
  try { execFileSync('php', ['-r', '$d=new PDO($argv[1],$argv[2],$argv[3]);$d->exec("DROP TABLE IF EXISTS village_revisions");$d->exec("DROP TABLE IF EXISTS village_users");', MYSQL.dsn, MYSQL.user, MYSQL.pass || '']); return true; } catch { return false; }
}
export function hasPhp() { try { execFileSync('php', ['-r', 'exit(extension_loaded("pdo_sqlite")?0:3);']); return true; } catch { return false; } }
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

/** Copy the site into a temp dir and serve it with php -S. backend: 'files' | 'sqlite' | 'mysql'. */
export async function startPhp(backend = 'files', { withUser = true } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'village-php-')), site = path.join(tmp, 'site');
  fs.cpSync(ROOT, site, { recursive: true, filter: (s) => !/\/(\.git|node_modules)(\/|$)/.test(s) && !s.endsWith('.glb') });
  for (const d of ['storage', 'models']) { fs.rmSync(path.join(site, d), { recursive: true, force: true }); fs.mkdirSync(path.join(site, d)); }
  const conf = path.join(tmp, 'config.php');
  fs.writeFileSync(conf, `<?php return ['require_https' => false, 'storage_dir' => ${JSON.stringify(path.join(site, 'storage'))}, 'max_model_mb' => 2, 'login_max_failures' => 4, ` +
    (backend === 'sqlite' ? `'db' => ['dsn' => 'sqlite:${path.join(tmp, 'village.sqlite')}'], `
      : backend === 'mysql' ? `'db' => ['dsn' => ${JSON.stringify(MYSQL.dsn)}, 'user' => ${JSON.stringify(MYSQL.user)}, 'pass' => ${JSON.stringify(MYSQL.pass || '')}], ` : `'db' => null, `) + `];\n`);
  if (backend === 'mysql' && !hasMysql()) throw new Error('MySQL test database not reachable');
  const env = Object.assign({}, process.env, { VILLAGE_CONFIG: conf });
  if (withUser) execFileSync('php', [path.join(site, 'admin/setup.php'), '--username=todd', '--password=correct-horse-9'], { env });
  const port = await freePort();
  const proc = spawn('php', ['-d', 'upload_max_filesize=8M', '-d', 'post_max_size=10M', '-S', '127.0.0.1:' + port, '-t', site], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  const base = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 50; i++) { try { await fetch(base + 'api/auth.php'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  return { base, site, tmp, env, stop: () => { proc.kill(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}

/** Tiny cookie-keeping client. */
function client(base) {
  let cookie = '', csrf = '';
  const req = async (p, { method = 'GET', json, form, headers = {} } = {}) => {
    const h = Object.assign({}, headers); if (cookie) h.Cookie = cookie; if (csrf && method !== 'GET' && !('X-CSRF-Token' in h)) h['X-CSRF-Token'] = csrf;
    let body; if (json) { body = JSON.stringify(json); h['Content-Type'] = 'application/json'; } if (form) body = form;
    const r = await fetch(base + p, { method, headers: h, body, redirect: 'manual' });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : []; for (const c of sc) { const kv = c.split(';')[0]; if (kv.startsWith('village_admin=')) cookie = kv; }
    const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { /* html */ }
    if (data && data.csrf) csrf = data.csrf;
    return { status: r.status, data, text, headers: r.headers };
  };
  return { req, setCsrf: (v) => { csrf = v; }, get csrf() { return csrf; }, get cookie() { return cookie; } };
}

export async function runApiTests(check, backend) {
  const tag = `api[${backend}]`;
  const srv = await startPhp(backend);
  try {
    const c = client(srv.base);
    let r = await c.req('api/auth.php');
    check(`${tag}: status reports the PHP backend`, r.status === 200 && r.data.api === 'village' && r.data.backend === backend && r.data.user === null && r.data.csrf === null && r.data.setupNeeded === false, r.data);
    r = await c.req('api/city.php');
    const city0 = r.data, rev0 = r.headers.get('x-village-rev');
    check(`${tag}: public GET city.php returns the city`, r.status === 200 && city0 && Object.keys(city0.buildings).length === 37 && !!rev0, { status: r.status, rev0 });
    r = await c.req('api/city.php', { method: 'POST', json: { city: city0, baseRev: rev0 } });
    check(`${tag}: saving without signing in is refused`, r.status === 401, r.status);
    // wrong passwords -> rate limited
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await c.req('api/auth.php', { method: 'POST', json: { action: 'login', username: 'mallory', password: 'nope' + i } })).status);
    check(`${tag}: login is rate limited after repeated failures`, codes.slice(0, 4).every((s) => s === 401) && codes[4] === 429, codes);
    fs.rmSync(path.join(srv.site, 'storage/ratelimit'), { recursive: true, force: true }); // (the test client shares one IP)
    r = await c.req('api/auth.php', { method: 'POST', json: { action: 'login', username: 'todd', password: 'wrong-password' } });
    check(`${tag}: wrong password is refused`, r.status === 401 && r.data.code === 'bad_login');
    r = await c.req('api/auth.php', { method: 'POST', json: { action: 'login', username: 'todd', password: 'correct-horse-9' } });
    check(`${tag}: correct password signs in, returns a CSRF token, HttpOnly SameSite=Strict cookie`, r.status === 200 && r.data.user === 'todd' && /^[a-f0-9]{64}$/.test(r.data.csrf || '') && !!c.cookie, r.data);
    const setCookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).join(';');
    check(`${tag}: session cookie flags`, /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), setCookie);
    // CSRF
    const good = c.csrf;
    r = await c.req('api/city.php', { method: 'POST', json: { city: city0, baseRev: rev0 }, headers: { 'X-CSRF-Token': 'forged' } });
    check(`${tag}: save with a bad CSRF token is refused`, r.status === 403 && r.data.code === 'csrf', r.status);
    r = await c.req('api/city.php', { method: 'POST', json: { city: city0, baseRev: rev0 }, headers: { Origin: 'https://evil.example' } });
    check(`${tag}: cross-site Origin is refused`, r.status === 403, r.status);
    // save
    const edited = JSON.parse(JSON.stringify(city0)); edited.buildings.pizza.name = 'Slice House Pizza & Pasta'; edited.town.name = 'Maplewood Test';
    r = await c.req('api/city.php', { method: 'POST', json: { city: edited, baseRev: rev0, message: 'Rename the pizza place' } });
    const rev1 = r.data && r.data.rev;
    check(`${tag}: signed-in save with CSRF works`, r.status === 200 && /^[a-f0-9]{16}$/.test(rev1 || ''), r.data);
    r = await c.req('api/city.php');
    check(`${tag}: GET returns the saved city`, r.data.buildings.pizza.name === 'Slice House Pizza & Pasta' && r.headers.get('x-village-rev') === rev1);
    check(`${tag}: empty objects stay objects ({} not [])`, !Array.isArray(r.data.buildings.clinic.stats) && !Array.isArray(r.data.buildings.clinic.scenario) && /"stats":\{\}/.test(fs.readFileSync(path.join(srv.site, 'js/city-default.js'), 'utf8')));
    const mirror = JSON.parse(fs.readFileSync(path.join(srv.site, 'data/city.json'), 'utf8'));
    const embedded = fs.readFileSync(path.join(srv.site, 'js/city-default.js'), 'utf8');
    check(`${tag}: data/city.json + js/city-default.js mirrored`, mirror.buildings.pizza.name === 'Slice House Pizza & Pasta' && embedded.includes('Slice House Pizza & Pasta'));
    r = await c.req('api/city.php', { method: 'POST', json: { city: edited, baseRev: rev0 } });
    check(`${tag}: stale baseRev gets a 409 conflict`, r.status === 409 && r.data.code === 'conflict', r.status);
    const bad = JSON.parse(JSON.stringify(edited)); bad.buildings['../etc'] = { name: 'x' };
    r = await c.req('api/city.php', { method: 'POST', json: { city: bad, baseRev: rev1 } });
    check(`${tag}: unsafe building ids are rejected`, r.status === 400, r.status);
    const js = JSON.parse(JSON.stringify(edited)); js.buildings.pizza.scenario = { url: 'javascript:alert(1)' };
    r = await c.req('api/city.php', { method: 'POST', json: { city: js, baseRev: rev1 } });
    check(`${tag}: javascript: scenario links are rejected`, r.status === 400, r.status);
    // models
    const fd = (id, buf, name = 'm.glb') => { const f = new FormData(); f.append('action', 'upload'); f.append('id', id); f.append('file', new Blob([buf]), name); return f; };
    r = await c.req('api/models.php', { method: 'POST', form: fd('pizza', Buffer.from('not a glb at all, honest')) });
    check(`${tag}: non-glb upload is rejected (magic header)`, r.status === 415 && r.data.code === 'bad_glb', r.data);
    const trunc = boxGlb(18, 6, 14).subarray(0, 300);
    r = await c.req('api/models.php', { method: 'POST', form: fd('pizza', trunc) });
    check(`${tag}: truncated glb is rejected (length header)`, r.status === 415, r.data);
    r = await c.req('api/models.php', { method: 'POST', form: fd('../../evil', boxGlb()) });
    check(`${tag}: unsafe model id is rejected`, r.status === 400, r.status);
    r = await c.req('api/models.php', { method: 'POST', form: fd('pizza', Buffer.concat([boxGlb(), Buffer.alloc(3 * 1048576)])) });
    check(`${tag}: oversize model is rejected`, r.status === 413 || r.status === 415, r.status);
    const glb = boxGlb(18, 6, 14);
    r = await c.req('api/models.php', { method: 'POST', form: fd('pizza', glb) });
    check(`${tag}: valid glb upload is stored at models/pizza.glb`, r.status === 200 && fs.readFileSync(path.join(srv.site, 'models/pizza.glb')).equals(glb), r.data);
    r = await c.req('api/models.php', { method: 'POST', form: fd('pizza', boxGlb(17, 6, 13)) });
    check(`${tag}: replacing a model keeps a backup`, r.status === 200 && !!r.data.backup && fs.existsSync(path.join(srv.site, 'storage/history/models/pizza', r.data.backup)));
    const backupName = r.data.backup;
    const withModel = JSON.parse(JSON.stringify(edited)); withModel.buildings.pizza.model = { url: 'models/pizza.glb', v: 'x1' };
    withModel.buildings.gas.model = { url: 'models/gas.glb' };
    r = await c.req('api/city.php', { method: 'POST', json: { city: withModel, baseRev: rev1 } });
    check(`${tag}: city may not point at a model that is not uploaded`, r.status === 400 && r.data.code === 'missing_model', r.data);
    delete withModel.buildings.gas.model;
    r = await c.req('api/city.php', { method: 'POST', json: { city: withModel, baseRev: rev1, message: 'Pizza model' } });
    const rev2 = r.data.rev;
    check(`${tag}: city with the uploaded model saves`, r.status === 200);
    r = await c.req('api/models.php?backups=pizza');
    check(`${tag}: model backups are listed`, r.status === 200 && r.data.backups.length === 1);
    r = await c.req('api/models.php', { method: 'POST', json: { action: 'restore', id: 'pizza', backup: backupName } });
    check(`${tag}: model backup restores`, r.status === 200 && fs.readFileSync(path.join(srv.site, 'models/pizza.glb')).equals(glb));
    // history + restore
    r = await c.req('api/history.php');
    const revs = (r.data && r.data.revisions) || [];
    check(`${tag}: history lists revisions with who and why`, r.status === 200 && revs.length >= 3 && revs[0].rev === rev2 && revs[0].user === 'todd' && revs.some((x) => x.message === 'Rename the pizza place'), revs.slice(0, 3));
    r = await c.req('api/history.php', { method: 'POST', json: { action: 'restore', rev: rev1 } });
    const rr = await c.req('api/city.php');
    check(`${tag}: restoring an older revision publishes it again`, r.status === 200 && !rr.data.buildings.pizza.model && rr.data.buildings.pizza.name === 'Slice House Pizza & Pasta');
    r = await c.req('api/models.php', { method: 'POST', json: { action: 'delete', id: 'pizza' } });
    check(`${tag}: deleting a model backs it up and removes it`, r.status === 200 && r.data.deleted && !fs.existsSync(path.join(srv.site, 'models/pizza.glb')));
    // logout
    r = await c.req('api/auth.php', { method: 'POST', json: { action: 'logout' } });
    const after = await c.req('api/history.php');
    check(`${tag}: sign-out ends the session`, r.status === 200 && after.status === 401);
    if (backend === 'files') {
      // web setup (one-time code from storage/setup-code.txt); users exist here, so it must refuse
      const s = await fetch(srv.base + 'admin/setup.php').then((x) => x.text());
      check(`${tag}: setup.php refuses once an admin exists`, /Already set up/.test(s));
    }
  } finally { srv.stop(); }
}

export async function runSetupTest(check) {
  const srv = await startPhp('files', { withUser: false });
  try {
    let page = await fetch(srv.base + 'admin/setup.php').then((x) => x.text());
    const codeFile = path.join(srv.site, 'storage/setup-code.txt');
    check('setup: asks for the one-time code and writes it to storage/', /Setup code/.test(page) && fs.existsSync(codeFile));
    const post = (o) => fetch(srv.base + 'admin/setup.php', { method: 'POST', body: new URLSearchParams(o) }).then((x) => x.text());
    page = await post({ code: 'WRONG', username: 'todd', password: 'correct-horse-9', password2: 'correct-horse-9' });
    check('setup: wrong code is refused', /does not match/.test(page));
    const code = fs.readFileSync(codeFile, 'utf8').trim();
    page = await post({ code, username: 'todd', password: 'correct-horse-9', password2: 'correct-horse-9' });
    check('setup: right code creates the admin and removes the code', /All set/.test(page) && !fs.existsSync(codeFile));
  } finally { srv.stop(); }
}

if (process.argv[1] && process.argv[1].endsWith('api-test.mjs')) {
  let fails = 0; const check = (n, ok, x) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : '  ' + JSON.stringify(x))); };
  if (!hasPhp()) { console.log('php-cli with pdo_sqlite not found; skipping'); process.exit(0); }
  await runSetupTest(check); await runApiTests(check, 'files'); await runApiTests(check, 'sqlite');
  if (hasMysql()) await runApiTests(check, 'mysql'); else console.log('(MySQL run skipped: set VILLAGE_TEST_MYSQL to include it)');
  console.log(fails ? `${fails} FAILED` : 'all api checks passed'); process.exit(fails ? 1 : 0);
}
