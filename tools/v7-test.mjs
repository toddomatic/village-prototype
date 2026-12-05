// v7-test.mjs — browser + node checks for everything new in v7. verify.mjs calls runV7Tests(); standalone: node tools/v7-test.mjs
//   status: Active / Coming soon / Empty lot (and the v6 hidden:true migration) · sign audit (no sign cuts into its own building)
//   course + SCORM: mock 1.2 and 2004 APIs and scorm-again (completion, pass/fail, score, resume, suspend_data, Finish on
//   unload), the parent / opener API search, module-complete postMessage with origin checks · the exported package
//   (manifest, file list, nothing private, launches inside a mock LMS with three.js bundled and the CDN blocked)
//   tour (desktop + phone) · plain list view, focus, ARIA names · reduced motion · analytics off where it must be
import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import { execFileSync } from 'child_process';
import { createRequire } from 'module'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = (name) => { for (const p of [name, '/tmp/v7deps/node_modules/' + name]) { try { return require(p); } catch { /* next */ } } return null; };
const fflate = req('fflate');
const SA = (() => { for (const p of [path.join(ROOT, 'node_modules/scorm-again/dist/scorm-again.js'), '/tmp/v7deps/node_modules/scorm-again/dist/scorm-again.js']) if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); return null; })();
const OK_CONSOLE = /favicon\.ico|Failed to load resource: net::ERR_FILE_NOT_FOUND.*\.glb|status of 404.*\.glb/;

function serve(dir, extra = {}) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.xml': 'application/xml' };
  const s = http.createServer((q, res) => {
    let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html';
    if (extra[u]) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(extra[u]); }
    const f = path.join(dir, u); if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ base: `http://127.0.0.1:${s.address().port}/`, origin: `http://127.0.0.1:${s.address().port}`, stop: () => s.close() })));
}
async function openTown(browser, url, { init, patch, viewport, mobile, reduced, errs } = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: viewport || { width: 1440, height: 860 } }, mobile ? { deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' } : {}, reduced ? { reducedMotion: 'reduce' } : {}));
  const page = await ctx.newPage();
  const E = errs || [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !OK_CONSOLE.test(m.text() + ' ' + (m.location().url || ''))) E.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => E.push('pageerror: ' + e.message));
  await page.addInitScript(({ init, patch }) => {
    window.__villageNoAutoPause = true;
    if (init !== 'tour') window.__villageNoTour = true;
    // eslint-disable-next-line no-new-func
    if (patch) window.__villageCityPatch = new Function('c', patch);
  }, { init, patch: patch || null });
  if (url) await gotoTown(page, url);
  return { ctx, page, errs: E };
}
async function gotoTown(page, url) { await page.goto(url); await page.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 1, null, { timeout: 90000 }); await page.waitForTimeout(800); }

// ------------------------------------------------------------------------------------------------------------ mock LMS APIs
/** A small SCORM 1.2 / 2004 runtime that keeps its data model in localStorage (so a reload resumes) and logs every call. */
const MOCK_LMS = (ver, learner) => `(() => {
  const V = ${JSON.stringify(ver)}, KEY = 'mock-lms-' + V, LOG = KEY + '-log';
  const st = JSON.parse(localStorage.getItem(KEY) || '{}'), log = JSON.parse(localStorage.getItem(LOG) || '[]');
  const save = () => { localStorage.setItem(KEY, JSON.stringify(st)); localStorage.setItem(LOG, JSON.stringify(log)); };
  const d12 = { 'cmi.core.student_id': ${JSON.stringify(learner)}, 'cmi.core.student_name': 'Learner, Test', 'cmi.core.lesson_status': 'not attempted', 'cmi.core.entry': st['cmi.suspend_data'] ? 'resume' : 'ab-initio', 'cmi.core.lesson_location': '', 'cmi.suspend_data': '' };
  const d04 = { 'cmi.learner_id': ${JSON.stringify(learner)}, 'cmi.completion_status': 'unknown', 'cmi.success_status': 'unknown', 'cmi.entry': st['cmi.suspend_data'] ? 'resume' : 'ab-initio', 'cmi.location': '', 'cmi.suspend_data': '' };
  const get = (k) => (k in st ? st[k] : (V === '1.2' ? d12 : d04)[k] ?? '');
  const set = (k, v) => { log.push(['set', k, String(v)]); st[k] = String(v); save(); return 'true'; };
  const call = (n, r) => { log.push([n]); save(); return r; };
  if (V === '1.2') window.API = { LMSInitialize: () => call('LMSInitialize', 'true'), LMSFinish: () => call('LMSFinish', 'true'), LMSGetValue: get, LMSSetValue: set, LMSCommit: () => call('LMSCommit', 'true'), LMSGetLastError: () => '0', LMSGetErrorString: () => '', LMSGetDiagnostic: () => '' };
  else window.API_1484_11 = { Initialize: () => call('Initialize', 'true'), Terminate: () => call('Terminate', 'true'), GetValue: get, SetValue: set, Commit: () => call('Commit', 'true'), GetLastError: () => '0', GetErrorString: () => '', GetDiagnostic: () => '' };
})();`;
const mockState = (page, ver) => page.evaluate((v) => ({ st: JSON.parse(localStorage.getItem('mock-lms-' + v) || '{}'), log: JSON.parse(localStorage.getItem('mock-lms-' + v + '-log') || '[]') }), ver);

export async function runV7Tests(check, browser) {
  const town = 'file://' + path.join(ROOT, 'index.html');
  const errsAll = [];

  // ===================================================================================================== status + empty lots
  {
    const patch = "c.buildings.hospital.status = 'soon'; c.buildings.gym.status = 'empty'; delete c.buildings.law.status; c.buildings.law.hidden = true; c.quests.unshift({ id: 'visit-hosp', title: 'Visit the hospital', type: 'visit', target: 'hospital', xp: 50, intro: 'x', done: 'y' }); return c;";
    const { ctx, page, errs } = await openTown(browser, town, { patch });
    const r = await page.evaluate(() => {
      const A = VillageApp, V = Village, L = V.layout, out = {};
      out.recs = Object.keys(A.recs).length; out.gym = !!A.recs.gym; out.law = !!A.recs.law; out.hosp = A.recs.hospital && A.recs.hospital.status;
      out.empties = A.emptyLots().sort(); let lots = 0, markers = 0; lots = A.lotsBuilt().filter((n) => /^empty-/.test(n)).length; A.scene.traverse((o) => { if (/^lot-marker-/.test(o.name)) markers++; }); out.lotObjects = lots; out.markers = markers;
      const cam = A.rig.camera, T = window.THREE; out.pickEmpty = L.EMPTY_LOTS.map((l) => { const p = new T.Vector3(l.x, 1, l.z).project(cam); return A.pick((p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight); });
      out.labels = [...document.querySelectorAll('#labels .lbl')].map((e) => e.textContent).filter((t) => /Iron|Hartwell/.test(t)).length;
      out.sideItems = [...document.querySelectorAll('#list .item')].map((e) => e.dataset.id).filter((id) => id === 'gym' || id === 'law').length;
      out.sim = ['gym', 'law'].filter((id) => V.overlayData.simulate().buildings[id]).length;
      out.total = A.progress.total; out.counts = A.course.counts();
      out.hospComplete = A.course.complete('hospital', { source: 'test' });
      out.quests = A.quests.state().list.some((x) => x.q.target === 'hospital');
      A.select('hospital');
      out.card = { line: document.getElementById('info-course-text').textContent, note: document.getElementById('info-note').textContent, train: document.getElementById('info-train').hidden, done: document.getElementById('info-done').hidden, state: document.getElementById('info').dataset.state };
      A.select(null);
      out.veil = A.course.root.children.some((m) => m.isInstancedMesh && m.count > 0 && /veil/.test(m.name));
      return out;
    });
    check('v7 status: empty lots leave the buildings list (35 of 37 left), hidden:true migrates to an empty lot', r.recs === 35 && !r.gym && !r.law && r.empties.join() === 'gym,law', r);
    check('v7 status: each empty lot is a tidy lot in the scene, no admin marker on the public page', r.lotObjects === 2 && r.markers === 0, r);
    check('v7 status: empty lots are not pickable and have no label, list entry or layer data', r.pickEmpty.every((x) => x !== 'gym' && x !== 'law') && r.labels === 0 && r.sideItems === 0 && r.sim === 0, r);
    check('v7 status: Coming soon is shown with a lock, no Start training, no Mark complete', r.hosp === 'soon' && /Coming soon/.test(r.card.line) && /isn’t open for training/.test(r.card.note) && r.card.train && r.card.done && r.card.state === 'soon' && r.veil, r.card);
    check('v7 status: Coming soon never counts (progress 34, course refuses it, its visit quest is dropped)', r.total === 34 && r.hospComplete.ok === false && r.hospComplete.reason === 'soon' && !r.quests && r.counts.total === 5, { total: r.total, c: r.hospComplete, q: r.quests });
    await page.keyboard.press('b'); await page.waitForTimeout(200);
    const li = await page.evaluate(() => ({ open: [...document.querySelectorAll('#a11y button[data-id]')].map((b) => b.dataset.id), soon: [...document.querySelectorAll('#a11y ul.soon li')].map((l) => l.textContent) }));
    check('v7 status: the plain list shows Coming soon separately and leaves empty lots out', li.open.length === 34 && !li.open.includes('hospital') && !li.open.includes('gym') && li.soon.length === 1 && /Riverside General|Hospital/i.test(li.soon[0]), li);
    check('v7 status: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
  }

  // ===================================================================================================== sign audit
  {
    const { ctx, page, errs } = await openTown(browser, town);
    const audit = await page.evaluate(() => {
      const V = Village, T = window.THREE, out = []; const ray = new T.Raycaster(); let signs = 0;
      for (const rec of Object.values(VillageApp.recs)) {
        const g = V.buildBuilding(Object.assign({}, rec)); g.updateMatrixWorld(true);
        const solids = [], signMeshes = [];
        g.traverse((o) => { if (!o.isMesh) return; (o.userData.isSign ? signMeshes : solids).push(o); });
        for (const o of solids) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.userData.__side = m.side; m.side = T.DoubleSide; });
        for (const s of signMeshes) {
          signs++;
          const pos = s.geometry.attributes.position, nor = s.geometry.attributes.normal, nm = new T.Matrix3().getNormalMatrix(s.matrixWorld);
          const idx = s.geometry.index ? s.geometry.index.array : [...Array(pos.count).keys()];
          const pts = [];
          for (let i = 0; i < pos.count; i++) pts.push([new T.Vector3().fromBufferAttribute(pos, i), new T.Vector3().fromBufferAttribute(nor, i)]);
          for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; const p = new T.Vector3().fromBufferAttribute(pos, a).add(new T.Vector3().fromBufferAttribute(pos, b)).add(new T.Vector3().fromBufferAttribute(pos, c)).multiplyScalar(1 / 3); const n = new T.Vector3().fromBufferAttribute(nor, a).add(new T.Vector3().fromBufferAttribute(nor, b)).add(new T.Vector3().fromBufferAttribute(nor, c)).normalize(); pts.push([p, n]); }
          let blocked = 0, worst = null;
          for (const [p0, n0] of pts) {
            const p = p0.clone().applyMatrix4(s.matrixWorld), n = n0.clone().applyMatrix3(nm).normalize();
            // shrink corner samples a touch toward the sign's centre so a flush edge does not count as a clip
            ray.set(p.clone().addScaledVector(n, 0.015), n); ray.far = 6;
            const hit = ray.intersectObjects(solids, false)[0];
            if (hit) { blocked++; if (!worst || hit.distance < worst.d) worst = { d: +hit.distance.toFixed(3), by: hit.object.name || hit.object.geometry.type }; }
          }
          if (blocked) out.push({ id: rec.id, sign: rec.sign, blocked, of: pts.length, worst });
        }
        for (const o of solids) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.side = m.userData.__side; });
      }
      const wt = VillageApp.recs.watertower; let wtSign = null;
      if (wt) { const g = V.buildBuilding(Object.assign({}, wt)); g.traverse((o) => { if (o.userData && o.userData.isSign) wtSign = { curved: !!o.userData.curvedSign, r: o.userData.curvedSign && o.userData.curvedSign.r }; }); }
      return { signs, clipped: out, wtSign };
    });
    check('v7 signs: every sign faces open air (no sign cuts into its own building)', audit.signs > 30 && audit.clipped.length === 0, audit.clipped.slice(0, 6));
    check('v7 signs: the water tower sign wraps around the tank, outside its 4.4 m radius', !!audit.wtSign && audit.wtSign.curved && audit.wtSign.r > 4.4, audit.wtSign);
    const sg = await page.evaluate(() => { const L = Village.layout; return { cityhall: VillageApp.recs.cityhall.sign, pizza: VillageApp.recs.pizza.sign, hotel: VillageApp.recs.hotel.sign, long: L.signFor({ signMatchesName: true }, 'A'.repeat(60)).length, custom: L.signFor({ signMatchesName: false, sign: 'Open late' }, 'Pizza Place'), legacy: L.signFor({ sign: 'OLD' }, 'New name') }; });
    check('v7 signs: "sign matches the name" uppercases the name (40 max); custom text and legacy signs are kept', sg.pizza === 'SLICE HOUSE PIZZA' && sg.long === 40 && sg.custom === 'OPEN LATE' && sg.legacy === 'OLD', sg);
    check('v7 signs: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
  }

  // ===================================================================================================== removed: photo, tilt-shift, Fast
  {
    const { ctx, page, errs } = await openTown(browser, town);
    const before = await page.evaluate(() => ({ dpr: VillageApp.perf().pixelRatio }));
    for (const k of ['o', 'p', 't']) await page.keyboard.press(k);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => ({ btns: ['btn-photo', 'btn-tilt', 'btn-fast', 'photo-chip'].filter((id) => document.getElementById(id)).length, photo: document.body.classList.contains('photo'), post: !!Village.TiltShift, fastKey: 'fast' in VillageApp.perf(), help: /Fast mode|tilt|photo/i.test(document.getElementById('help').textContent), quest: VillageApp.quests.state().list.some((x) => x.q.type === 'photo'), dpr: VillageApp.perf().pixelRatio }));
    check('v7 removed: photo mode, tilt-shift and the Fast toggle are gone (UI, keys, help, quest)', r.btns === 0 && !r.photo && !r.post && !r.fastKey && !r.help && !r.quest, r);
    check('v7 removed: automatic resolution scaling still runs (pixel ratio managed)', r.dpr >= 0.5 && r.dpr <= Math.max(1, before.dpr), { before, r });
    check('v7 removed: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
  }

  // ===================================================================================================== course + SCORM runtime
  const main = await serve(ROOT), other = await serve(ROOT), evil = await serve(ROOT, { '/evil.html': `<script>parent.postMessage({ type: 'village:module-complete', id: 'pizza', score: 100 }, '*');</script>` });
  try {
    for (const ver of ['1.2', '2004']) {
      const tag = 'v7 SCORM ' + ver + ' (mock API)';
      const patch = `c.course.scormVersion = '${ver}'; c.course.masteryScore = 80; c.buildings.cityhall.scenario = { url: '${other.origin}/scenarios/sample-module.html?id=cityhall', open: 'iframe' }; return c;`;
      const { ctx, page, errs } = await openTown(browser, null, { patch });
      await page.addInitScript({ content: MOCK_LMS(ver, 'learner-42') });
      await gotoTown(page, main.base + 'index.html');
      let r = await page.evaluate(() => ({ mode: VillageApp.lms.mode, counts: VillageApp.course.counts() }));
      let m = await mockState(page, ver);
      const K = ver === '1.2' ? { status: 'cmi.core.lesson_status', raw: 'cmi.core.score.raw', loc: 'cmi.core.lesson_location', exit: 'cmi.core.exit', time: 'cmi.core.session_time', init: 'LMSInitialize', fin: 'LMSFinish', commit: 'LMSCommit' } : { status: 'cmi.completion_status', raw: 'cmi.score.raw', loc: 'cmi.location', exit: 'cmi.exit', time: 'cmi.session_time', init: 'Initialize', fin: 'Terminate', commit: 'Commit' };
      check(`${tag}: finds the API and starts the attempt as incomplete`, r.mode === (ver === '1.2' ? 'scorm12' : 'scorm2004') && m.log[0][0] === K.init && m.st[K.status] === 'incomplete' && r.counts.total === 5, { mode: r.mode, first: m.log[0], st: m.st[K.status] });
      // module reports back from its own (cross-origin) iframe
      await page.evaluate(() => { VillageApp.select('cityhall'); }); await page.waitForTimeout(200);
      await page.click('#info-train');
      await page.waitForFunction((o) => [...document.querySelectorAll('iframe')].some((f) => (f.src || '').startsWith(o)), other.origin);
      const mf = await (async () => { for (let i = 0; i < 60; i++) { const f = page.frames().find((x) => x.url().includes('sample-module.html')); if (f) { try { await f.waitForSelector('#finish', { timeout: 3000 }); return f; } catch { /* loading */ } } await page.waitForTimeout(200); } return null; })();
      await mf.fill('#score', '90').catch(() => {}); await mf.evaluate(() => { const s = document.getElementById('score'); s.value = '90'; s.dispatchEvent(new Event('input')); });
      await mf.click('#finish'); await page.waitForTimeout(400);
      r = await page.evaluate(() => ({ st: VillageApp.course.status('cityhall'), sc: VillageApp.course.state().scores.cityhall }));
      check(`${tag}: a module in its iframe reports village:module-complete (origin checked) with its score`, r.st === 'complete' && r.sc === 90, r);
      await page.click('#scenario-back').catch(() => {});
      // forged messages: another origin, and the town window posting to itself
      await page.evaluate((u) => { const f = document.createElement('iframe'); f.src = u; f.style.display = 'none'; document.body.appendChild(f); window.postMessage({ type: 'village:module-complete', id: 'clinic', score: 100 }, '*'); }, evil.base + 'evil.html');
      await page.waitForTimeout(700);
      r = await page.evaluate(() => ({ pizza: VillageApp.course.status('pizza'), clinic: VillageApp.course.status('clinic') }));
      check(`${tag}: messages from other origins or windows are ignored`, r.pizza !== 'complete' && r.clinic !== 'complete', r);
      // Mark complete on a placeholder, then reload -> resume
      await page.evaluate(() => VillageApp.select('pizza')); await page.waitForTimeout(150);
      const doneVisible = await page.evaluate(() => !document.getElementById('info-done').hidden);
      await page.click('#info-done'); await page.waitForTimeout(200);
      m = await mockState(page, ver);
      const sd = m.st['cmi.suspend_data'] || '';
      check(`${tag}: Mark complete on a placeholder; progress saved as compact suspend_data and committed`, doneVisible && /^V7\|C/.test(sd) && sd.length < 200 && m.log.some((x) => x[0] === K.commit) && !!m.st[K.loc], { sd, loc: m.st[K.loc] });
      check(`${tag}: progress shows warmly ("2 of 5 modules complete")`, await page.evaluate(() => /2 of 5 modules complete/.test(VillageApp.progressText()) && document.getElementById('st-modules').textContent === '2 / 5'));
      await gotoTown(page, main.base + 'index.html');
      r = await page.evaluate(() => ({ done: VillageApp.course.counts().done, ch: VillageApp.course.state().scores.cityhall, visited: VillageApp.progress.isVisited('cityhall'), resumed: VillageApp.course.resumed }));
      check(`${tag}: reload resumes from suspend_data (modules, score, visits)`, r.done === 2 && r.ch === 90 && r.visited, r);
      // failing a module, then finishing the course
      await page.evaluate(() => VillageApp.course.complete('clinic', { score: 40, passed: false, source: 'test' }));
      const retry = await page.evaluate(() => VillageApp.course.status('clinic'));
      await page.evaluate(() => { for (const id of ['credit-union', 'clinic', 'hotel']) VillageApp.course.complete(id, { source: 'manual' }); });
      await page.waitForTimeout(300);
      m = await mockState(page, ver);
      const passKey = ver === '1.2' ? m.st['cmi.core.lesson_status'] === 'passed' : m.st['cmi.completion_status'] === 'completed' && m.st['cmi.success_status'] === 'passed' && m.st['cmi.score.scaled'] === '0.98';
      check(`${tag}: a failed module is "try again", then the course completes and passes with the mean score`, retry === 'retry' && passKey && m.st[K.raw] === '98', { retry, st: m.st[K.status], raw: m.st[K.raw], succ: m.st['cmi.success_status'] });
      check(`${tag}: course completion toast + event`, await page.evaluate(() => VillageApp.hud.activityLog().some((x) => /course/i.test(x.kind) || /all done|course/i.test(x.title))));
      await page.close({ runBeforeUnload: true }); await new Promise((res) => setTimeout(res, 300));
      const p2 = await ctx.newPage(); await p2.goto(main.base + 'data/city.json'); m = await mockState(p2, ver);
      check(`${tag}: ${K.fin} is called when the page goes away (exit + session time set)`, m.log.some((x) => x[0] === K.fin) && /^(PT|\d{4}:)/.test(m.st[K.time] || '') && m.st[K.exit] !== undefined, { fin: m.log.filter((x) => x[0] === K.fin).length, time: m.st[K.time], exit: m.st[K.exit] });
      check(`${tag}: no console errors`, errs.length === 0, errs.slice(0, 4));
      await ctx.close();
    }

    // ---- scorm-again (a full SCORM runtime: rejects bad data-model values) — inside a parent "LMS" frame and via window.opener
    if (SA) {
      for (const ver of ['1.2', '2004']) {
        const tag = 'v7 SCORM ' + ver + ' (scorm-again)';
        const lmsPage = `<!doctype html><meta charset="utf-8"><title>LMS</title><script>${SA}</script><script>
          window.${ver === '1.2' ? 'API' : 'API_1484_11'} = new ${ver === '1.2' ? 'Scorm12API' : 'Scorm2004API'}({ logLevel: 4, autocommit: false });
          const saved = localStorage.getItem('sa-${ver}'); if (saved) { const j = JSON.parse(saved); ${ver === '1.2' ? "j.core = Object.assign({}, j.core, { entry: 'resume' });" : "j.entry = 'resume';"} window.${ver === '1.2' ? 'API' : 'API_1484_11'}.loadFromJSON(j); }
          window.saveCmi = () => localStorage.setItem('sa-${ver}', JSON.stringify(window.${ver === '1.2' ? 'API' : 'API_1484_11'}.renderCommitCMI(true).cmi || window.${ver === '1.2' ? 'API' : 'API_1484_11'}.cmi.toJSON()));
          </script><body style="margin:0"><iframe id="sco" src="/index.html" style="border:0;width:1200px;height:800px"></iframe>`;
        const lms = await serve(ROOT, { '/lms.html': lmsPage });
        const { ctx, page, errs } = await openTown(browser, null, { patch: `c.course.scormVersion = '${ver}'; c.course.rule = 'count'; c.course.count = 3; return c;` });
        await page.goto(lms.base + 'lms.html');
        const sco = async () => { for (let i = 0; i < 300; i++) { const f = page.frames().find((x) => x.url().endsWith('/index.html')); if (f) { try { if (await f.evaluate(() => !!(window.VillageApp && VillageApp.frames() >= 1))) return f; } catch { /* navigating */ } } await page.waitForTimeout(200); } return null; };
        let f = await sco();
        let r = await f.evaluate(() => ({ mode: VillageApp.lms.mode, total: VillageApp.course.counts().total }));
        await f.evaluate(() => { VillageApp.course.complete('cityhall', { score: 70 }); VillageApp.course.complete('pizza', { source: 'manual' }); });
        await page.evaluate(() => window.saveCmi());
        const mid = await page.evaluate((v) => { const A = v === '1.2' ? window.API : window.API_1484_11; return { err: v === '1.2' ? A.LMSGetLastError() : A.GetLastError(), sd: A.cmi.suspend_data, status: v === '1.2' ? A.cmi.core.lesson_status : A.cmi.completion_status, prog: v === '1.2' ? null : A.cmi.progress_measure }; }, ver);
        check(`${tag}: found through the parent frame; values accepted by a strict runtime`, r.mode === (ver === '1.2' ? 'scorm12' : 'scorm2004') && r.total === 3 && mid.err === '0' && /^V7\|/.test(mid.sd) && mid.status === 'incomplete' && (ver === '1.2' || Math.abs(+mid.prog - 2 / 3) < 0.01), { r, mid });
        await page.reload(); f = await sco();
        r = await f.evaluate(() => ({ done: VillageApp.course.counts().done, entry: VillageApp.lms.load().entry }));
        check(`${tag}: resume after relaunch (entry=resume, 2 of 3 modules)`, r.done === 2 && r.entry === 'resume', r);
        await f.evaluate(() => VillageApp.course.complete('hotel', { score: 100 }));
        const end = await page.evaluate((v) => { const A = v === '1.2' ? window.API : window.API_1484_11; return v === '1.2' ? { status: A.cmi.core.lesson_status, raw: A.cmi.core.score.raw, err: A.LMSGetLastError() } : { status: A.cmi.completion_status, succ: A.cmi.success_status, scaled: A.cmi.score.scaled, raw: A.cmi.score.raw, err: A.GetLastError() }; }, ver);
        check(`${tag}: N-of-M rule: the 3rd module completes the course; score = mean of completed (90)`, end.status === 'completed' && end.raw === '90' && end.err === '0' && (ver === '1.2' || (end.scaled === '0.9' && end.succ === 'unknown')), end);
        check(`${tag}: no console errors`, errs.length === 0, errs.slice(0, 4));
        await ctx.close(); lms.stop();
      }
      // opener chain: the LMS opens the course in a new window
      {
        const lms = await serve(ROOT, { '/lms-open.html': `<!doctype html><meta charset="utf-8"><script>${SA}</script><script>window.API = new Scorm12API({ logLevel: 4 });</script><button id="go" onclick="window.open('/index.html', 'sco')">Launch</button>` });
        const { ctx, page, errs } = await openTown(browser, null, {});
        await page.goto(lms.base + 'lms-open.html');
        const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#go')]);
        await pop.waitForFunction(() => window.VillageApp && VillageApp.frames() >= 1, null, { timeout: 90000 });
        const r = await pop.evaluate(() => VillageApp.lms.mode);
        const st = await page.evaluate(() => window.API.cmi.core.lesson_status);
        check('v7 SCORM: the API is found through window.opener (course launched in a new window)', r === 'scorm12' && st === 'incomplete', { r, st });
        check('v7 SCORM opener: no console errors', errs.length === 0, errs.slice(0, 4));
        await ctx.close(); lms.stop();
      }
    } else console.log('(scorm-again not installed: npm i scorm-again — strict-runtime checks skipped)');

    // ---- learning path: locked modules + the next one glows
    {
      const { ctx, page, errs } = await openTown(browser, main.base + 'index.html', { patch: "c.course.freeRoam = false; c.course.prereqs = { hotel: [] }; return c;" });
      const r = await page.evaluate(async () => {
        const A = VillageApp, $ = (i) => document.getElementById(i), out = {};
        out.st = A.course.required.map((id) => A.course.status(id)); out.next = A.course.next(); out.glow = A.course.animated();
        A.select('pizza'); await new Promise((r) => setTimeout(r, 120));
        out.card = { note: $('info-note').textContent, train: $('info-train').hidden };
        out.refuse = A.course.complete('pizza', { source: 'manual' });
        A.course.complete('cityhall', { source: 'manual' }); out.after = A.course.required.map((id) => A.course.status(id)); out.next2 = A.course.next();
        return out;
      });
      check('v7 path: modules open in order; the rest say "Finish … first"; Start training is hidden while locked', r.st.join() === 'available,locked,locked,locked,available' && r.next === 'cityhall' && r.glow && /Finish Community Credit Union first/.test(r.card.note) && r.card.train && r.refuse.ok === false && r.refuse.reason === 'locked', r);
      check('v7 path: finishing a step unlocks the next and moves the glow', r.after[1] === 'available' && r.after[2] === 'locked' && r.next2 === 'credit-union', r);
      check('v7 path: no console errors', errs.length === 0, errs.slice(0, 4));
      await ctx.close();
    }

    // ---- analytics stays off where it must
    {
      const { ctx, page, errs } = await openTown(browser, main.base + 'index.html', { patch: "c.analytics = { enabled: true }; return c;" });
      const on = await page.evaluate(() => VillageApp.analytics.enabled !== false);
      await ctx.close();
      const t2 = await openTown(browser, town, { patch: "c.analytics = { enabled: true }; return c;" });
      const fileOff = await t2.page.evaluate(() => VillageApp.analytics.enabled === false); await t2.ctx.close();
      const t3 = await openTown(browser, main.base + 'index.html');
      const defOff = await t3.page.evaluate(() => VillageApp.analytics.enabled === false); await t3.ctx.close();
      check('v7 usage: off by default and on file://; only on when the admin opts in on a server', on && fileOff && defOff, { on, fileOff, defOff });
      check('v7 usage: no console errors (no endpoint on a static host is fine)', errs.length === 0, errs.slice(0, 4));
    }
  } finally { main.stop(); other.stop(); evil.stop(); }

  // ===================================================================================================== the SCORM package
  if (fflate) {
    const mod = await import(path.join(ROOT, 'admin/scorm-export.js'));
    const city = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/city.json'), 'utf8'));
    city.course.masteryScore = 75;
    for (const ver of ['1.2', '2004']) {
      const tag = 'v7 package ' + ver;
      let pkg = null, err = null;
      try {
        pkg = await mod.buildPackage({ city, version: ver, vendor: true, zipSync: fflate.zipSync,
          fetchText: async (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'),
          fetchBytes: async (p) => { if (/^https:/.test(p)) { const r = await fetch(p); if (!r.ok) throw new Error(p + ' ' + r.status); return new Uint8Array(await r.arrayBuffer()); } return fs.readFileSync(path.join(ROOT, p)); } });
      } catch (e) { err = e.message; }
      if (!pkg) { check(`${tag}: builds`, false, err); continue; }
      const files = fflate.unzipSync(pkg.zip), names = Object.keys(files);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'village-pkg-'));
      for (const [n, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(tmp, n)), { recursive: true }); fs.writeFileSync(path.join(tmp, n), b); }
      const man = Buffer.from(files['imsmanifest.xml']).toString('utf8');
      let wellFormed = true, xerr = ''; try { execFileSync('xmllint', ['--noout', path.join(tmp, 'imsmanifest.xml')], { stdio: 'pipe' }); } catch (e) { wellFormed = !String(e.message).includes('parser error'); xerr = String(e.stderr || e.message).slice(0, 300); if (/ENOENT/.test(e.message)) wellFormed = /^<\?xml/.test(man); }
      const listed = [...man.matchAll(/<file href="([^"]+)"/g)].map((x) => x[1]);
      const ns = ver === '1.2' ? /xmlns="http:\/\/www\.imsproject\.org\/xsd\/imscp_rootv1p1p2"/.test(man) && /adlcp:scormtype="sco"/.test(man) && /<schemaversion>1\.2<\/schemaversion>/.test(man) && /<adlcp:masteryscore>75<\/adlcp:masteryscore>/.test(man)
        : /xmlns="http:\/\/www\.imsglobal\.org\/xsd\/imscp_v1p1"/.test(man) && /adlcp:scormType="sco"/.test(man) && /2004 4th Edition/.test(man) && /<imsss:minNormalizedMeasure>0\.75</.test(man);
      check(`${tag}: imsmanifest.xml is well-formed with one SCO launching index.html`, wellFormed && ns && (man.match(/<resource /g) || []).length === 1 && /href="index\.html"/.test(man) && (man.match(/<item /g) || []).length === 1, xerr || undefined);
      check(`${tag}: every file in the zip is listed in the manifest and every listed file is in the zip`, listed.length === names.length - 1 && listed.every((f) => names.includes(f)) && names.filter((n) => n !== 'imsmanifest.xml').every((n) => listed.includes(n)), { listed: listed.length, zip: names.length });
      check(`${tag}: nothing private (no admin/, api/, storage/, tools/, config, docs or reference images)`, !names.some((n) => /^(admin|api|storage|tools|reference)\/|(^|\/)config(\.sample)?\.php$|\.md$|\.mjs$|HANDOFF|^\./.test(n)) && names.includes('vendor/three/build/three.module.js') && names.includes('data/city.json'), names.filter((n) => /^(admin|api|storage|tools|reference)\//.test(n)));
      const pIdx = Buffer.from(files['index.html']).toString('utf8');
      check(`${tag}: index.html is flagged as a package and uses the bundled three.js`, new RegExp(`village-package" content="scorm${ver === '1.2' ? '12' : '2004'}"`).test(pIdx) && /"three": "\.\/vendor\/three\/build\/three\.module\.js"/.test(pIdx) && !/cdn\.jsdelivr\.net\/npm\/three/.test(pIdx));
      // launch it inside a mock LMS with the CDN blocked
      const lmsHtml = `<!doctype html><meta charset="utf-8"><script>${SA || ''}</script><script>${SA ? `window.${ver === '1.2' ? 'API' : 'API_1484_11'} = new ${ver === '1.2' ? 'Scorm12API' : 'Scorm2004API'}({ logLevel: 4 });` : MOCK_LMS(ver, 'pkg')}</script><iframe id="sco" src="index.html" style="border:0;width:1200px;height:800px"></iframe>`;
      fs.writeFileSync(path.join(tmp, '__lms.html'), lmsHtml);
      const srv = await serve(tmp); const errs = [];
      const { ctx, page } = await openTown(browser, null, { errs });
      await ctx.route('https://cdn.jsdelivr.net/**', (r) => r.abort());
      await page.goto(srv.base + '__lms.html');
      let f = null; for (let i = 0; i < 300 && !f; i++) { const x = page.frames().find((fr) => fr.url().endsWith('/index.html')); if (x) { try { if (await x.evaluate(() => !!(window.VillageApp && VillageApp.frames() >= 1))) f = x; } catch { /* loading */ } } if (!f) await page.waitForTimeout(200); }
      const r = f ? await f.evaluate(() => ({ mode: VillageApp.lms.mode, pkg: window.VILLAGE_PACKAGE, src: VillageApp.citySource, three: !!window.THREE, n: Object.keys(VillageApp.recs).length, mastery: Village.townConfig.data.course.masteryScore })) : null;
      check(`${tag}: launches inside a mock LMS offline (CDN blocked), talks SCORM ${ver}, reads the packaged city`, !!r && r.mode === (ver === '1.2' ? 'scorm12' : 'scorm2004') && r.pkg === (ver === '1.2' ? 'scorm12' : 'scorm2004') && r.src === 'json' && r.three && r.n === 37 && r.mastery === 75, r);
      if (f) {
        await f.evaluate(() => { for (const id of VillageApp.course.required) VillageApp.course.complete(id, { source: 'manual' }); });
        const s = SA ? await page.evaluate((v) => v === '1.2' ? window.API.cmi.core.lesson_status : window.API_1484_11.cmi.completion_status + '/' + window.API_1484_11.cmi.success_status, ver) : '';
        check(`${tag}: completing the required modules completes the course in the LMS`, !SA || s === (ver === '1.2' ? 'passed' : 'completed/passed'), s);
      }
      check(`${tag}: no console errors inside the LMS`, errs.length === 0, errs.slice(0, 4));
      await ctx.close(); srv.stop(); fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else console.log('(fflate not installed: npm i fflate — package checks skipped)');

  // ===================================================================================================== tour
  {
    const { ctx, page, errs } = await openTown(browser, town, { init: 'tour' });
    await page.waitForSelector('#tour:not([hidden])', { timeout: 8000 }).catch(() => {});
    const t0 = await page.evaluate(() => ({ open: !document.getElementById('tour').hidden, step: document.getElementById('tour-step').textContent, text: document.getElementById('tour-text').textContent, focus: document.activeElement && document.activeElement.id }));
    check('v7 tour: shows on the first visit (step 1 of 5, desktop wording, Next has focus)', t0.open && /1 of 5/.test(t0.step) && /scroll to zoom/.test(t0.text) && t0.focus === 'tour-next', t0);
    await page.click('#tour-next');
    await page.evaluate(() => VillageApp.select('pizza')); await page.waitForTimeout(400);
    const t1 = await page.evaluate(() => { const t = document.getElementById('tour').getBoundingClientRect(), blockers = ['#info', '#topbar', '#dock', '#statsbar', '#quest'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden && getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect()); return { step: document.getElementById('tour-step').textContent, overlap: blockers.some((r) => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top), toastsHeld: !document.querySelector('#toasts .toast.in') }; });
    check('v7 tour: opening a building moves step 2 on by itself; the tour never covers a panel, and toasts wait', /3 of 5/.test(t1.step) && !t1.overlap && t1.toastsHeld, t1);
    await page.click('#tour-next'); await page.click('#tour-next'); await page.click('#tour-next'); await page.waitForTimeout(200);
    const t2 = await page.evaluate(() => ({ open: !document.getElementById('tour').hidden, seen: localStorage.getItem('village.tour.v7'), toast: !!document.querySelector('#toasts .toast') }));
    await gotoTown(page, town);
    await page.waitForTimeout(1800);
    const t3 = await page.evaluate(() => !document.getElementById('tour').hidden);
    await page.evaluate(() => { document.getElementById('help').hidden = false; }); await page.click('#btn-tour'); await page.waitForTimeout(200);
    const t4 = await page.evaluate(() => ({ open: !document.getElementById('tour').hidden, help: document.getElementById('help').hidden }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    const t5 = await page.evaluate(() => document.getElementById('tour').hidden);
    check('v7 tour: finishing marks it seen; it does not come back on reload', !t2.open && t2.seen === '1' && !t3, { t2, t3 });
    check('v7 tour: Replay the tour from Controls & help; Esc closes it', t4.open && t4.help && t5, { t4, t5 });
    check('v7 tour: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
    const mob = await openTown(browser, town, { init: 'tour', mobile: true, viewport: { width: 390, height: 844 } });
    await mob.page.waitForSelector('#tour:not([hidden])', { timeout: 8000 }).catch(() => {});
    const m0 = await mob.page.evaluate(() => { const t = document.getElementById('tour').getBoundingClientRect(), bl = ['#topbar', '#dock', '#stats-pill', '#quest', '#mapbox'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden && getComputedStyle(e).display !== 'none').map((e) => [e.id, e.getBoundingClientRect()]); return { open: t.width > 0, text: document.getElementById('tour-text').textContent, inView: t.left >= 0 && t.right <= innerWidth && t.top >= 0 && t.bottom <= innerHeight, overlaps: bl.filter(([, r]) => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top).map(([id]) => id) }; });
    check('v7 tour (phone): touch wording, fits the screen, covers no menu', m0.open && /one finger/.test(m0.text) && m0.inView && m0.overlaps.length === 0, m0);
    check('v7 tour (phone): no console errors', mob.errs.length === 0, mob.errs.slice(0, 4));
    await mob.ctx.close();
  }

  // ===================================================================================================== accessibility
  {
    const { ctx, page, errs } = await openTown(browser, town);
    const names = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input, select, [role=button]')].filter((e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && e.offsetParent !== null; }).filter((e) => !((e.getAttribute('aria-label') || '').trim() || (e.textContent || '').trim() || e.title || (e.labels && e.labels.length) || e.getAttribute('aria-labelledby'))).map((e) => e.outerHTML.slice(0, 80)));
    check('v7 a11y: every visible control has an accessible name', names.length === 0, names.slice(0, 5));
    await page.keyboard.press('Tab'); await page.waitForFunction(() => document.activeElement && document.activeElement.getBoundingClientRect().top >= 0, null, { timeout: 3000 }).catch(() => {});
    const skip = await page.evaluate(() => ({ id: document.activeElement.id, vis: document.activeElement.getBoundingClientRect().top >= 0 }));
    await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement && document.activeElement.dataset && document.activeElement.dataset.id, null, { timeout: 3000 }).catch(() => {});
    const li = await page.evaluate(() => ({ open: !document.getElementById('a11y').hidden, n: document.querySelectorAll('#a11y button[data-id]').length, focus: document.activeElement && document.activeElement.dataset.id, ring: (() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2; })() }));
    check('v7 a11y: the skip link is the first Tab stop and opens the plain list with focus on the first building', skip.id === 'skip-list' && skip.vis && li.open && li.n === 37 && !!li.focus, { skip, li });
    check('v7 a11y: keyboard focus shows a visible ring', li.ring, li);
    await page.keyboard.press('ArrowDown').catch(() => {}); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    const card = await page.evaluate(() => ({ sel: VillageApp.selected && VillageApp.selected(), focus: document.activeElement && document.activeElement.id, info: !document.getElementById('info').hidden }));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const back = await page.evaluate(() => ({ info: document.getElementById('info').hidden, focus: document.activeElement && document.activeElement.dataset.id }));
    check('v7 a11y: Enter on a list item opens its card and moves focus to the card title', !!card.sel && card.info && card.focus === 'info-name', card);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    const closed = await page.evaluate(() => ({ list: document.getElementById('a11y').hidden, focus: document.activeElement && document.activeElement.id }));
    check('v7 a11y: Esc closes the card, then the list (focus goes back to List view)', back.info && closed.list && closed.focus === 'btn-list', { back, closed });
    const aria = await page.evaluate(() => ({ dialog: document.getElementById('a11y').getAttribute('role'), labelled: !!document.getElementById(document.getElementById('a11y').getAttribute('aria-labelledby')), x: [...document.querySelectorAll('.x, #info-close, #a11y-close, #scenario-close')].every((b) => (b.getAttribute('aria-label') || '').length > 2), pressed: document.getElementById('btn-list').getAttribute('aria-pressed'), motion: document.getElementById('motion-seg').getAttribute('role') }));
    check('v7 a11y: dialogs are labelled, × buttons have names, toggles expose aria-pressed, motion is a radiogroup', aria.dialog === 'dialog' && aria.labelled && aria.x && aria.pressed === 'false' && aria.motion === 'radiogroup', aria);
    check('v7 a11y: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
  }

  // ===================================================================================================== reduced motion
  {
    const { ctx, page, errs } = await openTown(browser, town, { reduced: true });
    const a = await page.evaluate(() => ({ calm: document.body.classList.contains('calm'), life: VillageApp.life.enabled(), rm: VillageApp.rig.reduceMotion, pref: VillageApp.motion().pref, note: document.getElementById('motion-note').textContent }));
    const jump = await page.evaluate(async () => { const r = VillageApp.rig; VillageApp.select('hotel'); await new Promise((x) => setTimeout(x, 60)); return Math.hypot(r.s.x - r.t.x, r.s.z - r.t.z); });
    await page.evaluate(() => { document.getElementById('help').hidden = false; }); await page.click('#motion-seg [data-motion="full"]'); await page.waitForTimeout(150);
    const b = await page.evaluate(() => ({ calm: document.body.classList.contains('calm'), life: VillageApp.life.enabled(), saved: localStorage.getItem('village.motion'), checked: document.querySelector('#motion-seg [data-motion="full"]').getAttribute('aria-checked') }));
    await page.click('#motion-seg [data-motion="calm"]'); await gotoTown(page, town);
    const c = await page.evaluate(() => ({ calm: document.body.classList.contains('calm'), pref: VillageApp.motion().pref }));
    check('v7 motion: follows prefers-reduced-motion (calm: no traffic, the camera jumps instead of flying)', a.calm && !a.life && a.rm && a.pref === 'auto' && /device/.test(a.note) && jump < 0.01, { a, jump });
    check('v7 motion: Full / Calm override it and are remembered', !b.calm && b.life && b.saved === 'full' && b.checked === 'true' && c.calm && c.pref === 'calm', { b, c });
    check('v7 motion: no console errors', errs.length === 0, errs.slice(0, 4));
    await ctx.close();
  }
  return errsAll;
}

if (process.argv[1] && process.argv[1].endsWith('v7-test.mjs')) {
  let pw; for (const p of ['playwright-core', '/tmp/pw/node_modules/playwright-core']) { try { pw = require(p); break; } catch { /* next */ } }
  const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((x) => fs.existsSync(x));
  const browser = await pw.chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0, passes = 0; const check = (name, ok, info) => { if (!ok) fails++; else passes++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  ' + JSON.stringify(info).slice(0, 600))); };
  try { await runV7Tests(check, browser); } finally { await browser.close(); }
  console.log(fails ? `${fails} FAILED, ${passes} passed` : `all ${passes} v7 checks passed`); process.exit(fails ? 1 : 0);
}
