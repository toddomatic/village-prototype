// Performance check: draw calls, triangles, programs, and synchronous GPU-inclusive render time (render + 1px readback).
// Usage: node tools/perf.mjs [--w 1280 --h 720 --dsf 1] [--budget] [--course]
//   --course  v7: measure with a locked learning path (free roam off), three Coming-soon buildings and one empty lot, so the
//             course veils, badges and the next-module glow are inside the numbers too
//   --budget  exit 1 if draw calls > 200 or triangles > 120k (keep new builds inside the performance budget, see README)
// Note: headless Chrome here uses SwiftShader (CPU rasteriser). Draw-call / triangle counts are exact; milliseconds are only
// good for before/after comparisons on the same machine, not for predicting real GPU frame times.
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
let pw; for (const p of ['playwright-core', '/tmp/pw/node_modules/playwright-core']) { try { pw = require(p); break; } catch {} }
if (!pw) throw new Error('playwright-core not found: npm i playwright-core');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };
const W = arg('w', 1280), H = arg('h', 720), DSF = arg('dsf', 1);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF })).newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript((course) => {
  window.__villageNoAutoPause = true; window.__villageNoTour = true;
  if (course) window.__villageCityPatch = (c) => { c.course.freeRoam = false; for (const id of ['hospital', 'gym', 'school']) c.buildings[id].status = 'soon'; c.buildings.law.status = 'empty'; return c; };
}, process.argv.includes('--course'));
await page.goto('file://' + path.join(ROOT, 'index.html'));
await page.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 1, null, { timeout: 120000 });
await page.waitForTimeout(2000);
const res = await page.evaluate(() => {
  const A = window.VillageApp, r = A.renderer, gl = r.getContext(), px = new Uint8Array(4), rig = A.rig, out = {};
  const sync = (n = 9) => { const ts = []; let calls = 0, tris = 0; for (let i = 0; i < n; i++) { const a = performance.now(); A.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ts.push(performance.now() - a); const p = A.perf(); calls = p.drawCalls; tris = p.triangles; } ts.sort((x, y) => x - y); return { ms: +ts[n >> 1].toFixed(1), drawCalls: calls, triangles: tris }; };
  const settle = () => { for (let i = 0; i < 120; i++) rig.update(0.05); rig.apply(); };
  sync(2); out.pixelRatio = r.getPixelRatio();
  rig.home(true); settle(); out.iso = sync();
  rig.zoomAt(3, innerWidth * 0.6, innerHeight * 0.5); settle(); out.isoZoom3x = sync();
  rig.home(true); rig.setMode('top'); settle(); out.topDown = sync(); rig.setMode('iso'); rig.home(true); settle();
  // ---- v3: the same iso view with the living town, night, weather and every data layer switched on ----
  const prime = () => { const E = A.env; for (let i = 0; i < 400; i++) E.tick(performance.now() + i * 100, 0.1); A.life.tick(performance.now(), 0.016, rig); };
  const ALL = ['power', 'water', 'sewer', 'population', 'value', 'happiness', 'traffic', 'zoning'];
  A.overlays.clear(); A.setLife(false); A.env.setWeather('clear'); A.env.setHour(13); prime();
  out.lifePaused = sync();
  A.setLife(true); prime(); out.lifeOn = sync();
  A.env.setHour(22); prime(); out.nightLifeOn = sync();
  A.env.setHour(14); A.env.setWeather('rain'); prime(); out.rainLifeOn = sync();
  A.env.setWeather('snow'); prime(); out.snowLifeOn = sync();
  A.env.setWeather('clear'); A.env.setHour(13); prime();
  A.overlays.set('traffic', true); out.trafficLayer = sync(); A.overlays.clear();
  ALL.forEach((l) => A.overlays.set(l, true)); out.allLayers = sync();
  A.env.setHour(22); A.env.setWeather('rain'); prime(); out.worstCase = sync();   // every layer + night + rain + life
  A.overlays.clear(); A.env.setWeather('clear'); A.env.setHour(13); prime(); A.setLife(true);
  const p = A.perf(); out.programs = p.programs; out.textures = p.textures; out.geometries = p.geometries; out.merge = p.merge; out.life = p.lifeCounts;
  const t = performance.now(); for (let i = 0; i < 200; i++) A.pick(300 + i * 4, 250 + i * 2); out.pickMs = +((performance.now() - t) / 200).toFixed(3);
  return out;
});
console.log(JSON.stringify(res, null, 1));
if (errors.length) console.log('console errors:', errors);
await browser.close();
if (process.argv.includes('--budget')) {
  const worst = [res.iso, res.lifeOn, res.allLayers, res.worstCase], bad = worst.some((r) => r.drawCalls > 200 || r.triangles > 120000);
  console.log(bad ? 'OVER BUDGET (draw calls ≤ 200, triangles ≤ 120k)' : 'within budget (base, life on, all layers, worst case: every layer + night + rain + life)'); process.exit(bad ? 1 : 0);
}
