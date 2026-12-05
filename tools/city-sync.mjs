// city-sync.mjs — keeps data/city.json (the editable city) and js/city-default.js (the same data embedded for file://) in step.
//   node tools/city-sync.mjs            write js/city-default.js from data/city.json
//   node tools/city-sync.mjs --migrate  (v8) bring data/city.json to schema 3 (theme, sales & support wording, labels, quests, economy) and write js/city-default.js
//   node tools/city-sync.mjs --extract  (one-off) rebuild data/city.json from the baked-in defaults in layout.js / town-config.js
import fs from 'fs'; import path from 'path'; import vm from 'vm'; import { fileURLToPath } from 'url'; import { createRequire } from 'module';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonPath = path.join(ROOT, 'data/city.json'), jsPath = path.join(ROOT, 'js/city-default.js');
export const embed = (city) => '/* city-default.js — GENERATED from data/city.json (tools/city-sync.mjs or the admin Publish button). Do not edit by hand.\n * Embedded so a double-clicked index.html (file://) still has the latest city when fetch is unavailable. */\n' +
  'window.Village = window.Village || {};\nwindow.Village.CITY_DEFAULT = ' + JSON.stringify(city, null, 1) + ';\n';
if (process.argv.includes('--extract')) {
  const ctx = { window: {}, console }; ctx.window.window = ctx.window; vm.createContext(ctx);
  ctx.window.Village = { CITY: { buildings: {} } };
  for (const f of ['theme', 'town-config', 'layout']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8').replace(/\(function \(\) \{/, '(function () { const window = this.window || globalThis.window;'), ctx);
  const V = ctx.window.Village, c = V.townConfig.data, L = V.layout;
  const buildings = {};
  // v7: status replaces hidden; a sign that is just the name in capitals follows the name, a short custom sign keeps its text
  for (const b of L.BUILDINGS) { const nameSign = String(b.name).toUpperCase().slice(0, 40), own = !!b.sign && b.sign !== nameSign; buildings[b.id] = { name: b.name, category: b.type, status: 'active', signMatchesName: !own, sign: own ? b.sign : nameSign, description: '', stats: {}, scenario: {}, model: null }; }
  // per-building scenario text that differs from its category default
  for (const [id, s] of Object.entries(c.scenarios.byBuilding || {})) if (buildings[id]) buildings[id].scenario = { text: s.text };
  const course = Object.assign({}, c.course); delete course.storageKey; course.title = '';
  const city = { schema: 2, rev: 'baked', updatedAt: null,
    town: { name: c.town.name, tagline: c.town.tagline },
    economy: c.economy, happiness: c.happiness,
    progress: { xpPerBuilding: c.progress.xpPerBuilding, levels: c.progress.levels },
    overlay: { seed: 7351, residentsScale: 1, workersScale: 1, trafficScale: 1, valueBias: 0, happinessBias: 0 },
    quests: c.quests,
    scenarios: { open: c.scenarios.open, byCategory: c.scenarios.byCategory },
    labels: c.labels, course, analytics: { enabled: false, includeLearnerId: false },
    buildings };
  fs.writeFileSync(jsonPath, JSON.stringify(city, null, 1) + '\n');
  console.log('extracted', Object.keys(buildings).length, 'buildings');
}
let city = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
if (process.argv.includes('--migrate') || process.argv.includes('--extract')) {
  const T = createRequire(import.meta.url)('../js/theme.js');
  const before = JSON.stringify(city); city = T.migrate(city);
  const u = city.scenarios && city.scenarios.byCategory && city.scenarios.byCategory.utility;   // the one placeholder that talked about water pressure
  if (u && /low water pressure/.test(u.text || '')) u.text = 'Placeholder scenario: a customer reports a slow, patchy connection. Practice gathering facts and giving a realistic timeline.';
  if (JSON.stringify(city) !== before) { city.rev = 'baked'; fs.writeFileSync(jsonPath, JSON.stringify(city, null, 1) + '\n'); console.log('migrated data/city.json to schema', city.schema); }
}
fs.writeFileSync(jsPath, embed(city));
console.log('wrote js/city-default.js', fs.statSync(jsPath).size, 'bytes');
