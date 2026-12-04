// admin-test.mjs — browser tests for the admin dashboard (admin/):
//   1. PHP backend under php -S: read-only until sign-in, sign-in, instant + rebuilt preview edits, click-to-select,
//      undo, fit check (good / centimetre / floating sample .glb), model preview, blockout download, publish to the
//      server, history restore, export/import, and the public page reading api/city.php with the uploaded model.
//   2. GitHub adapter with no PHP (static server) and a mocked api.github.com: token steps, bad / read-only / good
//      tokens, publish = one Git Data API commit (models + city.json + city-default.js), deploy watch → "Live ✓", sign-out.
// verify.mjs calls runAdminTests(); standalone: node tools/admin-test.mjs
import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import { createRequire } from 'module'; import { fileURLToPath } from 'url';
import { startPhp, hasPhp } from './api-test.mjs';
import { boxGlb } from './sample-glb.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'village-admin-'));
const glbFile = (name, ...a) => { const f = path.join(TMP, name); fs.writeFileSync(f, boxGlb(...a)); return f; };
const rebuilt = async (p, n0) => { await p.waitForFunction((n0) => VillageAdmin.S.preview.n > n0 && VillageAdmin.S.preview.ready, n0, { timeout: 120000 }); };
const nNow = (p) => p.evaluate(() => VillageAdmin.S.preview.n);
const ready = (p) => p.waitForFunction(() => window.VillageAdmin && VillageAdmin.S.preview.ready, null, { timeout: 120000 });
const previewFrame = (p) => p.frames().find((f) => /embed=admin/.test(f.url()));
const fitList = (p) => p.evaluate(() => [...document.querySelectorAll('#fit-list li')].map((l) => ({ state: l.className, title: l.querySelector('b').textContent })));

async function phpAdmin(check, browser) {
  const srv = await startPhp('files');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); const errs = [];
  p.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) errs.push(m.text()); }); p.on('pageerror', (e) => errs.push(e.message));
  try {
    await p.goto(srv.base + 'admin/?b=pizza'); await ready(p);
    const st = await p.evaluate(() => ({ chip: document.getElementById('backend-chip').textContent, who: document.getElementById('who').textContent, ro: !document.getElementById('readonly').hidden, dis: document.getElementById('ed-name').disabled, sel: VillageAdmin.S.selected }));
    check('admin[php]: loads with the server backend, read-only until sign-in', /Server · files/.test(st.chip) && st.ro && st.dis && st.sel === 'pizza', st);
    await p.click('#btn-signin'); await p.fill('#login-user', 'todd'); await p.fill('#login-pass', 'wrong-password'); await p.click('#login-go');
    await p.waitForSelector('#signin .err-text:not([hidden])'); check('admin[php]: wrong password shows an error', await p.evaluate(() => VillageAdmin.S.user === null));
    await p.fill('#login-pass', 'correct-horse-9'); await p.click('#login-go');
    await p.waitForFunction(() => VillageAdmin.S.user === 'todd'); await ready(p);
    check('admin[php]: sign-in unlocks editing', await p.evaluate(() => !document.getElementById('ed-name').disabled && document.getElementById('readonly').hidden));

    // instant name patch (no preview reload)
    const loads0 = await p.evaluate(() => VillageAdmin.S.preview.n);
    await p.fill('#ed-name', 'Slice House Pizza & Pasta'); await p.waitForTimeout(400);
    let fr = previewFrame(p);
    check('admin[php]: name edit shows in the preview instantly', (await fr.evaluate(() => VillageApp.recs.pizza.name)) === 'Slice House Pizza & Pasta' && (await p.evaluate(() => VillageAdmin.S.preview.n)) === loads0);
    check('admin[php]: list + dirty count update', await p.evaluate(() => /Slice House Pizza & Pasta/.test(document.getElementById('blist').textContent) && /1/.test(document.getElementById('dirty').textContent)));
    await p.fill('#ed-desc', 'Wood-fired since 1998.'); await p.waitForTimeout(300);
    check('admin[php]: description shows on the preview info card', await fr.evaluate(() => { VillageApp.select('pizza'); const d = document.getElementById('info-desc'); return !d.hidden && /Wood-fired/.test(d.textContent); }));

    // click-to-select in the 3D preview
    await fr.evaluate(() => { VillageApp.select(null); VillageApp.hud.closeAll && VillageApp.hud.closeAll(); VillageApp.rig.home(true); }); await p.waitForTimeout(2500); // back to the overview, let the camera settle
    const box = await (await p.$('#preview')).boundingBox();
    const target = await fr.evaluate(() => { for (const id of Object.keys(VillageApp.recs).filter((k) => k !== 'pizza')) { const s = VillageApp.screenPos(id); if (s[0] > 40 && s[1] > 80 && s[0] < innerWidth - 40 && s[1] < innerHeight - 80 && VillageApp.pick(s[0], s[1]) === id) return { id, s }; } return { miss: Object.keys(VillageApp.recs).length, url: location.href, sample: Object.keys(VillageApp.recs).slice(0, 4).map((id) => [id, VillageApp.screenPos(id).map(Math.round), VillageApp.pick(...VillageApp.screenPos(id))]) }; });
    if (target && target.id) { await p.mouse.click(box.x + target.s[0], box.y + target.s[1]); await p.waitForTimeout(700); }
    check('admin[php]: clicking a building in the preview selects it in the editor', !!(target && target.id) && await p.evaluate((id) => VillageAdmin.S.selected === id && document.querySelector('#tab-building h2').textContent === VillageAdmin.S.draft.buildings[id].name, target.id), { target, sel: await p.evaluate(() => VillageAdmin.S.selected) });

    // structural edit → rebuilt preview, then undo
    await p.click('.bitem[data-id="dental"]'); let n0 = await nNow(p); await p.uncheck('#ed-visible'); await rebuilt(p, n0);
    fr = previewFrame(p);
    check('admin[php]: hiding a building rebuilds the preview without it', await fr.evaluate(() => !VillageApp.recs.dental && !!VillageApp.recs.pizza));
    check('admin[php]: preview keeps the edited name across a rebuild', (await fr.evaluate(() => VillageApp.recs.pizza.name)) === 'Slice House Pizza & Pasta');
    n0 = await nNow(p); await p.click('#btn-undo'); await rebuilt(p, n0);
    check('admin[php]: Undo brings the building back', await p.evaluate(() => !VillageAdmin.S.draft.buildings.dental.hidden && document.getElementById('ed-visible').checked) && await previewFrame(p).evaluate(() => !!VillageApp.recs.dental));

    // fit check
    await p.click('.bitem[data-id="pizza"]'); await p.click('[data-tab="models"]');
    await p.setInputFiles('#up-file', glbFile('cm.glb', 1600, 700, 1200)); await p.waitForSelector('#fit-list');
    let fl = await fitList(p); check('admin[php]: fit check flags a centimetre-scale model', fl.some((c) => c.state === 'fail' && /Scale/.test(c.title)), fl);
    await p.setInputFiles('#up-file', glbFile('float.glb', 16, 7, 12, 2)); await p.waitForTimeout(300);
    fl = await fitList(p); check('admin[php]: fit check flags a floating base', fl.some((c) => c.state === 'fail' && /Floats/.test(c.title)), fl);
    await p.setInputFiles('#up-file', glbFile('wide.glb', 40, 7, 12)); await p.waitForTimeout(300);
    fl = await fitList(p); check('admin[php]: fit check flags a model bigger than the lot', fl.some((c) => c.state === 'fail' && /Bigger/.test(c.title)), fl);
    await p.setInputFiles('#up-file', glbFile('good.glb', 16, 7, 12)); await p.waitForTimeout(300);
    fl = await fitList(p); check('admin[php]: a well-made model passes every fit check', fl.length >= 6 && fl.every((c) => c.state !== 'fail'), fl);
    await p.waitForFunction(() => VillageAdmin.S.preview.ready && VillageAdmin.S.preview.models.pizza && VillageAdmin.S.preview.models.pizza.state === 'ready', null, { timeout: 90000 });
    const perf = await previewFrame(p).evaluate(() => { VillageApp.render(); VillageApp.render(); VillageApp.render(); const x = VillageApp.perf(); return { drawCalls: x.drawCalls, triangles: x.triangles }; }); // steady-state frame (the first frame also draws the shadow map)
    check('admin[php]: uploaded model shows in place in the preview', await previewFrame(p).evaluate(() => VillageApp.models().pizza.state === 'ready'));
    check('admin[php]: preview with a model stays inside the budget (<=200 draws, <=120k tris)', perf && perf.drawCalls <= 200 && perf.triangles <= 120000, perf);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#dl-blockout')]);
    const blk = fs.readFileSync(await dl.path());
    check('admin[php]: blockout .glb downloads (valid glTF binary)', blk.subarray(0, 4).toString() === 'glTF' && blk.length > 500 && /pizza-blockout\.glb/.test(dl.suggestedFilename()), { bytes: blk.length, name: dl.suggestedFilename() });

    // town + quests
    await p.click('[data-tab="town"]'); await p.fill('#town-name', 'Maple Hollow'); await p.dispatchEvent('#town-name', 'change');
    await p.click('[data-tab="quests"]'); const q0 = await p.evaluate(() => VillageAdmin.S.draft.quests.length); await p.click('#q-add');
    check('admin[php]: town name + quest edits land in the draft', await p.evaluate((q0) => VillageAdmin.S.draft.town.name === 'Maple Hollow' && VillageAdmin.S.draft.quests.length === q0 + 1, q0));
    await p.click('#btn-undo'); await p.waitForTimeout(200);

    // publish
    await p.click('[data-tab="publish"]');
    const diff = await p.evaluate(() => document.getElementById('diff').innerText);
    check('admin[php]: publish shows a readable diff', /Renamed Slice House Pizza → Slice House Pizza & Pasta/.test(diff) && /new model/.test(diff) && /Town name: Maplewood → Maple Hollow/.test(diff), diff);
    await p.fill('#pub-msg', 'Pizza place: new name + model'); await p.click('#pub-go');
    await p.waitForSelector('#pub-status.ok', { timeout: 30000 });
    const saved = JSON.parse(fs.readFileSync(path.join(srv.site, 'data/city.json'), 'utf8'));
    check('admin[php]: publish writes city.json + models/pizza.glb on the server', saved.buildings.pizza.name === 'Slice House Pizza & Pasta' && saved.buildings.pizza.model && fs.existsSync(path.join(srv.site, 'models/pizza.glb')) && saved.town.name === 'Maple Hollow');
    check('admin[php]: nothing left to publish afterwards', await p.evaluate(() => /Nothing to publish/.test(document.getElementById('diff').textContent)));
    await p.waitForSelector('#hist li');
    const hist = await p.evaluate(() => [...document.querySelectorAll('#hist li')].map((l) => l.textContent));
    check('admin[php]: history lists the publish with the note and user', hist.length >= 2 && /Pizza place: new name \+ model/.test(hist[0]) && /todd/.test(hist[0]), hist);

    // public page
    const pub = await ctx.newPage(); await pub.goto(srv.base);
    await pub.waitForFunction(() => window.VillageApp && VillageApp.frames() > 0, null, { timeout: 90000 }); await pub.evaluate(() => VillageApp.modelsReady);
    const ps = await pub.evaluate(() => ({ src: VillageApp.citySource, name: VillageApp.recs.pizza.name, m: VillageApp.models().pizza && VillageApp.models().pizza.state, exp: !!document.getElementById('btn-export'), town: Village.townConfig.data.town.name, perf: (VillageApp.render(), VillageApp.render(), VillageApp.render(), VillageApp.perf()) })); // steady state (shadow-map refresh frames excluded)
    check('admin[php]: public site reads api/city.php and shows the published model', ps.src === 'api' && ps.name === 'Slice House Pizza & Pasta' && ps.m === 'ready' && ps.town === 'Maple Hollow' && !ps.exp, ps);
    check('admin[php]: public site with a model stays inside the budget', ps.perf.drawCalls <= 200 && ps.perf.triangles <= 120000, { draws: ps.perf.drawCalls, tris: ps.perf.triangles });
    await pub.close();

    // export / import / history restore
    const [ex] = await Promise.all([p.waitForEvent('download'), p.click('#exp-json')]);
    const exported = JSON.parse(fs.readFileSync(await ex.path(), 'utf8'));
    check('admin[php]: Export city.json downloads the draft', exported.buildings.pizza.name === 'Slice House Pizza & Pasta');
    exported.buildings.clinic.name = 'Imported Clinic'; const impF = path.join(TMP, 'import.json'); fs.writeFileSync(impF, JSON.stringify(exported));
    await p.setInputFiles('#imp-file', impF); await p.waitForTimeout(400);
    check('admin[php]: Import city.json loads it as unsaved changes', await p.evaluate(() => VillageAdmin.S.draft.buildings.clinic.name === 'Imported Clinic' && /Renamed .* → Imported Clinic/.test(document.getElementById('diff').textContent)));
    await p.click('#btn-undo'); await p.waitForTimeout(300);
    check('admin[php]: Undo reverses an import', await p.evaluate(() => VillageAdmin.S.draft.buildings.clinic.name !== 'Imported Clinic'));
    await p.waitForSelector('#hist li button');
    await p.evaluate(() => { const b = [...document.querySelectorAll('#hist li button')].pop(); b.click(); });
    await p.waitForFunction(() => VillageAdmin.S.draft.buildings.pizza.name !== 'Slice House Pizza & Pasta', null, { timeout: 20000 });
    const restored = JSON.parse(fs.readFileSync(path.join(srv.site, 'data/city.json'), 'utf8'));
    check('admin[php]: restoring the original revision republishes it', restored.buildings.pizza.name === 'Slice House Pizza' && restored.town.name === 'Maplewood');

    await p.click('#who'); await p.fill('#pw-current', 'correct-horse-9'); await p.fill('#pw-next', 'battery-staple-10'); await p.click('#pw-go');
    await p.waitForFunction(() => document.getElementById('signin').hidden, null, { timeout: 10000 }).catch(() => {});
    const pwOk = await p.evaluate(() => document.getElementById('signin').hidden);
    // change it back through the same dialog (also proves the new password is the one that counts now)
    await p.click('#who'); await p.fill('#pw-current', 'battery-staple-10'); await p.fill('#pw-next', 'correct-horse-9'); await p.click('#pw-go');
    await p.waitForFunction(() => document.getElementById('signin').hidden, null, { timeout: 10000 }).catch(() => {});
    check('admin[php]: change password from the account chip', pwOk && await p.evaluate(() => document.getElementById('signin').hidden));
    await p.click('#btn-signout'); await p.waitForTimeout(300);
    check('admin[php]: sign-out returns to read-only', await p.evaluate(() => VillageAdmin.S.user === null && !document.getElementById('readonly').hidden), await p.evaluate(() => ({ u: VillageAdmin.S.user, ro: document.getElementById('readonly').hidden, modal: document.getElementById('signin').hidden })));
    check('admin[php]: no page errors', errs.length === 0, errs.slice(0, 5));
  } finally { await ctx.close(); srv.stop(); }
}

/** Static server with no PHP: .php files come back as plain text, like GitHub Pages. */
function staticServer() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
  const s = http.createServer((req, res) => {
    let u = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html';
    const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ base: `http://127.0.0.1:${s.address().port}/`, stop: () => s.close() })));
}

async function githubAdmin(check, browser) {
  const srv = await staticServer();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const calls = []; let blobN = 0, runPolls = 0;
  const city = fs.readFileSync(path.join(ROOT, 'data/city.json'));
  await ctx.route('https://api.github.com/**', async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), auth = req.headers().authorization || '';
    const tok = auth.replace('Bearer ', ''); const body = req.postData() ? JSON.parse(req.postData()) : null;
    calls.push({ m, path: u.pathname.replace('/repos/toddomatic/village-prototype', '') + u.search, body });
    const json = (status, d) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(d) });
    if (tok === 'bad') return json(401, { message: 'Bad credentials' });
    const rp = u.pathname.replace('/repos/toddomatic/village-prototype', '');
    if (rp === '' && m === 'GET') return json(200, { full_name: 'toddomatic/village-prototype', default_branch: 'main', permissions: { push: tok === 'good' } });
    if (rp === '/git/blobs' && m === 'POST') return tok === 'good' ? json(201, { sha: 'blob' + (++blobN) }) : json(403, { message: 'Resource not accessible by personal access token' });
    if (rp === '/contents/data/city.json') return json(200, { sha: 'citysha0', content: city.toString('base64') });
    if (rp === '/git/ref/heads/main') return json(200, { object: { sha: 'head0' } });
    if (rp === '/git/commits/head0') return json(200, { sha: 'head0', tree: { sha: 'tree0' } });
    if (rp === '/git/trees' && m === 'POST') return json(201, { sha: 'tree1' });
    if (rp === '/git/commits' && m === 'POST') return json(201, { sha: 'c0ffee1234567' });
    if (rp === '/git/refs/heads/main' && m === 'PATCH') return json(200, { object: { sha: body.sha } });
    if (rp === '/actions/runs') { runPolls++; return json(200, { workflow_runs: [{ status: runPolls < 2 ? 'in_progress' : 'completed', conclusion: runPolls < 2 ? null : 'success', html_url: 'https://github.com/toddomatic/village-prototype/actions/runs/1' }] }); }
    return json(404, { message: 'Not Found' });
  });
  try {
    await p.goto(srv.base + 'admin/?b=pizza'); await ready(p);
    const st = await p.evaluate(() => ({ chip: document.getElementById('backend-chip').textContent, ro: !document.getElementById('readonly').hidden }));
    check('admin[github]: with no PHP it falls back to the GitHub adapter, read-only', /GitHub · toddomatic\/village-prototype/.test(st.chip) && st.ro, st);
    await p.click('#btn-signin');
    const steps = await p.evaluate(() => document.getElementById('signin-body').innerText + ' ' + [...document.querySelectorAll('#signin-body a')].map((a) => a.href).join(' '));
    check('admin[github]: sign-in shows the token steps with the GitHub link', /github\.com\/settings\/personal-access-tokens\/new/.test(steps) && /Contents: Read and write/.test(steps) && /localStorage/.test(steps));
    await p.fill('#gh-token', 'bad'); await p.click('#gh-go'); await p.waitForSelector('#signin .err-text:not([hidden])');
    check('admin[github]: an invalid token is refused', /did not accept/.test(await p.evaluate(() => document.querySelector('#signin .err-text').textContent)) && await p.evaluate(() => !VillageAdmin.S.user && !localStorage.getItem('village.admin.github')?.includes('"token"')));
    await p.fill('#gh-token', 'readonly'); await p.click('#gh-go'); await p.waitForTimeout(400);
    check('admin[github]: a read-only token is refused (write check)', /read but not write/.test(await p.evaluate(() => document.querySelector('#signin .err-text').textContent)) && await p.evaluate(() => !VillageAdmin.S.user));
    await p.fill('#gh-token', 'good'); await p.click('#gh-go'); await p.waitForFunction(() => !!VillageAdmin.S.user); await ready(p);
    check('admin[github]: a write token signs in; token kept only in localStorage', await p.evaluate(() => JSON.parse(localStorage.getItem('village.admin.github')).token === 'good' && document.getElementById('readonly').hidden));
    await p.evaluate(() => { VillageAdmin.S.watchMs = 150; });
    await p.fill('#ed-name', 'Slice House Pizza & Pasta'); await p.click('[data-tab="models"]');
    await p.setInputFiles('#up-file', glbFile('gh.glb', 16, 7, 12));
    await p.click('[data-tab="publish"]'); await p.click('#pub-go');
    await p.waitForFunction(() => /Live ✓/.test((document.getElementById('pub-status') || {}).textContent || ''), null, { timeout: 30000 });
    const tree = calls.find((c) => c.path === '/git/trees'); const paths = tree ? tree.body.tree.map((t) => t.path).sort() : [];
    const patch = calls.find((c) => c.m === 'PATCH');
    check('admin[github]: publish = one commit with the model, city.json and city-default.js', tree && tree.body.base_tree === 'tree0' && paths.join() === 'data/city.json,js/city-default.js,models/pizza.glb' && patch && patch.body.sha === 'c0ffee1234567' && patch.body.force === false, { paths, patch: patch && patch.body });
    check('admin[github]: deploy is watched until Live ✓', runPolls >= 2);
    await p.click('#btn-signout'); await p.waitForTimeout(300);
    check('admin[github]: sign-out deletes the token from this browser', await p.evaluate(() => !JSON.parse(localStorage.getItem('village.admin.github') || '{}').token && VillageAdmin.S.user === null));
    check('admin[github]: no page errors', errs.length === 0, errs.slice(0, 5));
  } finally { await ctx.close(); srv.stop(); }
}

export async function runAdminTests(check, browser) {
  if (hasPhp()) await phpAdmin(check, browser); else console.log('(php-cli not found: PHP admin tests skipped)');
  await githubAdmin(check, browser);
}

if (process.argv[1] && process.argv[1].endsWith('admin-test.mjs')) {
  const require = createRequire(import.meta.url); const pw = require(process.env.PLAYWRIGHT || '/tmp/pw/node_modules/playwright-core');
  const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((x) => fs.existsSync(x));
  const browser = await pw.chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0; const check = (name, ok, info) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  ' + JSON.stringify(info).slice(0, 400))); };
  try { await runAdminTests(check, browser); } finally { await browser.close(); }
  console.log(fails ? `${fails} FAILED` : 'all admin checks passed'); process.exit(fails ? 1 : 0);
}
