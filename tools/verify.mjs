// Headless end-to-end check: loads index.html from file:// and exercises the camera modes, picking, the data-overlay layers,
// free isometric orbit, day/night + weather, the living town (and that it truly stops), progress/quests/minimap/photo/sound.
// Prints PASS/FAIL per check, writes screenshots to a scratch folder (NOT part of the deliverable) and exits 1 on any failure.
// Usage: node tools/verify.mjs [--glb]   (needs playwright-core + a Chrome/Chromium; see README)
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
let pw; for (const p of ['playwright-core', '/tmp/pw/node_modules/playwright-core']) { try { pw = require(p); break; } catch {} }
if (!pw) throw new Error('playwright-core not found: npm i playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/village-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
const page = await ctx.newPage(); await page.addInitScript(() => { window.__villageNoAutoPause = true; }); // SwiftShader is slow; don't let the weak-GPU safety net pause Life mid-test
const errors = []; page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); }); page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
let fails = 0; const check = (name, ok, extra) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); };
const ev = (f, a) => page.evaluate(f, a);
const load = async () => { await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 1, null, { timeout: 90000 }); await page.waitForTimeout(1500); };
const settle = (ms = 700) => page.waitForTimeout(ms);
const shot = async (n) => { await settle(900); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
const snap = () => ev(() => { const r = window.VillageApp.rig; return { x: r.t.x, z: r.t.z, zoom: r.t.zoom, az: r.t.az, sAz: r.s.az, el: r.s.el, mode: r.mode }; });

await load();
check('no sleeping bug: app booted', await ev(() => !!window.VillageApp.overlays && !!window.VillageApp.env && !!window.VillageApp.life && !!window.VillageApp.progress));
await ev(() => { document.getElementById('sidebar').classList.remove('open'); document.body.classList.remove('side-open'); window.VillageApp.rig.resize(); window.VillageApp.rig.home(true); });

// ---------------------------------------------------------------- base interaction (v1/v2 behaviour)
await shot('01-iso');
await page.click('#btn-top'); check('top-down: rotate buttons disabled', await ev(() => document.getElementById('btn-rotl').disabled && document.getElementById('btn-rotr').disabled)); await shot('02-top');
let a0 = await snap(); await page.keyboard.press('e'); await settle(300); let a1 = await snap(); check('top-down: Q/E rotation ignored', Math.abs(a1.az - a0.az) < 1e-6);
await page.mouse.move(700, 500); await page.mouse.down({ button: 'right' }); await page.mouse.move(520, 500, { steps: 6 }); await page.mouse.up({ button: 'right' }); a1 = await snap();
check('top-down: right-drag does not rotate', Math.abs(a1.az - a0.az) < 1e-6);
await page.keyboard.press('v'); await settle(400); await ev(() => { const A = window.VillageApp; for (let i = 0; i < 160; i++) A.rig.update(0.05); A.rig.apply(); A.wake(); }); await settle(900);
const p = await ev(() => window.VillageApp.screenPos('hotel'));
await page.mouse.move(p[0], p[1]); await settle(200); await page.mouse.move(p[0] + 2, p[1] + 2); await settle(400);
check('hover picks the hotel', (await ev(() => window.VillageApp.hoverId())) === 'hotel');
const tip = await ev(() => { const t = document.getElementById('tip'); return { hidden: t.hidden, text: t.textContent }; });
check('hover card shows name, category and stats', !tip.hidden && /Grand Meridian Hotel/.test(tip.text) && /Hospitality/.test(tip.text) && /happiness/.test(tip.text), tip.text);
await shot('04-hover-card');
await page.mouse.click(p[0] + 2, p[1] + 2); await settle(300);
check('click selects the hotel', (await ev(() => window.VillageApp.selectedId())) === 'hotel');
check('info panel shows simulated stats', (await ev(() => document.querySelectorAll('#info-stats .st').length)) >= 4);
await page.click('#btn-sidebar'); await settle(300); await page.click('.chip[data-key="food"]'); check('sidebar filter works', (await page.locator('.item').count()) > 0); await page.click('.chip[data-key="all"]'); await page.click('#btn-sidebar'); await settle(300);
await ev(() => { window.VillageApp.select(null); window.VillageApp.rig.home(true); });

// ---------------------------------------------------------------- free isometric orbit
await settle(600); a0 = await snap();
await page.mouse.move(700, 500); await page.mouse.down({ button: 'right' }); await page.mouse.move(560, 505, { steps: 8 }); await page.mouse.up({ button: 'right' }); await settle(300); a1 = await snap();
check('iso: right-drag orbits the azimuth continuously', Math.abs(a1.az - a0.az) > 0.3 , { dAz: +(a1.az - a0.az).toFixed(3) });
check('iso: orbit keeps the isometric elevation (orthographic)', Math.abs(a1.el - a0.el) < 1e-9 && (await ev(() => window.VillageApp.rig.camera.isOrthographicCamera)), { el: +a1.el.toFixed(4) });
check('iso: ground point under the view centre stays put while orbiting', Math.hypot(a1.x - a0.x, a1.z - a0.z) < 80, { dx: +(a1.x - a0.x).toFixed(1), dz: +(a1.z - a0.z).toFixed(1) });
await shot('10-orbit');
a0 = await snap(); await page.keyboard.down('Shift'); await page.mouse.move(700, 500); await page.mouse.down(); await page.mouse.move(790, 500, { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Shift'); await settle(200); a1 = await snap();
check('iso: Shift + left-drag also orbits', Math.abs(a1.az - a0.az) > 0.2);
a0 = await snap(); await page.mouse.move(700, 500); await page.mouse.down(); await page.mouse.move(640, 470, { steps: 6 }); await page.mouse.up(); a1 = await snap();
check('iso: plain left-drag still pans (no rotation)', Math.abs(a1.az - a0.az) < 1e-6 && Math.hypot(a1.x - a0.x, a1.z - a0.z) > 3);
await page.keyboard.press('e'); await settle(2200); a1 = await snap(); const q = Math.PI / 2, off = ((a1.sAz + Math.PI / 4) % q + q) % q;
check('snap-rotate preset eases to the next diagonal', Math.min(off, q - off) < 0.02, { az: +a1.sAz.toFixed(3) });
await page.click('#compass'); await settle(2200); a1 = await snap(); check('compass click resets the azimuth', Math.abs(a1.sAz - -Math.PI / 4) < 0.02 || Math.abs(Math.abs(a1.sAz + Math.PI / 4) % (Math.PI * 2) - Math.PI * 2) < 0.02, +a1.sAz.toFixed(3));
const wb = await snap(); await page.mouse.move(720, 430); await page.mouse.wheel(0, -500); await settle(900); check('wheel zoom still works', (await snap()).zoom > wb.zoom);
// labels follow the camera while orbiting
await page.keyboard.press('l'); await ev(() => window.VillageApp.rig.orbit(0.9)); await settle(500);
check('labels still render after orbit', await ev(() => [...document.querySelectorAll('#labels .lbl')].some((e) => e.style.display === 'block'))); await page.keyboard.press('l');
await ev(() => window.VillageApp.rig.home(true));

// ---------------------------------------------------------------- data overlays
const ids = ['power', 'water', 'sewer', 'population', 'value', 'happiness', 'traffic', 'zoning'];
await page.keyboard.press('g'); check('G opens the layers panel', await ev(() => !document.getElementById('layers').hidden));
check('panel lists all 8 layers', (await page.locator('#layers .lrow').count()) === 8);
for (let i = 0; i < ids.length; i++) { await page.keyboard.press(String(i + 1)); }
await settle(1500);
check('all 8 layers can be stacked', await ev(() => window.VillageApp.overlays.active().length === 8), await ev(() => window.VillageApp.overlays.active()));
check('legend shows one section per active layer', (await page.locator('#legend section').count()) === 8);
check('base town dims while a layer is on', await ev(() => window.VillageApp.overlays.dim() > 0.3), await ev(() => window.VillageApp.overlays.dim()));
const wc = await ev(() => { const A = window.VillageApp; A.rig.home(true); for (let i = 0; i < 120; i++) A.rig.update(0.05); A.rig.apply(); A.render(); return A.perf().drawCalls; });
check('all layers on: draw calls inside budget (<= 200)', wc <= 200, wc);
await shot('11-all-layers');
for (let i = 0; i < ids.length; i++) await page.keyboard.press(String(i + 1));
await settle(800); check('toggling every layer off restores the base town', await ev(() => window.VillageApp.overlays.active().length === 0 && window.VillageApp.overlays.dim() < 0.05));
for (const l of ids) { await ev((l) => { const O = window.VillageApp.overlays; O.clear(); O.set(l, true); }, l); await settle(500); await ev(() => window.VillageApp.render()); }
await ev(() => window.VillageApp.overlays.clear());
await page.keyboard.press('Escape');

// ---------------------------------------------------------------- render-on-demand + the living town
await ev(() => { window.VillageApp.setLife(false); window.VillageApp.env.setCycle(false); }); await settle(3200);
let f0 = await ev(() => window.VillageApp.frames()); await settle(1500); let f1 = await ev(() => window.VillageApp.frames());
check('Life paused, no layers: 0 frames while idle (render-on-demand)', f1 - f0 === 0, f1 - f0);
await ev(() => window.VillageApp.overlays.set('traffic', true)); await settle(1500); f0 = await ev(() => window.VillageApp.frames()); await settle(1500); f1 = await ev(() => window.VillageApp.frames());
check('Traffic layer on: animation renders continuously', f1 - f0 > 3, f1 - f0);
await ev(() => window.VillageApp.overlays.clear()); await settle(2500); f0 = await ev(() => window.VillageApp.frames()); await settle(1500); f1 = await ev(() => window.VillageApp.frames());
check('Traffic layer off again: loop goes back to sleep', f1 - f0 === 0, f1 - f0);
await ev(() => window.VillageApp.setLife(true)); await settle(2000); f0 = await ev(() => window.VillageApp.frames()); await settle(1500); f1 = await ev(() => window.VillageApp.frames());
check('Life on: town animates (frames advance)', f1 - f0 > 3, f1 - f0);
const c0 = await ev(() => 1); await ev(() => window.VillageApp.setLife(false)); await settle(2500); f0 = await ev(() => window.VillageApp.frames()); await settle(1200); f1 = await ev(() => window.VillageApp.frames());
check('pausing Life stops the loop completely', f1 - f0 === 0, f1 - f0);
await ev(() => { document.activeElement && document.activeElement.blur(); window.VillageApp.setLife(false); }); await page.keyboard.press('Space'); await settle(600); check('Space toggles the living town', await ev(() => window.VillageApp.life.enabled())); await page.keyboard.press('Space'); await settle(300);
check('Life counts: cars + walkers instanced', await ev(() => { const c = window.VillageApp.life.counts(); return c.cars > 20 && c.walkers > 20; }), await ev(() => window.VillageApp.life.counts()));
// fast mode: still works, animation throttled
await ev(() => window.VillageApp.setLife(true)); await page.keyboard.press('p'); await settle(1500); check('Fast mode on', await ev(() => window.VillageApp.perf().fast));
await ev(() => window.VillageApp.hud.setLifeBtn()); await page.keyboard.press('p'); await ev(() => window.VillageApp.setLife(false)); await settle(600);

// ---------------------------------------------------------------- day / night + weather
const live = await ev(() => { const A = window.VillageApp, s = A.env.state(), d = new Date(); return { live: s.live, h: s.hour, now: d.getHours() + d.getMinutes() / 60 }; });
check('sky follows the browser clock by default (live)', live.live && Math.abs(live.h - live.now) < 0.1, live);
await ev(() => window.VillageApp.env.setHour(13)); const day = await ev(() => ({ n: window.VillageApp.env.U.uNight.value, i: window.VillageApp.scene.children.find((c) => c.isDirectionalLight).intensity }));
await ev(() => window.VillageApp.env.setHour(23)); const night = await ev(() => ({ n: window.VillageApp.env.U.uNight.value, i: window.VillageApp.scene.children.find((c) => c.isDirectionalLight).intensity, st: window.VillageApp.env.state() }));
check('night: windows lit, sun gone', day.n < 0.05 && night.n > 0.95 && night.i < day.i * 0.3, { day, night: { n: night.n, i: night.i } });
check('night: traffic and walkers thin out', await ev(() => { const E = window.VillageApp.env; E.setHour(13); const d = E.activity(), dw = E.walkers(); E.setHour(23); return E.activity() < d * 0.4 && E.walkers() < dw * 0.3; }));
await shot('12-night');
await page.click('#st-time'); check('clock chip opens the sky panel', await ev(() => !document.getElementById('sky').hidden));
await ev(() => { const r = document.getElementById('sk-range'); r.value = 6.5; r.dispatchEvent(new Event('input', { bubbles: true })); }); check('slider overrides the time', Math.abs((await ev(() => window.VillageApp.env.state().hour)) - 6.5) < 0.01);
await page.click('#sk-live'); check('Live button returns to real time', await ev(() => window.VillageApp.env.state().live));
for (const w of ['rain', 'snow', 'fog']) { await page.click(`.wchip[data-w="${w}"]`); await ev(() => { const E = window.VillageApp.env; for (let i = 0; i < 400; i++) E.tick(performance.now() + i * 100, 0.1); window.VillageApp.render(); }); await shot('13-' + w);
  check('weather: ' + w, await ev((w) => { const s = window.VillageApp.env.state(); return s.weather === w && (w === 'rain' ? s.rain > 0.95 : w === 'snow' ? s.snow > 0.9 && s.snowfall > 0.95 : s.fog > 0.9); }, w)); }
await ev(() => window.VillageApp.hud.openPop('sky', false)); await page.keyboard.press('n'); check('N opens sky panel', await ev(() => !document.getElementById('sky').hidden)); await page.keyboard.press('Escape');
await ev(() => { window.VillageApp.env.setWeather('clear'); window.VillageApp.env.setLive(true); });

// ---------------------------------------------------------------- stats bar
const sb = await ev(() => ({ pop: document.querySelector('#st-pop b').textContent, happy: document.querySelector('#st-happy b').textContent, budget: document.querySelector('#st-budget b').textContent, date: document.getElementById('st-date').textContent, clock: document.getElementById('st-clock').textContent }));
check('stats bar shows population, happiness, budget, date', /\d/.test(sb.pop) && /%/.test(sb.happy) && /\$/.test(sb.budget) && sb.date.length > 3 && /M/.test(sb.clock), sb);
check('population equals the overlay simulation', await ev(() => { const s = window.Village.overlayData.simulate(); let n = 0; for (const k in s.buildings) n += s.buildings[k].residents; return window.Village.townStats(window.VillageApp.progress).population === n; }));

// ---------------------------------------------------------------- progress, quests, mini-map
await ev(() => { window.VillageApp.progress.reset(); window.VillageApp.rig.home(true); }); await settle(500);
check('starts with nothing visited', (await ev(() => window.VillageApp.progress.count())) === 0 && /0 \/ \d+/.test(await ev(() => document.getElementById('st-explored').textContent)));
check('quest banner shows "Find the bank"', await ev(() => !document.getElementById('quest').hidden && /Find the bank/.test(document.getElementById('q-title').textContent)));
const bp = await ev(() => window.VillageApp.screenPos('credit-union')); await page.mouse.click(bp[0], bp[1]); await settle(1200);
check('clicking a building marks it visited (+1 and a toast)', (await ev(() => window.VillageApp.progress.count())) === 1 && (await page.locator('.toast').count()) >= 1);
check('"Find the bank" completes when the credit union is visited', await ev(() => !!window.VillageApp.progress.store().quests.bank));
check('next quest becomes active', await ev(() => /Meet three locals/.test(document.getElementById('q-title').textContent)));
await shot('14-visited');
await ev(() => { window.VillageApp.select('cityhall'); window.VillageApp.select('pizza'); }); await settle(400);
check('progress persists to localStorage', await ev(() => JSON.parse(localStorage.getItem('village.progress.v1')).visited['pizza'] > 0));
await load(); check('progress survives a reload', (await ev(() => window.VillageApp.progress.count())) === 3, await ev(() => window.VillageApp.progress.count()));
check('SCORM-style snapshot export', await ev(() => { const s = window.VillageApp.progress.export(); return s.version === 1 && s.visited.length === 3 && s.percent >= 8; }));
const hook = await ev(() => new Promise((res) => { window.VillageHooks = { onVisit: (d) => res(d) }; window.VillageApp.select('gym'); setTimeout(() => res(null), 500); }));
check('VillageHooks.onVisit fires', !!hook && hook.id === 'gym', hook);
await ev(() => { document.getElementById('sidebar').classList.remove('open'); document.body.classList.remove('side-open'); window.VillageApp.rig.resize(); window.VillageApp.rig.home(true); window.VillageApp.select(null); }); await settle(800);
await ev(() => { window.VillageApp.env.setHour(13); window.VillageApp.env.setWeather('clear'); });
await page.click('#btn-quests'); check('quests panel opens', await ev(() => !document.getElementById('quests').hidden && document.querySelectorAll('#quests .qrow').length >= 6));
await page.click('#quests .pf .ghost'); await page.click('#quests .pf .ghost'); await settle(300);
check('reset progress (two-step) clears everything', (await ev(() => window.VillageApp.progress.count())) === 0 && (await ev(() => Object.keys(window.VillageApp.progress.store().quests).length)) === 0);
await page.keyboard.press('Escape');
const before = await snap(); const mm = await page.locator('#minimap').boundingBox(); await page.mouse.click(mm.x + mm.width * 0.3, mm.y + mm.height * 0.75); await settle(1500); const after = await snap();
check('mini-map click jumps the camera', Math.hypot(after.x - before.x, after.z - before.z) > 20, { before: [before.x, before.z].map((v) => +v.toFixed(0)), after: [after.x, after.z].map((v) => +v.toFixed(0)) });
await ev(() => window.VillageApp.rig.home(true));
check('quest waypoint is visible for the active visit quest', await ev(() => window.VillageApp.quests.animated()));

// ---------------------------------------------------------------- photo mode + sound
await page.keyboard.press('o'); await settle(500);
check('photo mode hides the UI and turns tilt-shift on', await ev(() => document.body.classList.contains('photo') && getComputedStyle(document.getElementById('topbar')).display === 'none' && document.getElementById('btn-tilt').classList.contains('on')));
await shot('15-photo'); await page.keyboard.press('Escape'); await settle(500);
check('Esc leaves photo mode and restores tilt', await ev(() => !document.body.classList.contains('photo') && !document.getElementById('btn-tilt').classList.contains('on')));
check('photo quest tracked', await ev(() => !!window.VillageApp.progress.store().quests.snapshot));
check('sound is armed (waits for the first click)', (await ev(() => window.VillageApp.sound.status())) === 'armed' || (await ev(() => window.VillageApp.sound.status())) === 'on');
await page.mouse.click(700, 300); await settle(500); const s1 = await ev(() => window.VillageApp.sound.status()); check('first click starts the ambience', s1 === 'on' || s1 === 'unavailable', s1);
await page.keyboard.press('m'); await settle(200); check('M toggles mute', (await ev(() => window.VillageApp.sound.status())) === 'muted' || s1 === 'unavailable'); await page.keyboard.press('m');

// ---------------------------------------------------------------- v4: iPhone 14 layout + touch gestures
{
  await page.close();
  const iPhone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' };
  const mctx = await browser.newContext(iPhone);
  const mpage = await mctx.newPage();
  mpage.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push('mobile ' + m.type() + ': ' + m.text()); });
  mpage.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
  await mpage.addInitScript(() => { try { localStorage.setItem('village.hint4', '1'); localStorage.setItem('village.orbitLock', '0'); } catch (e) {} window.__villageNoAutoPause = true; });
  await mpage.goto('file://' + path.join(ROOT, 'index.html'));
  await mpage.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 1, null, { timeout: 90000 });
  await mpage.waitForTimeout(1800);
  const mev = (f, a) => mpage.evaluate(f, a);
  const msnap = () => mev(() => { const r = window.VillageApp.rig; return { x: r.s.x, z: r.s.z, zoom: r.s.zoom, az: r.s.az, el: r.s.el, mode: r.mode, lock: r.orbitLocked }; });
  await mev(() => { const h = document.getElementById('hint'); if (h) { h.hidden = true; h.classList.remove('show'); } window.VillageApp.setLife(false); window.VillageApp.overlays.clear(); window.VillageApp.rig.home(true); });
  check('mobile: phone breakpoint is active', await mev(() => window.Village.phone() && document.body.classList.contains('phone')));
  check('mobile: version string is 4', await mev(() => window.VILLAGE_VERSION === '4'));
  const lay = await mev(() => {
    const issues = [];
    for (const sel of ['#topbar', '#stats-pill', '#quest', '#dock', '#mapbox', '#btn-more', '#compass']) {
      const e = document.querySelector(sel); if (!e || e.hidden || getComputedStyle(e).display === 'none') continue;
      const r = e.getBoundingClientRect();
      if (r.right > innerWidth + 1.5 || r.left < -1.5 || r.bottom > innerHeight + 1.5) issues.push({ sel, why: 'overflow', r: [r.left, r.top, r.right, r.bottom].map((n) => +n.toFixed(1)) });
      if (e.scrollWidth > e.clientWidth + 3) issues.push({ sel, why: 'text-overflow', sw: e.scrollWidth, cw: e.clientWidth, text: (e.innerText || '').replace(/\s+/g, ' ').slice(0, 80) });
    }
    const body = document.querySelector('#quest .q-body');
    const qW = body ? body.getBoundingClientRect().width : 0;
    const map = document.getElementById('mapbox').getBoundingClientRect(), q = document.getElementById('quest').getBoundingClientRect();
    const overlap = !document.getElementById('quest').hidden && !(map.bottom <= q.top + 2 || map.top >= q.bottom - 2 || map.right <= q.left + 2 || map.left >= q.right - 2);
    const pill = (document.getElementById('stats-pill').innerText || '').replace(/\s+/g, ' ');
    return { issues, qW, overlap, pill, statsbarShown: getComputedStyle(document.getElementById('statsbar')).display !== 'none' };
  });
  check('mobile: no overflow or run-together labels', lay.issues.length === 0, lay.issues);
  check('mobile: stats are a compact pill (full bar hidden)', lay.statsbarShown === false && /234/.test(lay.pill) && /61%/.test(lay.pill), lay.pill);
  check('mobile: quest body is full-width (not one-word-per-line)', lay.qW > 180, { qW: lay.qW });
  check('mobile: mini-map is collapsed and does not cover the quest', await mev(() => !document.body.classList.contains('map-open')) && !lay.overlap, { overlap: lay.overlap });
  await mpage.screenshot({ path: path.join(SHOTS, '16-iphone-portrait.png') });
  // stats expand
  await mpage.click('#stats-pill'); await mpage.waitForTimeout(300);
  check('mobile: tapping the pill expands the stats card', await mev(() => document.body.classList.contains('stats-open') && getComputedStyle(document.getElementById('statsbar')).display !== 'none'));
  await mpage.click('#stats-pill');
  // more menu + orbit lock live in it
  await mpage.click('#btn-more'); await mpage.waitForTimeout(200);
  check('mobile: more menu opens', await mev(() => document.body.classList.contains('more-open')));
  check('mobile: rotate/home live in the more tray', await mev(() => { const r = document.getElementById('btn-home').getBoundingClientRect(); return r.width > 0 && r.height >= 44; }));
  await mev(() => { document.body.classList.remove('more-open'); Village.syncScrim(); });
  // quest dismiss
  await mpage.click('#q-close'); await mpage.waitForTimeout(200);
  check('mobile: quest sheet is dismissible', await mev(() => document.getElementById('quest').hidden));
  // sheets
  await mpage.click('#btn-sky'); await mpage.waitForTimeout(300);
  check('mobile: Sky opens as a bottom sheet', await mev(() => !document.getElementById('sky').hidden && document.getElementById('sky').getBoundingClientRect().bottom >= innerHeight - 2));
  await mev(() => VillageApp.hud.closeAll());
  // ----- touch gestures via CDP Input.dispatchTouchEvent
  const cdp = await mctx.newCDPSession(mpage);
  const touches = async (type, pts) => {
    const touchPoints = pts.map((p, i) => ({ x: p[0], y: p[1], radiusX: 6, radiusY: 6, force: 0.5, id: i }));
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : touchPoints });
  };
  const pinch = async (cx, cy, d0, d1, steps, rotate) => {
    const pair = (d, ang) => ([[cx + Math.cos(ang) * d / 2, cy + Math.sin(ang) * d / 2], [cx - Math.cos(ang) * d / 2, cy - Math.sin(ang) * d / 2]]);
    await touches('touchStart', pair(d0, 0));
    for (let i = 1; i <= steps; i++) { const t = i / steps; await touches('touchMove', pair(d0 + (d1 - d0) * t, rotate * t)); await mpage.waitForTimeout(18); }
    await touches('touchEnd', []); await mpage.waitForTimeout(180);
  };
  const drag = async (x, y, dx, dy, steps) => {
    await touches('touchStart', [[x, y]]);
    for (let i = 1; i <= steps; i++) { await touches('touchMove', [[x + dx * i / steps, y + dy * i / steps]]); await mpage.waitForTimeout(16); }
    await touches('touchEnd', []); await mpage.waitForTimeout(180);
  };
  await mev(() => VillageApp.rig.home(true));
  let a0 = await msnap(); await drag(200, 420, 80, 40, 10); let a1 = await msnap();
  check('mobile: one-finger drag pans (no orbit)', Math.abs(a1.az - a0.az) < 1e-6 && Math.hypot(a1.x - a0.x, a1.z - a0.z) > 2, { dAz: a1.az - a0.az, d: +Math.hypot(a1.x - a0.x, a1.z - a0.z).toFixed(1) });
  await mev(() => VillageApp.rig.home(true)); a0 = await msnap(); await pinch(195, 430, 80, 180, 16, 0); a1 = await msnap();
  check('mobile: pinch zooms about the midpoint, does not orbit', a1.zoom > a0.zoom * 1.15 && Math.abs(a1.az - a0.az) < 0.05, { z0: +a0.zoom.toFixed(3), z1: +a1.zoom.toFixed(3), dAz: +(a1.az - a0.az).toFixed(3) });
  await mev(() => VillageApp.rig.home(true)); a0 = await msnap(); await pinch(195, 430, 140, 140, 20, 28 * Math.PI / 180); a1 = await msnap();
  check('mobile: two-finger twist (>15°, stable distance) orbits', Math.abs(a1.az - a0.az) > 0.15 && Math.abs(a1.zoom - a0.zoom) / a0.zoom < 0.08, { dAz: +(a1.az - a0.az).toFixed(3) });
  await mev(() => { VillageApp.rig.home(true); VillageApp.rig.setOrbitLock(true); }); a0 = await msnap(); await pinch(195, 430, 140, 140, 20, 28 * Math.PI / 180); a1 = await msnap();
  check('mobile: orbit-lock stops twist from rotating', Math.abs(a1.az - a0.az) < 0.05 && a1.lock === true, { dAz: +(a1.az - a0.az).toFixed(3) });
  await mev(() => VillageApp.rig.setOrbitLock(false));
  await mev(() => { VillageApp.rig.home(true); VillageApp.rig.setMode('top'); for (let i = 0; i < 80; i++) VillageApp.rig.update(0.05); VillageApp.rig.apply(); });
  a0 = await msnap(); await pinch(195, 430, 80, 180, 16, 0); a1 = await msnap(); await pinch(195, 430, 140, 140, 18, 28 * Math.PI / 180); const a2 = await msnap();
  check('mobile: top-down is pan + pinch-zoom only', a1.zoom > a0.zoom * 1.15 && Math.abs(a2.az - a0.az) < 0.05, { z0: +a0.zoom.toFixed(3), z1: +a1.zoom.toFixed(3) });
  await mev(() => { VillageApp.rig.setMode('iso'); VillageApp.rig.home(true); VillageApp.select(null); for (let i = 0; i < 80; i++) VillageApp.rig.update(0.05); VillageApp.rig.apply(); });
  a0 = await msnap();
  // CDP taps on a quiet corner of the canvas (less likely to hit a building than centre-left)
  const corner = [360, 220];
  await touches('touchStart', [corner]); await touches('touchEnd', []); await mpage.waitForTimeout(70);
  await touches('touchStart', [corner]); await touches('touchEnd', []); await mpage.waitForTimeout(400);
  a1 = await msnap();
  check('mobile: double-tap zooms in', a1.zoom > a0.zoom * 1.2, { z0: +a0.zoom.toFixed(3), z1: +a1.zoom.toFixed(3) });
  // landscape
  await mpage.setViewportSize({ width: 844, height: 390 });
  await mev(() => { VillageApp.rig.resize(); VillageApp.wake(); }); await mpage.waitForTimeout(700);
  const land = await mev(() => {
    const issues = [];
    for (const sel of ['#topbar', '#stats-pill', '#quest', '#dock', '#mapbox']) {
      const e = document.querySelector(sel); if (!e || e.hidden || getComputedStyle(e).display === 'none') continue;
      const r = e.getBoundingClientRect();
      if (r.right > innerWidth + 1.5 || r.left < -1.5 || r.bottom > innerHeight + 1.5) issues.push({ sel, r: [r.left, r.top, r.right, r.bottom].map((n) => +n.toFixed(1)) });
    }
    return { issues, phone: Village.phone() };
  });
  check('mobile landscape: phone layout + no overflow', land.phone && land.issues.length === 0, land);
  await mpage.screenshot({ path: path.join(SHOTS, '17-iphone-landscape.png') });
  await mpage.close(); await mctx.close();
}

if (process.argv.includes('--glb')) {
  const b64 = await ev(async () => { const buf = new Uint8Array(await window.VillageApp.exportGLB()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); });
  fs.writeFileSync(path.join(ROOT, 'village-layout.glb'), Buffer.from(b64, 'base64'));
  console.log('glb bytes', fs.statSync(path.join(ROOT, 'village-layout.glb')).size);
}
check('console errors/warnings', errors.length === 0, errors.length ? errors.slice(0, 6) : 0);
console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
await browser.close(); process.exit(fails ? 1 : 0);
