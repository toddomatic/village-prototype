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
  try { execFileSync('php', ['-r', '$d=new PDO($argv[1],$argv[2],$argv[3]);$d->exec("DROP TABLE IF EXISTS village_revisions");$d->exec("DROP TABLE IF EXISTS village_users");$d->exec("DROP TABLE IF EXISTS village_events");$d->exec("DROP TABLE IF EXISTS village_presets");', MYSQL.dsn, MYSQL.user, MYSQL.pass || '']); return true; } catch { return false; }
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
  let log = ''; proc.stderr.on('data', (d) => { log = (log + d).slice(-20000); }); // keep draining: php -S logs every request, and a full pipe would freeze it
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
    await v7Api(check, tag, c, srv);
    await v8Api(check, tag, c, srv);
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

/** v7: status migration, course validation, usage events, presets, the server-built SCORM zip. Signed in on entry. */
async function v7Api(check, tag, c, srv) {
  let r = await c.req('api/auth.php');
  check(`${tag}: v7 status lists the new features`, r.data && r.data.features && r.data.features.presets && r.data.features.usage && r.data.features.scormZip === true, r.data && r.data.features);
  let cur = await c.req('api/city.php'); let rev = cur.headers.get('x-village-rev');
  const city = JSON.parse(JSON.stringify(cur.data));
  // legacy hidden:true becomes an empty lot; status values are checked
  const legacy = JSON.parse(JSON.stringify(city)); legacy.buildings.dental.hidden = true; delete legacy.buildings.dental.status; legacy.buildings.hospital.status = 'soon';
  r = await c.req('api/city.php', { method: 'POST', json: { city: legacy, baseRev: rev, message: 'Statuses' } }); rev = r.data && r.data.rev;
  cur = await c.req('api/city.php');
  check(`${tag}: v7 hidden:true is saved as status "empty"; "soon" is kept`, r.status === 200 && cur.data.buildings.dental.status === 'empty' && !('hidden' in cur.data.buildings.dental) && cur.data.buildings.hospital.status === 'soon' && cur.data.schema === 3, { st: r.status, d: cur.data.buildings.dental.status });
  const badStatus = JSON.parse(JSON.stringify(cur.data)); badStatus.buildings.pizza.status = 'demolished';
  r = await c.req('api/city.php', { method: 'POST', json: { city: badStatus, baseRev: rev } });
  check(`${tag}: v7 unknown building status is rejected`, r.status === 400, r.status);
  for (const [why, mut] of [['bad SCORM version', (k) => { k.course.scormVersion = '1.3'; }], ['unknown required module', (k) => { k.course.required = ['pizza', 'nope']; }], ['mastery out of range', (k) => { k.course.masteryScore = 140; }], ['prereq on an unknown building', (k) => { k.course.prereqs = { pizza: ['ghost'] }; }], ['analytics endpoint on http://', (k) => { k.analytics = { enabled: true, endpoint: 'http://evil.example/collect' }; }]]) {
    const k = JSON.parse(JSON.stringify(cur.data)); k.course = Object.assign({}, k.course); mut(k);
    r = await c.req('api/city.php', { method: 'POST', json: { city: k, baseRev: rev } });
    check(`${tag}: v7 course/analytics validation: ${why} -> 400`, r.status === 400, r.status);
  }
  const good = JSON.parse(JSON.stringify(cur.data));
  good.course = Object.assign({}, good.course, { title: 'Main Street onboarding', scormVersion: '2004', required: ['cityhall', 'pizza', 'clinic'], rule: 'count', count: 2, masteryScore: 80, freeRoam: false, order: ['cityhall', 'pizza', 'clinic'], prereqs: { clinic: [] } });
  good.buildings.pizza.signMatchesName = false; good.buildings.pizza.sign = 'SLICE!';
  r = await c.req('api/city.php', { method: 'POST', json: { city: good, baseRev: rev, message: 'Course' } }); rev = r.data && r.data.rev;
  cur = await c.req('api/city.php');
  const co = cur.data.course || {};
  check(`${tag}: v7 a valid course saves as sent (rule, count, mastery, path; empty prereq lists kept)`, r.status === 200 && co.scormVersion === '2004' && co.rule === 'count' && co.count === 2 && co.masteryScore === 80 && co.freeRoam === false && co.order.join() === 'cityhall,pizza,clinic' && Array.isArray(co.prereqs.clinic) && cur.data.buildings.pizza.signMatchesName === false && cur.data.buildings.pizza.sign === 'SLICE!', co);
  // ---- usage events
  const anon = client(srv.base);
  r = await anon.req('api/events.php?ping=1');
  check(`${tag}: v7 events ping is public, CORS-open and says "not collecting" until the admin opts in`, r.status === 200 && r.data.api === 'village-events' && r.data.collecting === false && r.headers.get('access-control-allow-origin') === '*', r.data);
  const sid = 'a1b2c3d4e5f60718';
  const post = (body) => anon.req('api/events.php', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, form: JSON.stringify(body) });
  r = await post({ v: 1, sid, events: [{ k: 'visit', b: 'pizza' }] });
  check(`${tag}: v7 events are dropped quietly (204) while switched off`, r.status === 204, r.status);
  const on = JSON.parse(JSON.stringify(cur.data)); on.analytics = { enabled: true, includeLearnerId: false };
  r = await c.req('api/city.php', { method: 'POST', json: { city: on, baseRev: rev, message: 'Usage on' } }); rev = r.data && r.data.rev;
  r = await anon.req('api/events.php?ping=1');
  check(`${tag}: v7 ping says "collecting" once opted in`, r.data && r.data.collecting === true, r.data);
  const now = Math.floor(Date.now() / 1000);
  r = await post({ v: 1, sid, learner: 'student-42', events: [{ k: 'visit', b: 'pizza', t: now }, { k: 'visit', b: 'clinic', t: now }, { k: 'scenario_start', b: 'pizza', t: now }, { k: 'module_complete', b: 'pizza', s: 80, t: now }, { k: 'bogus', b: 'pizza' }, { k: 'visit', b: 'not-a-building' }, { k: 'visit', b: '../x' }] });
  check(`${tag}: v7 events: good ones stored, unknown kinds and buildings dropped`, r.status === 200 && r.data.stored === 4, r.data);
  r = await post({ v: 1, sid: 'b1b2c3d4e5f60718', events: [{ k: 'visit', b: 'pizza', t: now }, { k: 'module_complete', b: 'clinic', s: 60, t: now }, { k: 'course_complete', b: 'whatever', t: now }] });
  r = await post({ v: 1, sid: 'NOT-HEX', events: [{ k: 'visit', b: 'pizza' }] });
  check(`${tag}: v7 events: a malformed visit id is refused`, r.status === 400, r.status);
  const raw = srv_dump(srv, tag);
  check(`${tag}: v7 events keep no IP, user agent or learner id (learner off)`, !/127\.0\.0\.1|student-42|Mozilla|node/.test(raw), raw.slice(0, 200));
  r = await anon.req('api/events.php');
  check(`${tag}: v7 the usage summary needs a sign-in`, r.status === 401, r.status);
  const day = new Date().toISOString().slice(0, 10);
  r = await c.req(`api/events.php?from=${day}&to=${day}`);
  const sm = r.data || {};
  check(`${tag}: v7 usage summary: sessions, funnel and per-building counts`, r.status === 200 && sm.sessions === 2 && sm.totals.visit === 3 && sm.buildings.pizza.visit === 2 && sm.buildings.pizza.scenario_start === 1 && sm.buildings.pizza.module_complete === 1 && sm.buildings.pizza.avgScore === 80 && sm.funnel && sm.funnel.length >= 3 && sm.totals.course_complete === 1 && sm.masterSwitch === true, sm);
  r = await c.req('api/events.php?from=2001-01-01&to=2001-01-31');
  check(`${tag}: v7 usage summary honours the date range`, r.status === 200 && (r.data.totals.visit || 0) === 0, r.data && r.data.totals);
  // learner id only as a hash, and only when configured
  const on2 = JSON.parse(JSON.stringify(on)); on2.analytics.includeLearnerId = true;
  r = await c.req('api/city.php', { method: 'POST', json: { city: on2, baseRev: rev, message: 'Learner on' } }); rev = r.data && r.data.rev;
  r = await post({ v: 1, sid: 'c1b2c3d4e5f60718', learner: 'student-42', events: [{ k: 'visit', b: 'pizza', t: now }] });
  const raw2 = srv_dump(srv, tag);
  check(`${tag}: v7 with "include learner id" on, only a salted hash is kept`, r.status === 200 && !/student-42/.test(raw2) && /"learner":"[a-f0-9]{16}"/.test(raw2), r.status);
  r = await c.req('api/events.php?admin=clear', { method: 'POST', json: {} });
  const after = await c.req(`api/events.php?from=${day}&to=${day}`);
  check(`${tag}: v7 "Clear usage" empties it (signed in + CSRF)`, r.status === 200 && (after.data.totals.visit || 0) === 0, after.data && after.data.totals);
  r = await anon.req('api/events.php?admin=clear', { method: 'POST', json: {} });
  check(`${tag}: v7 clearing usage needs a sign-in`, r.status === 401 || r.status === 403, r.status);
  // ---- presets
  r = await anon.req('api/presets.php');
  check(`${tag}: v7 presets need a sign-in`, r.status === 401, r.status);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'save', name: 'Spring onboarding', city: good } });
  const slug = r.data && r.data.slug;
  check(`${tag}: v7 save a preset`, r.status === 200 && slug === 'spring-onboarding' && r.data.presets.length === 1, r.data);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'duplicate', slug, name: 'Branch training' } });
  check(`${tag}: v7 duplicate a preset`, r.status === 200 && r.data.slug === 'branch-training' && r.data.presets.length === 2, r.data);
  r = await c.req('api/presets.php?slug=' + slug);
  check(`${tag}: v7 load a preset (whole city comes back)`, r.status === 200 && r.data.name === 'Spring onboarding' && r.data.city.course.rule === 'count' && r.data.city.buildings.pizza.sign === 'SLICE!', r.status);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'save', name: 'Spring onboarding v2', city: good, slug } });
  const list = await c.req('api/presets.php');
  check(`${tag}: v7 overwrite a preset in place; list shows name, who and when`, r.status === 200 && list.data.presets.length === 2 && list.data.presets.some((p) => p.slug === slug && p.name === 'Spring onboarding v2' && p.user === 'todd' && !!p.saved_at), list.data);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'save', name: 'x', city: { buildings: { '../x': {} } } } });
  check(`${tag}: v7 a preset with a bad city is refused`, r.status === 400, r.status);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'delete', slug: 'branch-training' } });
  check(`${tag}: v7 delete a preset`, r.status === 200 && r.data.presets.length === 1, r.data);
  r = await c.req('api/presets.php?slug=..%2F..%2Fconfig');
  check(`${tag}: v7 preset slugs cannot escape`, r.status === 404 || r.status === 400, r.status);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'delete', slug }, headers: { 'X-CSRF-Token': 'forged' } });
  check(`${tag}: v7 preset changes need CSRF`, r.status === 403, r.status);
  // ---- server-built SCORM zip
  const fz = await fetch(srv.base + 'api/scorm.php', { method: 'POST', headers: { Cookie: c.cookie, 'X-CSRF-Token': c.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ version: '2004', city: good, vendor: false }) });
  const zbuf = new Uint8Array(await fz.arrayBuffer());
  let names = [], man = '', pcity = null;
  try { const { unzipSync, strFromU8 } = await import(FFLATE); const z = unzipSync(zbuf); names = Object.keys(z); man = strFromU8(z['imsmanifest.xml']); pcity = JSON.parse(strFromU8(z['data/city.json'])); } catch (e) { names = ['unzip failed: ' + e.message]; }
  check(`${tag}: v7 scorm.php returns a zip with imsmanifest.xml (2004 4th Edition, one SCO)`, fz.status === 200 && /zip/.test(fz.headers.get('content-type') || '') && /2004 4th Edition/.test(man) && (man.match(/adlcp:scormType="sco"/g) || []).length === 1, { st: fz.status, names: names.slice(0, 5) });
  check(`${tag}: v7 scorm.php zip has the public files only`, names.includes('index.html') && names.includes('js/main.js') && names.includes('data/city.json') && !names.some((n) => /^(admin|api|storage|tools|reference)\/|config(\.sample)?\.php$|\.md$|\.mjs$/.test(n)), names.filter((n) => /^(admin|api|storage)\//.test(n)));
  check(`${tag}: v7 scorm.php zip pins the course version and lists every file`, pcity && pcity.course.scormVersion === '2004' && names.filter((n) => n !== 'imsmanifest.xml').every((n) => man.includes(`href="${n}"`)), pcity && pcity.course);
  r = await anon.req('api/scorm.php', { method: 'POST', json: { version: '1.2', city: good } });
  check(`${tag}: v7 scorm.php needs a sign-in`, r.status === 401 || r.status === 403, r.status);
}
const FFLATE = ['/tmp/v7deps/node_modules/fflate/esm/index.mjs', path.join(ROOT, 'node_modules/fflate/esm/index.mjs')].find((p) => fs.existsSync(p)) || 'fflate';
/** Everything the backend stored about events (files, or the DB rows), as one string for privacy checks. */
function srv_dump(srv) {
  const dir = path.join(srv.site, 'storage/events');
  if (fs.existsSync(dir)) return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  try { return execFileSync('php', ['-r', '$c=require getenv("VILLAGE_CONFIG");$d=new PDO($c["db"]["dsn"],$c["db"]["user"]??null,$c["db"]["pass"]??null);echo json_encode($d->query("SELECT * FROM village_events")->fetchAll(PDO::FETCH_ASSOC));'], { env: srv.env }).toString(); } catch (e) { return 'dump failed ' + e.message; }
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

/** v8: theme wording (schema 3), labels.modules, economy.monthlyGoal, wording inside presets. Signed in on entry. */
async function v8Api(check, tag, c, srv) {
  let cur = await c.req('api/city.php'); let rev = cur.headers.get('x-village-rev'), r;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const bads = [
    ['unknown wording preset', (k) => { k.theme = { preset: 'nope' }; }],
    ['overlay name over 32 characters', (k) => { k.theme = { preset: 'classic', layers: { traffic: { label: 'x'.repeat(33) } } }; }],
    ['theme given as a list', (k) => { k.theme = ['a']; }],
    ['unsafe overlay id', (k) => { k.theme = { preset: 'classic', layers: { 'bad id!': { label: 'x' } } }; }],
    ['hidden must be true or false', (k) => { k.theme = { preset: 'classic', layers: { tickets: { hidden: 'yes' } } }; }],
    ['stat tip for a stat that does not exist', (k) => { k.theme = { preset: 'classic', stats: { nope: { tip: 'x' } } }; }],
    ['course counter label over 24 characters', (k) => { k.labels = { modules: 'y'.repeat(25) }; }],
    ['unknown stat label key', (k) => { k.labels = { sneaky: 'x' }; }],
    ['negative sales goal', (k) => { k.economy = Object.assign({}, k.economy, { monthlyGoal: -5 }); }],
  ];
  for (const [why, mut] of bads) {
    const k = clone(cur.data); mut(k);
    r = await c.req('api/city.php', { method: 'POST', json: { city: k, baseRev: rev } });
    check(`${tag}: v8 theme validation: ${why} -> 400`, r.status === 400, r.status);
  }
  const good = clone(cur.data);
  good.theme = { preset: 'sales-support', layers: { traffic: { label: 'Late orders', low: 'Smooth', high: 'Backed up', unit: '% late' }, tickets: { hidden: true }, power: { items: ['Backhaul', 'Local', 'Hub'] } }, groups: { sales: 'Revenue & care' }, fields: { tickets: 'Open cases' }, stats: { budget: { tip: 'Sales against the goal' } } };
  good.labels = Object.assign({}, good.labels, { population: 'Accounts', modules: 'Lessons' }); good.economy = Object.assign({}, good.economy, { monthlyGoal: 650000 });
  r = await c.req('api/city.php', { method: 'POST', json: { city: good, baseRev: rev, message: 'Wording' } }); rev = r.data && r.data.rev;
  cur = await c.req('api/city.php'); const t = cur.data.theme || {};
  check(`${tag}: v8 a themed city saves as schema 3 and comes back as sent (overlay names, legend ends, hidden, groups, building labels, tips)`, r.status === 200 && cur.data.schema === 3 && t.preset === 'sales-support' && t.layers.traffic.label === 'Late orders' && t.layers.traffic.high === 'Backed up' && t.layers.tickets.hidden === true && t.layers.power.items.join() === 'Backhaul,Local,Hub' && t.groups.sales === 'Revenue & care' && t.fields.tickets === 'Open cases' && t.stats.budget.tip === 'Sales against the goal', cur.data.theme);
  check(`${tag}: v8 stat labels (incl. the course counter) and the monthly sales goal are kept`, cur.data.labels.population === 'Accounts' && cur.data.labels.modules === 'Lessons' && cur.data.economy.monthlyGoal === 650000, { l: cur.data.labels, e: cur.data.economy });
  const empt = clone(cur.data); empt.theme = { preset: 'classic', layers: {}, groups: {}, fields: {}, names: {}, zones: {} }; empt.labels = {};
  r = await c.req('api/city.php', { method: 'POST', json: { city: empt, baseRev: rev, message: 'Classic' } }); rev = r.data && r.data.rev;
  cur = await c.req('api/city.php');
  check(`${tag}: v8 empty wording parts stay objects, not lists (the file round-trips with the browser)`, r.status === 200 && cur.data.theme.preset === 'classic' && !Array.isArray(cur.data.theme.layers) && !Array.isArray(cur.data.theme.groups) && !Array.isArray(cur.data.labels), cur.data.theme);
  r = await c.req('api/presets.php', { method: 'POST', json: { action: 'save', name: 'Wording test', city: good } });
  const slug = r.data && r.data.slug; const pg = slug ? await c.req('api/presets.php?slug=' + slug) : { data: {} };
  check(`${tag}: v8 a preset carries its wording (theme, labels, sales goal)`, r.status === 200 && pg.data.city && pg.data.city.theme.layers.traffic.label === 'Late orders' && pg.data.city.economy.monthlyGoal === 650000 && pg.data.city.schema === 3, pg.data);
  if (slug) await c.req('api/presets.php', { method: 'POST', json: { action: 'delete', slug } });
}
