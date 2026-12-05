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


// v8: the Wording editor (overlay names / hide, stat labels, building stat labels, presets, Classic town, dirty list, Quests layer select).
async function wordingAdmin(check, ctx, srv) {
  const w = await ctx.newPage(); const errs = [];
  w.on('console', (m) => { if (m.type() === 'error' && !/401|Failed to load resource/.test(m.text())) errs.push(m.text()); }); w.on('pageerror', (e) => errs.push(e.message));
  w.on('dialog', (d) => d.accept());
  const openD = () => w.evaluate(() => document.querySelectorAll('details.wording').forEach((d) => { d.open = true; }));
  const diffText = async () => { await w.click('[data-tab="publish"]'); return w.evaluate(() => document.getElementById('diff').innerText); };
  try {
    await w.goto(srv.base + 'admin/?b=pizza'); await ready(w);
    await w.waitForFunction(() => VillageAdmin.S.user === 'todd', null, { timeout: 30000 }).catch(async () => { await w.click('#btn-signin'); await w.fill('#login-user', 'todd'); await w.fill('#login-pass', 'correct-horse-9'); await w.click('#login-go'); await w.waitForFunction(() => VillageAdmin.S.user === 'todd'); });
    await w.click('[data-tab="town"]'); await openD();
    const t0 = await w.evaluate(() => ({ preset: document.getElementById('th-preset').value, ph: document.getElementById('lbl-population').placeholder, ph2: document.getElementById('lbl-happiness').placeholder, ph3: document.getElementById('lbl-budget').placeholder, goal: !!document.getElementById('ed-economy').querySelector('input'), overlays: document.querySelectorAll('details.wording').length, trafficName: document.getElementById('th-traffic-label').placeholder }));
    check('admin[wording]: Town tab shows the Sales & Support wording with editable stat labels', t0.preset === 'sales-support' && t0.ph === 'Customers' && /satisfaction/i.test(t0.ph2) && /sales/i.test(t0.ph3) && t0.overlays === 11 && /delivery/i.test(t0.trafficName), t0);

    // rename an overlay + a stat label, hide an overlay
    await w.fill('#th-traffic-label', 'Late drops'); await w.dispatchEvent('#th-traffic-label', 'change');
    await w.fill('#lbl-population', 'Accounts'); await w.dispatchEvent('#lbl-population', 'change');
    await w.check('#th-tickets-hidden'); await w.waitForTimeout(200);
    const d1 = await w.evaluate(() => ({ th: VillageAdmin.S.draft.theme, lbl: VillageAdmin.S.draft.labels, sum: document.querySelector('#th-d-tickets summary').textContent }));
    check('admin[wording]: renaming an overlay, a stat label and hiding an overlay land in the draft', d1.th.layers.traffic.label === 'Late drops' && d1.lbl.population === 'Accounts' && d1.th.layers.tickets.hidden === true && /hidden/.test(d1.sum), d1);
    const diff1 = await diffText();
    check('admin[wording]: the publish diff lists the wording changes in plain words', /overlay “Late drops” edited/.test(diff1) && /Stat label population: — → Accounts/.test(diff1) && /overlay “[^”]+” edited/.test(diff1), diff1);

    // building tab: per-building stat fields follow the labels
    await w.click('[data-tab="town"]'); await openD(); await w.fill('#th-fields-residents', 'Accounts served'); await w.dispatchEvent('#th-fields-residents', 'change');
    await w.click('[data-tab="building"]'); await w.click('.bitem[data-id="pizza"]');
    const st = await w.evaluate(() => [...document.querySelectorAll('#ed-stats label, #ed-stats .field')].map((l) => l.textContent.trim()));
    check('admin[wording]: Building tab stat fields follow the labels (10 fields, renamed one shows)', st.length >= 10 && st.some((x) => /Accounts served/.test(x)) && st.some((x) => /open tickets|Tickets/i.test(x)), st);

    // quests layer select reads the themed overlay names
    await w.click('[data-tab="quests"]');
    const qs = await w.evaluate(() => { const o = []; document.querySelectorAll('#tab-quests select').forEach((s) => { const t = [...s.options].map((x) => x.textContent); if (t.includes('Late drops') || t.includes('Delivery delays') || t.includes('Traffic')) o.push(t); }); return o; });
    check('admin[wording]: the Quests layer select uses the overlay names (renamed one included, no "Traffic")', qs.length > 0 && qs.every((t) => t.includes('Late drops') && !t.includes('Traffic') && t.includes('Support tickets')), qs[0]);

    // switch to Classic town
    await w.click('[data-tab="town"]'); await w.selectOption('#th-preset', 'classic'); await w.waitForTimeout(300); await openD();
    const c1 = await w.evaluate(() => { const d = VillageAdmin.S.draft; return { preset: d.theme.preset, ph: document.getElementById('lbl-population').placeholder, ph3: document.getElementById('lbl-budget').placeholder, q: d.quests.map((q) => q.id).join(), over: JSON.stringify(d.theme.layers || {}), goal: d.economy.monthlyGoal, ecoInputs: document.getElementById('ed-economy').children.length, trafficName: document.getElementById('th-traffic-label').placeholder }; });
    check('admin[wording]: switching to Classic town restores the town words and quests', c1.preset === 'classic' && c1.ph === 'Population' && /budget/i.test(c1.ph3) && /traffic/i.test(c1.trafficName) && !/Late drops/.test(c1.over) && !/tickets/.test(c1.q) && /bank/.test(c1.q), c1);
    await w.click('[data-tab="building"]');
    const st2 = await w.evaluate(() => [...document.querySelectorAll('#ed-stats label, #ed-stats .field')].map((l) => l.textContent.trim()));
    check('admin[wording]: Classic building stat fields are the town ones (Residents, Property value)', st2.some((x) => /Residents/.test(x)) && st2.some((x) => /Property value/.test(x)) && !st2.some((x) => /Accounts served/.test(x)), st2);
    const diff2 = await diffText();
    check('admin[wording]: the diff mentions the preset switch', /Wording preset: sales-support → classic/.test(diff2), diff2);

    // built-in presets list in the Presets tab
    await w.click('[data-tab="presets"]');
    const bi = await w.evaluate(() => [...document.querySelectorAll('#presets-builtin li[data-builtin]')].map((l) => l.getAttribute('data-builtin') + ':' + l.textContent.replace(/\s+/g, ' ').trim()));
    check('admin[wording]: Presets tab lists the built-in Sales & Support and Classic town wording', bi.length === 2 && bi.some((x) => /^sales-support:.*Sales/.test(x)) && bi.some((x) => /^classic:.*Classic town/.test(x)), bi);
    await w.click('#presets-builtin li[data-builtin="sales-support"] [data-act="load wording"]'); await w.waitForTimeout(400);
    const c2 = await w.evaluate(() => { const d = VillageAdmin.S.draft; return { preset: d.theme.preset, q: d.quests.length, goal: d.economy.monthlyGoal }; });
    check('admin[wording]: "Load wording" brings Sales & Support back (quests and sales goal included)', c2.preset === 'sales-support' && c2.q === 12 && c2.goal === 500000, c2);
    await w.click('#presets-builtin li[data-builtin="classic"] [data-act="load wording"]'); await w.waitForTimeout(300);
    check('admin[wording]: "Load wording" for Classic town works too', await w.evaluate(() => VillageAdmin.S.draft.theme.preset === 'classic'));

    // undo steps back; the sparse override saved by publish passes the server
    await w.click('[data-tab="town"]'); await w.selectOption('#th-preset', 'sales-support'); await w.waitForTimeout(200); await openD();
    await w.fill('#th-traffic-label', 'Late drops'); await w.dispatchEvent('#th-traffic-label', 'change');
    await w.click('[data-tab="publish"]'); await w.fill('#pub-msg', 'Wording check'); await w.click('#pub-go'); await w.waitForSelector('#pub-status.ok', { timeout: 30000 });
    const saved = JSON.parse(fs.readFileSync(path.join(srv.site, 'data/city.json'), 'utf8'));
    check('admin[wording]: publish saves the wording (preset + sparse overrides, schema 3)', saved.schema === 3 && saved.theme.preset === 'sales-support' && saved.theme.layers.traffic.label === 'Late drops' && Object.keys(saved.theme.layers).length === 1 && !saved.labels.population, saved.theme);
    const pub = await ctx.newPage(); await pub.goto(srv.base); await pub.waitForFunction(() => window.VillageApp && VillageApp.frames() > 0, null, { timeout: 90000 });
    const ptxt = await pub.evaluate(() => ({ legend: Village.theme.current.layers.traffic.label, lbl: document.getElementById('lbl-pop') ? document.getElementById('lbl-pop').textContent : document.querySelector('.stat-label, #stats') && document.querySelector('.stat-label, #stats').textContent }));
    check('admin[wording]: the public page speaks the published wording', ptxt.legend === 'Late drops', ptxt); await pub.close();
    check('admin[wording]: no console errors', errs.length === 0, errs);
  } finally { await w.close(); }
}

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
    const sg = await fr.evaluate(() => { const r = VillageApp.recs.pizza, fg = Village.luma(r.accent) > 0.45 ? '#15151b' : '#ffffff', t = Village.signTex(r.sign, r.accent, fg); let used = false; VillageApp.scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map === t) used = true; }); }); return { sign: r.sign, used }; });
    check('admin[php]: v7 the sign follows the name live (uppercase, no rebuild)', sg.sign === 'SLICE HOUSE PIZZA & PASTA' && sg.used && (await p.evaluate(() => VillageAdmin.S.preview.n)) === loads0 && await p.evaluate(() => document.getElementById('ed-signmatch').checked && document.getElementById('ed-sign').disabled && document.getElementById('ed-sign').value === 'SLICE HOUSE PIZZA & PASTA'), sg);
    await p.uncheck('#ed-signmatch'); await p.fill('#ed-sign', 'Slice!'); await p.waitForTimeout(400);
    const sg2 = await fr.evaluate(() => VillageApp.recs.pizza.sign);
    check('admin[php]: v7 unticking "Sign matches business name" allows a custom sign', sg2 === 'SLICE!' && await p.evaluate(() => VillageAdmin.S.draft.buildings.pizza.signMatchesName === false && VillageAdmin.S.draft.buildings.pizza.sign === 'SLICE!'), sg2);
    await p.check('#ed-signmatch'); await p.waitForTimeout(400);
    check('admin[php]: v7 ticking it again puts the name back on the sign', (await fr.evaluate(() => VillageApp.recs.pizza.sign)) === 'SLICE HOUSE PIZZA & PASTA');
    const chrome = await fr.evaluate(() => ['#info', '#mapbox', '#sidebar', '#dock', '#statsbar', '#tour'].map((q) => { const e = document.querySelector(q); return e ? getComputedStyle(e).display : 'none'; }));
    check('admin[php]: v7 the admin preview hides the info card, minimap and other chrome', chrome.every((d) => d === 'none'), chrome);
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
    await p.click('.bitem[data-id="dental"]'); let n0 = await nNow(p); await p.selectOption('#ed-status', 'empty'); await rebuilt(p, n0);
    fr = previewFrame(p);
    check('admin[php]: v7 making a building an empty lot rebuilds the preview with a tidy lot + admin marker', await fr.evaluate(() => { let marker = false; VillageApp.scene.traverse((o) => { if (o.name === 'lot-marker-dental') marker = true; }); return !VillageApp.recs.dental && !!VillageApp.recs.pizza && VillageApp.lotsBuilt().includes('empty-dental') && marker; }));
    check('admin[php]: v7 the editor list marks it as an empty lot', await p.evaluate(() => /empty lot/i.test(document.querySelector('.bitem[data-id="dental"]').textContent)));
    check('admin[php]: preview keeps the edited name across a rebuild', (await fr.evaluate(() => VillageApp.recs.pizza.name)) === 'Slice House Pizza & Pasta');
    n0 = await nNow(p); await p.click('#btn-undo'); await rebuilt(p, n0);
    check('admin[php]: Undo brings the building back', await p.evaluate(() => VillageAdmin.S.draft.buildings.dental.status === 'active' && document.getElementById('ed-status').value === 'active') && await previewFrame(p).evaluate(() => !!VillageApp.recs.dental));
    n0 = await nNow(p); await p.selectOption('#ed-status', 'soon'); await rebuilt(p, n0);
    check('admin[php]: v7 "Coming soon" keeps the building in the preview, marked soon', await previewFrame(p).evaluate(() => VillageApp.recs.dental && VillageApp.course.status('dental') === 'soon'));
    n0 = await nNow(p); await p.click('#btn-undo'); await rebuilt(p, n0);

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

    await wordingAdmin(check, ctx, srv);

    // export / import / history restore
    const [ex] = await Promise.all([p.waitForEvent('download'), p.click('#exp-json')]);
    const exported = JSON.parse(fs.readFileSync(await ex.path(), 'utf8'));
    check('admin[php]: Export city.json downloads the draft', exported.buildings.pizza.name === 'Slice House Pizza & Pasta');
    exported.buildings.clinic.name = 'Imported Clinic'; const impF = path.join(TMP, 'import.json'); fs.writeFileSync(impF, JSON.stringify(exported));
    await p.setInputFiles('#imp-file', impF);
    const impOk = await p.waitForFunction(() => VillageAdmin.S.draft.buildings.clinic.name === 'Imported Clinic' && /Renamed .* → Imported Clinic/.test(document.getElementById('diff').textContent), null, { timeout: 10000 }).then(() => true, () => false);
    check('admin[php]: Import city.json loads it as unsaved changes', impOk);
    await p.click('#btn-undo'); await p.waitForTimeout(300);
    check('admin[php]: Undo reverses an import', await p.evaluate(() => VillageAdmin.S.draft.buildings.clinic.name !== 'Imported Clinic'));
    await p.waitForSelector('#hist li button');
    await p.evaluate(() => { const b = [...document.querySelectorAll('#hist li button')].pop(); b.click(); });
    await p.waitForFunction(() => VillageAdmin.S.draft.buildings.pizza.name !== 'Slice House Pizza & Pasta', null, { timeout: 20000 });
    const restored = JSON.parse(fs.readFileSync(path.join(srv.site, 'data/city.json'), 'utf8'));
    check('admin[php]: restoring the original revision republishes it', restored.buildings.pizza.name === 'Slice House Pizza' && restored.town.name === 'Maplewood');

    await v7Admin(check, p, srv);

    await p.click('#who'); await p.fill('#pw-current', 'correct-horse-9'); await p.fill('#pw-next', 'battery-staple-10'); await p.click('#pw-go');
    await p.waitForFunction(() => document.getElementById('signin').hidden, null, { timeout: 10000 }).catch(() => {});
    const pwOk = await p.evaluate(() => document.getElementById('signin').hidden);
    if (!pwOk) console.log('pw change error:', await p.evaluate(() => document.getElementById('signin').innerText.slice(0, 300)));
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
  const calls = []; let blobN = 0, runPolls = 0; const ghPresets = {};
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
    const pm = rp.match(/^\/contents\/data\/presets(?:\/([a-z0-9-]+)\.json)?$/);
    if (pm && !pm[1] && m === 'GET') return Object.keys(ghPresets).length ? json(200, Object.keys(ghPresets).map((k) => ({ name: k + '.json', path: 'data/presets/' + k + '.json', type: 'file' }))) : json(404, { message: 'Not Found' });
    if (pm && pm[1] && m === 'GET') return ghPresets[pm[1]] ? json(200, { sha: ghPresets[pm[1]].sha, content: ghPresets[pm[1]].content }) : json(404, { message: 'Not Found' });
    if (pm && pm[1] && m === 'PUT') { if (ghPresets[pm[1]] && body.sha !== ghPresets[pm[1]].sha) return json(409, { message: 'sha mismatch' }); ghPresets[pm[1]] = { sha: 'p' + (++blobN), content: body.content }; return json(201, { content: { sha: ghPresets[pm[1]].sha } }); }
    if (pm && pm[1] && m === 'DELETE') { delete ghPresets[pm[1]]; return json(200, {}); }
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
    await p.click('[data-tab="usage"]'); await p.waitForSelector('#usage-pages');
    check('admin[github]: v7 the Usage tab says counts come once it is hosted on your server', /available once the town is hosted on your server/.test(await p.evaluate(() => document.getElementById('usage-pages').textContent)));
    await p.click('[data-tab="presets"]'); await p.fill('#preset-name', 'Spring onboarding'); await p.click('#preset-save');
    await p.waitForSelector('#presets li[data-slug="spring-onboarding"]', { timeout: 10000 }).catch(() => {});
    const put = calls.find((c) => c.m === 'PUT' && /\/contents\/data\/presets\/spring-onboarding\.json/.test(c.path));
    check('admin[github]: v7 presets save to data/presets/<slug>.json in the repo', !!put && JSON.parse(Buffer.from(put.body.content, 'base64').toString()).city.buildings.pizza && await p.evaluate(() => !!document.querySelector('#presets li[data-slug="spring-onboarding"]')), put && put.path);
    p.once('dialog', (d) => d.accept()); await p.click('#presets li[data-slug="spring-onboarding"] button[data-act="delete"]');
    await p.waitForFunction(() => !document.querySelector('#presets li[data-slug="spring-onboarding"]'), null, { timeout: 10000 }).catch(() => {});
    check('admin[github]: v7 deleting a preset removes the file', !ghPresets['spring-onboarding'] && calls.some((c) => c.m === 'DELETE'));
    await p.click('[data-tab="building"]');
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

/** v7 admin: Course tab, SCORM export (browser + server), presets, Usage. Signed in, PHP files backend. */
async function v7Admin(check, p, srv) {
  p.on('dialog', (d) => d.accept());
  await p.click('[data-tab="course"]'); await p.waitForSelector('#course-summary');
  check('admin[php]: v7 Course tab opens with a plain-words summary', /module/i.test(await p.evaluate(() => document.getElementById('course-summary').textContent)));
  await p.fill('#course-title', 'Main Street onboarding'); await p.dispatchEvent('#course-title', 'change');
  await p.selectOption('#course-version', '2004'); await p.waitForTimeout(200);
  await p.uncheck('#course-all'); await p.waitForTimeout(200);
  for (const id of await p.evaluate(() => [...document.querySelectorAll('#course-mods input[data-id]')].map((i) => i.dataset.id))) if (!['cityhall', 'pizza', 'clinic'].includes(id)) await p.uncheck(`#course-mods input[data-id="${id}"]`);
  await p.selectOption('#course-rule', 'count'); await p.waitForTimeout(200); await p.fill('#course-count', '2'); await p.dispatchEvent('#course-count', 'change');
  await p.fill('#course-mastery', '80'); await p.dispatchEvent('#course-mastery', 'change');
  await p.uncheck('#course-free'); await p.waitForSelector('#course-path');
  const C = await p.evaluate(() => VillageAdmin.S.draft.course);
  check('admin[php]: v7 Course tab edits land in the draft (version, required, N of M, mastery, path)', C.title === 'Main Street onboarding' && C.scormVersion === '2004' && C.required.slice().sort().join() === 'cityhall,clinic,pizza' && C.rule === 'count' && C.count === 2 && C.masteryScore === 80 && C.freeRoam === false && (C.order || []).length === 3, C);
  const pathNames = await p.evaluate(() => [...document.querySelectorAll('#course-path li b')].map((b) => b.textContent));
  await p.click('#course-path li:nth-child(1) button[aria-label^="Move"][aria-label$="later"]'); await p.waitForTimeout(200);
  const order2 = await p.evaluate(() => VillageAdmin.S.draft.course.order);
  check('admin[php]: v7 learning path reorders with the arrows', pathNames.length === 3 && order2[1] === (C.order || [])[0], { pathNames, order2 });
  await p.click('[data-tab="publish"]');
  check('admin[php]: v7 the publish diff lists course changes', /course/i.test(await p.evaluate(() => document.getElementById('diff').innerText)));
  await p.click('[data-tab="course"]');
  // browser-built package
  let [dl] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.click('#scorm-export')]);
  let buf = fs.readFileSync(await dl.path());
  const last = await p.evaluate(() => window.VillageAdmin.lastScorm && { files: VillageAdmin.lastScorm.files, man: VillageAdmin.lastScorm.manifest });
  check('admin[php]: v7 "Export SCORM package" downloads a zip built in the browser (2004 manifest, three.js bundled)', buf.subarray(0, 2).toString() === 'PK' && /scorm2004\.zip$/.test(dl.suggestedFilename()) && last && /2004 4th Edition/.test(last.man) && last.files.includes('vendor/three/build/three.module.js') && !last.files.some((f) => /^(admin|api|storage|tools)\//.test(f)), { name: dl.suggestedFilename(), n: last && last.files.length });
  check('admin[php]: v7 the export status says it is ready', /SCORM package ready/.test(await p.evaluate(() => document.getElementById('scorm-status').textContent)));
  // server-built package (vendor off: no outbound network needed)
  await p.uncheck('#scorm-vendor');
  [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#scorm-server')]);
  buf = fs.readFileSync(await dl.path());
  check('admin[php]: v7 "Build on the server" downloads the zip from api/scorm.php', buf.subarray(0, 2).toString() === 'PK' && buf.length > 20000, { bytes: buf.length });
  // presets
  await p.click('[data-tab="presets"]'); await p.fill('#preset-name', 'Spring onboarding'); await p.click('#preset-save');
  await p.waitForSelector('#presets li[data-slug="spring-onboarding"]', { timeout: 10000 }).catch(() => {});
  check('admin[php]: v7 save the draft as a preset', await p.evaluate(() => !!document.querySelector('#presets li[data-slug="spring-onboarding"]')) && fs.existsSync(path.join(srv.site, 'storage/presets/spring-onboarding.json')));
  await p.click('#presets li[data-slug="spring-onboarding"] button[data-act="duplicate"]');
  await p.waitForFunction(() => document.querySelectorAll('#presets li[data-slug]').length === 2, null, { timeout: 10000 }).catch(() => {});
  check('admin[php]: v7 duplicate a preset', await p.evaluate(() => document.querySelectorAll('#presets li[data-slug]').length === 2));
  const [pex] = await Promise.all([p.waitForEvent('download'), p.click('#presets li[data-slug="spring-onboarding"] button[data-act="export"]')]);
  const pj = JSON.parse(fs.readFileSync(await pex.path(), 'utf8'));
  check('admin[php]: v7 export a preset as JSON', pj.type === 'village-preset' && pj.name === 'Spring onboarding' && pj.city.course.scormVersion === '2004');
  await p.evaluate(() => { VillageAdmin.S.draft.course.title = 'Something else'; });
  await p.click('#presets li[data-slug="spring-onboarding"] button[data-act="load"]');
  await p.waitForFunction(() => VillageAdmin.S.draft.course && VillageAdmin.S.draft.course.title === 'Main Street onboarding', null, { timeout: 10000 }).catch(() => {});
  check('admin[php]: v7 load a preset into the draft (unsaved until publish)', await p.evaluate(() => VillageAdmin.S.draft.course.title === 'Main Street onboarding' && VillageAdmin.S.draft.course.rule === 'count'));
  pj.name = 'Imported preset'; const pf = path.join(TMP, 'preset.json'); fs.writeFileSync(pf, JSON.stringify(pj));
  await p.setInputFiles('#preset-file', pf);
  await p.waitForSelector('#presets li[data-slug="imported-preset"]', { timeout: 10000 }).catch(() => {});
  check('admin[php]: v7 import a preset JSON file', await p.evaluate(() => !!document.querySelector('#presets li[data-slug="imported-preset"]')));
  await p.click('#presets li[data-slug="imported-preset"] button[data-act="delete"]');
  await p.waitForFunction(() => !document.querySelector('#presets li[data-slug="imported-preset"]'), null, { timeout: 10000 }).catch(() => {});
  check('admin[php]: v7 delete a preset', await p.evaluate(() => !document.querySelector('#presets li[data-slug="imported-preset"]')) && !fs.existsSync(path.join(srv.site, 'storage/presets/imported-preset.json')));
  // usage: write two visits straight into the store, then read them back through the tab
  const day = new Date().toISOString().slice(0, 10), at = new Date().toISOString().slice(0, 19) + 'Z';
  fs.mkdirSync(path.join(srv.site, 'storage/events'), { recursive: true });
  fs.writeFileSync(path.join(srv.site, 'storage/events', day + '.jsonl'), [['s1', 'visit', 'pizza', null], ['s1', 'scenario_start', 'pizza', null], ['s1', 'module_complete', 'pizza', 90], ['s2', 'visit', 'pizza', null], ['s2', 'visit', 'clinic', null]].map(([sid, kind, building, score]) => JSON.stringify({ day, at, sid: sid.padEnd(16, '0'), kind, building, score, learner: null })).join('\n') + '\n');
  await p.click('[data-tab="usage"]'); await p.waitForSelector('#usage-table', { timeout: 10000 }).catch(() => {});
  const u = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#usage-table tbody tr')].map((r) => [...r.children].map((c) => c.textContent)), funnel: [...document.querySelectorAll('#usage-funnel li')].map((l) => l.textContent), from: (document.getElementById('usage-from') || {}).value, on: document.getElementById('usage-on').checked }));
  const pz = u.rows.find((r) => /Pizza/.test(r[0]));
  check('admin[php]: v7 Usage tab shows per-building counts, the funnel and a date range', pz && pz[1] === '2' && pz[2] === '1' && pz[3] === '1' && pz[4] === '90%' && u.funnel.length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(u.from || ''), u);
  await p.check('#usage-on');
  check('admin[php]: v7 "Count visits" is opt-in and lands in the draft', !u.on && await p.evaluate(() => VillageAdmin.S.draft.analytics.enabled === true));
  await p.click('#usage-clear'); await p.waitForTimeout(800);
  check('admin[php]: v7 "Clear all usage data" empties it', await p.evaluate(() => !document.querySelector('#usage-table')));
  await p.click('[data-tab="building"]');
}

export async function runAdminTests(check, browser) {
  if (hasPhp()) await phpAdmin(check, browser); else console.log('(php-cli not found: PHP admin tests skipped)');
  await githubAdmin(check, browser);
}

if (process.argv[1] && process.argv[1].endsWith('admin-test.mjs')) {
  const require = createRequire(import.meta.url); let pw; for (const x of [process.env.PLAYWRIGHT, 'playwright-core', '/tmp/pw/node_modules/playwright-core'].filter(Boolean)) { try { pw = require(x); break; } catch { /* next */ } }
  const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((x) => fs.existsSync(x));
  const browser = await pw.chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0; const check = (name, ok, info) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  ' + JSON.stringify(info).slice(0, 400))); };
  try { await runAdminTests(check, browser); } finally { await browser.close(); }
  console.log(fails ? `${fails} FAILED` : 'all admin checks passed'); process.exit(fails ? 1 : 0);
}
