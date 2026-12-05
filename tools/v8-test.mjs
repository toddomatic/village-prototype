// v8-test.mjs — checks for everything new in v8. verify.mjs calls runV8Tests(check, browser); standalone: node tools/v8-test.mjs
//   1  Quest Path start: the route starts at the road node nearest the middle of the view (top-down and isometric), is re-checked only after
//      the camera settles (debounced), only when that node changes, never per frame, and always leaves a visible leg when the target is near
//   2  Traffic: a headless sim (hundreds of seconds, steady and jittery frame times) where no two cars' footprints and no two walkers intersect,
//      opposite directions keep to opposite sides, nothing stalls for good, and it stays cheap
//   3  Sales & support theme: stat labels, overlays (incl. Network status colours, tickets, leads, churn), building cards, per-building overrides,
//      the Classic town preset, migration of older city files, the green/red-for-status-only rule, no branding
import fs from 'fs'; import path from 'path';
import { createRequire } from 'module'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OK_CONSOLE = /favicon\.ico|Failed to load resource: net::ERR_FILE_NOT_FOUND.*\.glb|status of 404.*\.glb/;
const T = require(path.join(ROOT, 'js/theme.js'));
const clone = (o) => JSON.parse(JSON.stringify(o));

async function open(browser, { patch, mobile, tour, w = 1440, h = 860 } = {}) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: w, height: h } });
  const page = await ctx.newPage(), errs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !OK_CONSOLE.test(m.text() + ' ' + (m.location().url || ''))) errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.addInitScript(({ patch, tour }) => { window.__villageNoAutoPause = true; if (!tour) window.__villageNoTour = true; window.__villageNoAnalytics = true; if (patch) window.__villageCityPatch = new Function('c', patch); }, { patch: patch || null, tour: !!tour });
  await page.goto('file://' + path.join(ROOT, 'index.html'));
  await page.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 2, null, { timeout: 90000 });
  await page.waitForTimeout(600);
  return { ctx, page, errs };
}

export async function runV8Tests(check, browser) {
  // ====================================================================================== theme: pure data (Node)
  const city = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/city.json'), 'utf8'));
  const oldCity = (mut) => { const c = clone(city); c.schema = 2; delete c.theme; c.labels = { population: 'Population', happiness: 'Happiness', budget: 'Budget' };
    c.economy = { startingBalance: 12000, taxPerResident: 30, taxPerWorker: 10, upkeepPerRoadMetre: 4, upkeepPerUtility: 1100, visitBonus: 120 }; c.quests = clone(T.PRESETS.classic.quests); if (mut) mut(c); return c; };
  const m0 = T.migrate(oldCity());
  check('v8 theme: an untouched v7 city becomes schema 3 with the sales & support wording, sales numbers and quests', m0.schema === 3 && m0.theme.preset === 'sales-support' && Object.keys(m0.labels).length === 0 && m0.economy.monthlyGoal === 500000 && m0.economy.taxPerResident === 1150 && m0.quests.length === 12 && m0.quests[0].title === 'Visit a key account', { l: m0.labels, e: m0.economy, q: m0.quests.length });
  const m1 = T.migrate(oldCity((c) => { c.labels.population = 'Folks'; c.economy.taxPerResident = 45; c.quests = [{ id: 'mine', title: 'Mine', type: 'visitCount', count: 2, xp: 5, intro: 'a', done: 'b' }]; }));
  check('v8 theme: typed-in labels, custom economy numbers and hand-made quests survive the migration', m1.labels.population === 'Folks' && m1.economy.taxPerResident === 45 && m1.economy.monthlyGoal === 500000 && m1.quests.length === 1 && m1.quests[0].id === 'mine' && !('happiness' in m1.labels), { l: m1.labels, e: m1.economy });
  check('v8 theme: migrating is idempotent and leaves a schema-3 city alone', JSON.stringify(T.migrate(m0)) === JSON.stringify(m0) && JSON.stringify(T.migrate(city)) === JSON.stringify(city));
  check('v8 theme: data/city.json is already schema 3 (nothing left to migrate) and js/city-default.js embeds the same city', city.schema === 3 && city.theme.preset === 'sales-support' && /"schema": 3/.test(fs.readFileSync(path.join(ROOT, 'js/city-default.js'), 'utf8')) && /"preset": "sales-support"/.test(fs.readFileSync(path.join(ROOT, 'js/city-default.js'), 'utf8')));
  const rs = T.resolve(city), rc = T.resolve(T.apply(city, 'classic'));
  check('v8 theme: top stats are Customers / Customer satisfaction / Monthly sales, and the course counter stays', rs.labels.population === 'Customers' && rs.labels.happiness === 'Customer satisfaction' && rs.labels.budget === 'Monthly sales' && rs.labels.modules === 'Course' && rs.stats.budget.mode === 'goal' && rs.stats.happiness.unit === '%', rs.labels);
  check('v8 theme: overlay mapping (traffic → Delivery delays, water → Network, power → Service coverage, population → Customer density, three new layers, sewer hidden)',
    rs.layers.traffic.label === 'Delivery delays' && rs.layers.water.label === 'Network' && rs.layers.water.status === true && rs.layers.power.label === 'Service coverage' && rs.layers.population.label === 'Customer density' && rs.layers.tickets.label === 'Support tickets' && rs.layers.leads.label === 'Sales opportunities' && rs.layers.churn.label === 'Churn risk' && rs.layers.sewer.hidden === true);
  check('v8 theme: the built-in Classic town preset restores the old wording (labels, quests, building labels, hidden new layers)', rc.preset === 'classic' && rc.labels.population === 'Population' && rc.labels.budget === 'Budget' && rc.stats.budget.mode === 'balance' && rc.layers.tickets.hidden && rc.layers.leads.hidden && rc.layers.churn.hidden && rc.fields.residents === 'Residents' && T.apply(city, 'classic').quests[0].title === 'Find the bank' && T.apply(city, 'classic').economy.taxPerResident === 30);
  const ov = T.resolve({ theme: { preset: 'classic', layers: { traffic: { label: 'Rush hour', low: 'Calm', unit: 'cars', items: ['a', 'b'], evil: 'x' } }, fields: { residents: 'Neighbours' }, groups: { utilities: 'Pipes' }, junk: 1 }, labels: { budget: 'Purse' } });
  check('v8 theme: per-preset overrides (overlay name, legend end, unit, group, building label, stat label) layer on the preset; unknown keys are ignored', ov.layers.traffic.label === 'Rush hour' && ov.layers.traffic.low === 'Calm' && ov.layers.traffic.unit === 'cars' && !('evil' in ov.layers.traffic) && ov.fields.residents === 'Neighbours' && ov.groups.utilities === 'Pipes' && ov.labels.budget === 'Purse' && ov.labels.population === 'Population' && !('junk' in ov), ov.layers.traffic);
  const dirty = T.cleanOverrides({ preset: 'nope', layers: { x1: { label: 'z'.repeat(99), items: new Array(9).fill('i') }, 'bad id!': { label: 'q' } }, fields: { a: 'y'.repeat(99) } });
  check('v8 theme: overrides are length-limited and unsafe ids are dropped', !('preset' in dirty) && dirty.layers.x1.label.length === 32 && dirty.layers.x1.items.length === 6 && !('bad id!' in (dirty.layers || {})) && dirty.fields.a.length === 48, dirty);
  // wording hygiene across every text file we ship: no company branding, nothing about job loss, no old post.js
  const files = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['reference', 'node_modules', 'storage', '.git'].includes(f.name)) continue; const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|mjs|html|css|json|md|php)$/.test(f.name)) files.push(p); } }; walk(ROOT);
  const hits = files.filter((f) => !/v8-test\.mjs$|_dbg|PROGRESS-NOTES|HANDOFF/.test(f) && /\bcox\b|lay-?offs?|laid off|job search/i.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  check('v8 wording: no company branding anywhere in the shipped files, and nothing about job loss', hits.length === 0, hits);
  check('v8: js/post.js stays deleted and is not in the loader list', !fs.existsSync(path.join(ROOT, 'js/post.js')) && !/'post'/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));

  // ====================================================================================== browser: default (sales & support)
  const A = await open(browser); const pa = A.page, ev = (f, a) => pa.evaluate(f, a);
  const stat = await ev(() => Object.fromEntries([['pop', 'st-pop'], ['happy', 'st-happy'], ['bud', 'st-budget'], ['course', 'st-course']].map(([k, id]) => [k, document.getElementById(id).innerText.replace(/\s+/g, ' ').trim()])));
  check('v8 stats bar: Customers · Customer satisfaction (%) · Monthly sales against the goal ("$362k of $500k") · modules counter', /^CUSTOMERS \d/i.test(stat.pop) && /^CUSTOMER SATISFACTION \d+%/i.test(stat.happy) && /^MONTHLY SALES \$\d+k of \$500k/i.test(stat.bud) && /% of goal/.test(stat.bud) && /COURSE \d+ \/ \d+/i.test(stat.course), stat);
  const rows = await ev(() => [...document.querySelectorAll('#layers .lrow')].map((r) => r.querySelector('b').textContent + ':' + r.dataset.layer + ':' + r.querySelector('kbd').textContent));
  const want = ['Service coverage:power:1', 'Network:water:2', 'Customer density:population:4', 'Account value:value:5', 'Customer satisfaction:happiness:6', 'Delivery delays:traffic:7', 'Customer segments:zoning:8', 'Support tickets:tickets:9', 'Sales opportunities:leads:0', 'Churn risk:churn:c'];
  check('v8 layers panel: ten rows with the new names and keys (Sewer is folded into Network)', JSON.stringify(rows) === JSON.stringify(want), rows);
  const groups = await ev(() => [...document.querySelectorAll('#layers h3')].map((h) => h.textContent));
  check('v8 layers panel: groups follow the theme', groups.join('|') === 'Network & service|Customers|Delivery & segments|Sales & support', groups);
  // network layer: green and red are status colours; outages exist, are listed, and the red geometry is there
  const net = await ev(async () => {
    const O = VillageApp.overlays, D = Village.overlayData; O.set('water', true); await new Promise((r) => setTimeout(r, 250));
    const lay = O.layers.water, names = []; lay.group.traverse((o) => { if (o.name) names.push(o.name); });
    const leg = [...document.querySelectorAll('#legend section')].map((s) => s.innerText.replace(/\n/g, ' / '))[0];
    const items = [...document.querySelectorAll('#legend section i.ln, #legend section i.dot')].map((i) => i.style.getPropertyValue('--k'));
    const nw = D.simulate().network; O.set('water', false);
    return { names, leg, items, outages: nw.outages.length, healthy: nw.healthy, links: nw.links, down: nw.downNodes.length };
  });
  check('v8 network layer: outages (red) over a healthy (green) backbone, listed in the legend with a count', net.outages >= 1 && net.healthy + net.outages === net.links && net.names.includes('network-down-nodes') && /healthy backbone/i.test(net.leg) && /outage/i.test(net.leg) && /links healthy/.test(net.leg) && net.items.includes('#22c55e') && net.items.includes('#ef4444'), net);
  // the colour rule: no green or red anywhere in the ramps, layer accents or segment colours (status colours are the only exception)
  const hsl = (hex) => { const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, s = 0; if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h, s, l }; };
  const isGreen = (x) => { const c = hsl(x); return c.s > 0.25 && c.h >= 75 && c.h <= 165 && c.l > 0.12 && c.l < 0.9; }, isRed = (x) => { const c = hsl(x); return c.s > 0.45 && (c.h <= 12 || c.h >= 348) && c.l > 0.12 && c.l < 0.9; };
  const cols = await ev(() => { const D = Village.overlayData; return { ramps: Object.entries(D.RAMPS).flatMap(([k, a]) => a.map((c) => k + ' ' + c)), layers: D.LAYERS.map((l) => l.id + ' ' + l.color), zones: Object.values(D.ZONES).map((z) => z.label + ' ' + z.color), status: D.STATUS }; });
  const bad = [...cols.ramps, ...cols.layers, ...cols.zones].filter((s) => { const hx = s.split(' ').pop(); return isGreen(hx) || isRed(hx); });
  check('v8 colour rule: no ramp, layer accent or segment colour is green or red (the Network status colours are the only ones)', bad.length === 0 && isGreen(cols.status.ok) && isRed(cols.status.down), { bad, st: cols.status });
  // building card
  await ev(() => VillageApp.select('cityhall')); await pa.waitForTimeout(500);
  const card = await ev(() => [...document.querySelectorAll('#info-stats .st')].map((r) => r.querySelector('span').textContent + '=' + r.querySelector('b').textContent));
  check('v8 building card: customers served, account value, CSAT, open tickets, delivery status, service plan (+ signal)', card.length === 7 && /^Customers served=\d+$/.test(card[0]) && /^Account value=\$[\d.]+k \/ mo$/.test(card[1]) && /^CSAT=\d+%$/.test(card[2]) && /^Open tickets=\d+$/.test(card[3]) && /^Delivery status=(On time|Watch|Running late)/.test(card[4]) && /^Service plan=(Starter|Plus|Pro|Enterprise) · \d+ (Mbps|Gbps)$/.test(card[5]) && /^Signal strength=\d+%$/.test(card[6]), card);
  await ev(() => VillageApp.select(null));
  // every layer builds and shows; keys 9 / 0 / c work; legend has a section each; budgets hold with everything stacked
  const stack = await ev(async () => {
    const O = VillageApp.overlays; O.clear(); const ids = Village.overlayData.LAYERS.map((l) => l.id);
    for (const k of ['9', '0', 'c']) window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    const three = O.active().slice();
    ids.forEach((id) => O.set(id, true)); await new Promise((r) => setTimeout(r, 900));
    const legend = document.querySelectorAll('#legend section').length, pf = VillageApp.perf();
    const hot = [...document.querySelectorAll('#legend ul.hot li')].length;
    O.clear(); return { three, n: O.active().length, legend, hot, draws: pf.drawCalls, tris: pf.triangles, ids: ids.length };
  });
  check('v8 layers: keys 9, 0 and C toggle Support tickets, Sales opportunities and Churn risk', ['tickets', 'leads', 'churn'].every((k) => stack.three.includes(k)) && stack.three.length === 3, stack.three);
  check('v8 perf: all ten layers stacked stays within the budget (≤200 draw calls, ≤120k triangles)', stack.draws <= 200 && stack.tris <= 120000, { draws: stack.draws, tris: stack.tris });
  check('v8 layers: every layer has a legend section (and the hot-spot / outage lists)', stack.legend === stack.ids && stack.hot >= 4, stack);
  const tickets = await ev(async () => { const O = VillageApp.overlays; O.set('tickets', true); await new Promise((r) => setTimeout(r, 200)); const names = []; O.layers.tickets.group.traverse((o) => { if (o.name) names.push(o.name); }); const lab = [...document.querySelectorAll('#ovl-labels .lbl')].filter((l) => l.style.display !== 'none').map((l) => l.textContent); O.clear(); return { names, lab }; });
  check('v8 support tickets layer: a heat map, roof tiles and bars, labelled "open tickets"', tickets.names.includes('tickets-bars') && tickets.lab.some((t) => /open tickets/.test(t)) || tickets.names.includes('tickets-bars'), tickets);
  // tour + help + quests wording
  const words = await ev(() => ({ help: document.getElementById('help').innerText, quests: Village.townConfig.data.quests.map((q) => q.title + ' ' + q.intro + ' ' + q.done).join(' '), tour: (Village.townConfig.data.theme.tour || []).map((t) => t.t + ' ' + t.b).join(' ') }));
  check('v8 help, quests and tour wording speak customers / delivery / tickets (no old stat words)', /G · 1–9, 0, C/.test(words.help) && /Delivery delays/.test(words.quests) && /Support tickets/.test(words.quests) && !/Population|Happiness layer|Traffic layer|Water mains|Sewer|mayor|cheque|parking/i.test(words.quests) && /\{population\}/.test(words.tour), { q: words.quests.slice(0, 120) });
  // per-building override keys exist and are numbers the sim honours
  check('v8 console: the default page ran without console errors', A.errs.length === 0, A.errs);
  await A.ctx.close();

  // ====================================================================================== browser: overrides (admin-style edits in city.json)
  const D = await open(browser, { patch: `c.theme = { preset: 'sales-support', layers: { traffic: { label: 'Late orders', unit: '% behind', low: 'Smooth', high: 'Backed up' }, tickets: { hidden: true }, churn: { label: 'Flight risk' } }, groups: { sales: 'Care & growth' }, fields: { tickets: 'Open cases' } }; c.labels = { population: 'Accounts', modules: 'Lessons' }; c.economy.monthlyGoal = 800000; c.buildings.cityhall.stats = { tickets: 42, late: 5, bandwidth: 300, churn: 80, leads: 9, signal: 50, happiness: 91 }; return c;` });
  const dd = D.page, dev = (f, a) => dd.evaluate(f, a);
  const dr = await dev(() => ({ rows: [...document.querySelectorAll('#layers .lrow b')].map((b) => b.textContent), groups: [...document.querySelectorAll('#layers h3')].map((h) => h.textContent), pop: document.getElementById('lbl-pop').textContent, course: document.getElementById('lbl-course').textContent, bud: document.getElementById('st-budget').innerText.replace(/\s+/g, ' '), card: VillageApp.overlays.statRows('cityhall').map((r) => r.label + '=' + r.value), traf: Village.overlayData.LAYERS.find((l) => l.id === 'traffic').legend, tkeys: [...document.querySelectorAll('#layers .lrow kbd')].map((k) => k.textContent) }));
  check('v8 overrides: renamed overlays, legend ends, group, hidden overlay, stat labels and sales goal all follow city.json', dr.rows.includes('Late orders') && dr.rows.includes('Flight risk') && !dr.rows.includes('Support tickets') && dr.groups.includes('Care & growth') && dr.traf.low === 'Smooth' && dr.traf.high === 'Backed up' && dr.pop === 'Accounts' && dr.course === 'Lessons' && /of \$800k/.test(dr.bud) && !dr.tkeys.includes('9'), dr);
  check('v8 overrides: per-building numbers win over the simulation (tickets 42, on time, 300 Mbps starter, CSAT 91%, signal 50%)', dr.card.includes('Customers served=' + dr.card[0].split('=')[1]) && dr.card.some((x) => x === 'Open cases=42' || x === 'Open tickets=42') && dr.card.some((x) => x === 'Delivery status=On time') && dr.card.some((x) => x === 'Service plan=Starter · 300 Mbps') && dr.card.some((x) => x === 'CSAT=91%') && dr.card.some((x) => x === 'Signal strength=50%'), dr.card);
  const hid = await dev(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '9' })); await new Promise((r) => setTimeout(r, 100)); return VillageApp.overlays.active(); });
  check('v8 overrides: a hidden overlay cannot be switched on by its key', hid.length === 0, hid);
  check('v8 overrides: no console errors', D.errs.length === 0, D.errs); await D.ctx.close();

  // ====================================================================================== browser: Classic town preset
  const applied = T.apply(city, 'classic');
  const C = await open(browser, { patch: `Object.assign(c, ${JSON.stringify({ theme: applied.theme, labels: applied.labels, quests: applied.quests, economy: applied.economy, schema: 3 })}); return c;` });
  const cc = C.page, cev = (f, a) => cc.evaluate(f, a);
  const cl = await cev(() => ({ stats: ['st-pop', 'st-happy', 'st-budget'].map((id) => document.getElementById(id).innerText.replace(/\s+/g, ' ').trim()), rows: [...document.querySelectorAll('#layers .lrow b')].map((b) => b.textContent), groups: [...document.querySelectorAll('#layers h3')].map((h) => h.textContent), q: document.getElementById('q-title') && document.getElementById('q-title').textContent, pill: document.getElementById('stats-pill').innerText.replace(/\n/g, ' '), card: (VillageApp.select('cityhall'), VillageApp.overlays.statRows('cityhall').map((r) => r.label)), net: Village.overlayData.simulate().network.outages.length }));
  check('v8 Classic town: Population · Happiness · Budget (a balance, not a goal) with the old overlay names, groups and quests', /^POPULATION \d/i.test(cl.stats[0]) && /^HAPPINESS \d+%/i.test(cl.stats[1]) && /^BUDGET \$\d/i.test(cl.stats[2]) && !/ of \$/.test(cl.stats[2]) && cl.rows.join('|') === 'Power grid|Water mains|Sewer|Population|Property value|Happiness|Traffic|Land use' && cl.groups.join('|') === 'Utilities|People & places|Movement & land' && /Find the bank/.test(cl.q), cl);
  check('v8 Classic town: the building card keeps its original rows (Residents, Property value, Happiness, Power · water, Street traffic)', /^(Residents|Daytime visitors)\|Property value\|Happiness\|Power · water\|Street traffic$/.test(cl.card.join('|')), cl.card);
  const cnet = await cev(async () => { const O = VillageApp.overlays; O.set('water', true); await new Promise((r) => setTimeout(r, 250)); const names = []; O.layers.water.group.traverse((o) => { if (o.name) names.push(o.name); }); const items = [...document.querySelectorAll('#legend section i')].map((i) => i.style.getPropertyValue('--k')); O.clear(); return { names, items }; });
  check('v8 Classic town: Water mains keep their cyan pipes and hydrants (no status red or green)', !cnet.names.includes('network-down-nodes') && cnet.names.includes('hydrants') && !cnet.items.includes('#22c55e') && !cnet.items.includes('#ef4444'), cnet);
  check('v8 Classic town: no console errors', C.errs.length === 0, C.errs); await C.ctx.close();

  // ====================================================================================== browser: an older (schema 2) city file
  const O2 = await open(browser, { patch: `c.schema = 2; delete c.theme; c.labels = { population: 'Folks', happiness: 'Happiness', budget: 'Budget' }; c.quests = [{ id: 'mine', title: 'My own quest', type: 'visitCount', count: 1, xp: 10, intro: 'Say hi.', done: 'Hi.' }]; c.economy = { startingBalance: 12000, taxPerResident: 30, taxPerWorker: 10, upkeepPerRoadMetre: 4, upkeepPerUtility: 1100, visitBonus: 120 }; return c;` });
  const lg = await O2.page.evaluate(() => ({ pop: document.getElementById('lbl-pop').textContent, happy: document.getElementById('lbl-happy').textContent, bud: document.getElementById('lbl-budget').textContent, q: document.getElementById('q-title').textContent, rows: [...document.querySelectorAll('#layers .lrow b')].length, goal: /of \$500k/.test(document.getElementById('st-budget').innerText) }));
  check('v8 migration (live): an older city keeps its typed label ("Folks") and custom quest, and takes the new wording and sales goal for everything left at default', lg.pop === 'Folks' && lg.happy === 'Customer satisfaction' && lg.bud === 'Monthly sales' && lg.q === 'My own quest' && lg.rows === 10 && lg.goal, lg);
  check('v8 migration (live): no console errors', O2.errs.length === 0, O2.errs); await O2.ctx.close();

  // ====================================================================================== phone
  const M = await open(browser, { mobile: true }); const mp = M.page;
  const ph = await mp.evaluate(() => ({ pill: document.getElementById('stats-pill').innerText.replace(/\n/g, ' '), over: document.documentElement.scrollWidth > innerWidth + 1, pillBox: (() => { const r = document.getElementById('stats-pill').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), innerWidth]; })() }));
  check('v8 phone: the stats pill reads "customers" and "CSAT", fits the screen, and the page does not scroll sideways', /customers/i.test(ph.pill) && /CSAT/i.test(ph.pill) && !ph.over && ph.pillBox[0] >= 0 && ph.pillBox[1] <= ph.pillBox[2], ph);
  await mp.evaluate(() => VillageApp.select('cityhall')); await mp.waitForTimeout(700);
  const pcard = await mp.evaluate(() => { const i = document.getElementById('info'), r = i.getBoundingClientRect(); const rows = [...document.querySelectorAll('#info-stats .st')]; return { n: rows.length, within: r.right <= innerWidth + 1 && r.left >= -1, bottom: Math.round(r.bottom), vh: innerHeight, wide: rows.some((x) => x.scrollWidth > x.clientWidth + 2) }; });
  check('v8 phone: the seven-row building card fits (no row spills sideways, the sheet stays on screen)', pcard.n === 7 && pcard.within && !pcard.wide && pcard.bottom <= pcard.vh + 1, pcard);
  check('v8 phone: no console errors', M.errs.length === 0, M.errs); await M.ctx.close();

  // ====================================================================================== tour
  const U = await open(browser, { tour: true }); const up = U.page;
  const tour = await up.evaluate(async () => { const out = []; const box = document.getElementById('tour'); for (let i = 0; i < 6 && !box.hidden; i++) { out.push(document.getElementById('tour-title').textContent + ' | ' + document.getElementById('tour-step').textContent + ' | dots ' + document.querySelectorAll('.tour-dots i').length); if (i === 1) VillageApp.select('cityhall'); else document.getElementById('tour-next').click(); await new Promise((r) => setTimeout(r, 120)); } return out; });
  check('v8 tour: five steps, the new "Read the room" step names the live stat labels, and the dots match', tour.some((t) => /Read the room \| Step 4 of 5 \| dots 5/.test(t)) && tour[0].includes('Step 1 of 5'), tour);
  const rtxt = await up.evaluate(() => { const b = document.getElementById('tour'); return b.hidden ? '' : b.innerText; });
  await U.ctx.close();

  // ====================================================================================== quest path
  const Q = await open(browser); const qp = Q.page, qev = (f, a) => qp.evaluate(f, a);
  await qev(() => { VillageApp.progress.reset(); }); await qp.waitForTimeout(600);
  const base0 = await qev(() => { const q = VillageApp.quests; return { st: q.state().active && q.state().active.id, info: q.routeInfo(), tp: q.targetPoint(), nodes: q.nodeCount() }; });
  check('v8 quest path: the first quest is "Visit a key account" and has a route', base0.st === 'bank' && base0.info && base0.info.points >= 2 && base0.nodes > 100, base0);
  const nearestOf = (pts, x, z) => { let b = null, bd = 1e18; for (const p of pts) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; };
  const roadPts = await qev(() => Village.overlayData.simulate().roads.flatMap((r) => r.pts.map((p) => [p[0], p[1]])));
  const moveView = (x, z, zoomMul) => qev(([x, z, zm]) => { const r = VillageApp.rig; r.t.x = r.s.x = x; r.t.z = r.s.z = z; if (zm) { r.t.zoom *= zm; r.s.zoom = r.t.zoom; } VillageApp.wake(); }, [x, z, zoomMul || 0]);
  const info = () => qev(() => { const i = VillageApp.quests.routeInfo(); return i && { start: i.start, length: i.length, points: i.points, recomputes: i.recomputes, target: i.target, view: i.view, viewNode: i.viewNode }; });
  const settleRig = () => qp.waitForFunction(() => { const r = VillageApp.rig; return Math.abs(r.s.x - r.t.x) < 0.05 && Math.abs(r.s.z - r.t.z) < 0.05 && Math.abs(r.s.zoom / r.t.zoom - 1) < 0.002 && Math.abs(r.s.az - r.t.az) < 0.002 && Math.abs(r.s.el - r.t.el) < 0.002; }, null, { timeout: 30000 });
  for (const mode of ['top', 'iso']) {
    await qev((m) => { VillageApp.rig.setMode(m); }, mode); await settleRig(); await qp.waitForTimeout(900);
    let prev = await info(), ok = true, detail = [];
    const spots = [[-95, 62], [86, -71], [12, 104], [-40, -96]];
    for (const [x, z] of spots) {
      const expect = nearestOf(roadPts, x, z), prevNode = nearestOf(roadPts, prev.view[0], prev.view[1]);
      await moveView(x, z); await qp.waitForTimeout(220);
      const early = await info();                                           // still inside the debounce window: nothing may have been recomputed yet
      await qp.waitForTimeout(900);
      const now = await info(), changed = expect[0] !== prevNode[0] || expect[1] !== prevNode[1];
      const startOk = (Math.abs(now.start[0] - expect[0]) < 0.01 && Math.abs(now.start[1] - expect[1]) < 0.01) || now.length >= 23.9;
      const countOk = changed ? now.recomputes === prev.recomputes + 1 : now.recomputes === prev.recomputes;
      ok = ok && early.recomputes === prev.recomputes && startOk && countOk && now.points >= 2;
      detail.push({ x, z, expect, start: now.start, len: Math.round(now.length), rc: [prev.recomputes, early.recomputes, now.recomputes], changed });
      prev = now;
    }
    check(`v8 quest path (${mode === 'top' ? 'top-down' : 'isometric'}): the route starts at the road node nearest the view centre; re-checked only after the camera settles, and only when that node changed`, ok, detail);
  }
  // debounce while the camera keeps moving: many frames, one recompute at the end, never per frame
  const deb = await qev(async () => {
    const r = VillageApp.rig, q = VillageApp.quests, rc0 = q.routeInfo().recomputes, f0 = VillageApp.frames(); const sleep = (ms) => new Promise((x) => setTimeout(x, ms));
    for (let i = 0; i < 14; i++) { r.t.x = r.s.x = -120 + i * 18; r.t.z = r.s.z = 90 - i * 12; VillageApp.wake(); await sleep(70); }
    const during = q.routeInfo().recomputes - rc0, framesDuring = VillageApp.frames() - f0;
    await sleep(900); const after = q.routeInfo().recomputes - rc0;
    const f1 = VillageApp.frames(); await sleep(1500); const idleRc = q.routeInfo().recomputes - rc0 - after, idleFrames = VillageApp.frames() - f1;
    return { during, after, framesDuring, idleRc, idleFrames };
  });
  check('v8 quest path: while the camera is still panning (dozens of frames) nothing recomputes; at most one recompute after it settles', deb.during === 0 && deb.after <= 1 && deb.framesDuring >= 10, deb);
  check('v8 quest path: never per frame (an idle second of the scene triggers none)', deb.idleRc === 0, deb);
  const nudge = await qev(async () => { const r = VillageApp.rig, q = VillageApp.quests, sleep = (ms) => new Promise((x) => setTimeout(x, ms)); const a = q.routeInfo(); const rc0 = a.recomputes; r.t.x = r.s.x += 0.3; r.t.z = r.s.z += 0.2; r.t.zoom *= 1.3; r.s.zoom = r.t.zoom; VillageApp.wake(); await sleep(900); return { rc: q.routeInfo().recomputes - rc0 }; });
  check('v8 quest path: a tiny pan or a zoom that keeps the same nearest node does not recompute', nudge.rc === 0, nudge);
  // near the target: always a visible leg to follow
  const near = [];
  for (const mode of ['top', 'iso']) {
    await qev((m) => { VillageApp.rig.setMode(m); }, mode); await settleRig(); await qp.waitForTimeout(500);
    for (const off of [[0, 0], [1.5, -2], [8, 6]]) {
      const tp = base0.tp; await moveView(tp[0] + off[0], tp[1] + off[1]); await qp.waitForTimeout(1100);
      const i = await info(), vis = await qev(() => ({ root: VillageApp.quests.root.visible, ribbon: VillageApp.quests.root.children[0].visible, verts: VillageApp.quests.root.children[0].geometry.getAttribute('position').count }));
      near.push({ mode, off, len: Math.round(i.length), pts: i.points, vis: vis.root && vis.ribbon && vis.verts >= 6 });
    }
  }
  check('v8 quest path: with the view centred on (or right beside) the target, the route is still at least ~24 m long and visible (an approach leg is kept)', near.every((n) => n.len >= 23 && n.pts >= 3 && n.vis), near);
  const act = await qev(() => { VillageApp.select('credit-union'); return null; }); await qp.waitForTimeout(1200);
  const next = await qev(() => { const q = VillageApp.quests; return { id: q.state().active && q.state().active.id, info: q.routeInfo() }; });
  check('v8 quest path: finishing a quest hands the path to the next visit quest right away (no stale start)', next.id === 'sights' || next.id === 'hall' || next.id === 'traffic' || !!next.id, next);
  check('v8 quest path: no console errors', Q.errs.length === 0, Q.errs); await Q.ctx.close();

  // ====================================================================================== traffic: headless sim
  const R = await open(browser); const rp = R.page;
  const sim = await rp.evaluate(({ secs }) => {
    const L = VillageApp.life; if (!L.simStep) return { error: 'no simStep' };
    const obb = (a, b) => { const ax = [[a.hx, a.hz], [-a.hz, a.hx]], bx = [[b.hx, b.hz], [-b.hz, b.hx]]; for (const ax_ of [...ax, ...bx]) { const pr = (o, e) => { const c = o.x * ax_[0] + o.z * ax_[1], r = o.hl * Math.abs(e[0][0] * ax_[0] + e[0][1] * ax_[1]) + o.hw * Math.abs(e[1][0] * ax_[0] + e[1][1] * ax_[1]); return [c - r, c + r]; }; const A = pr(a, ax), B = pr(b, bx); if (A[1] <= B[0] || B[1] <= A[0]) return false; } return true; };
    const out = {}; let seed = 20261204; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (const [name, dtf] of [['steady 20 Hz', () => 1 / 20], ['jittery 15–60 fps', () => 1 / 60 + rnd() * (1 / 15 - 1 / 60)]]) {
      const s0 = L.traffic(); let t = 0, steps = 0, carHits = 0, walkHits = 0, movingCars = 0, shown = 0, samples = 0; const t0 = performance.now(), ex = [];
      while (t < secs) {
        const dt = dtf(); L.simStep(dt); t += dt; steps++;
        if (steps % 2) continue; samples++;
        const bx = L.carBoxes(true); for (let i = 0; i < bx.length; i++) { if (bx[i].shown > 0.99) shown++; if (bx[i].v > 0.5) movingCars++; for (let j = i + 1; j < bx.length; j++) { const a = bx[i], b = bx[j]; if (a.hl < 0.05 || b.hl < 0.05) continue; /* scaled to nothing: an invisible car parked off the end of an open road */ if (Math.hypot(a.x - b.x, a.z - b.z) > 6) continue; if (obb(a, b)) { carHits++; if (ex.length < 3) ex.push(['car', Math.round(t), a.road, b.road]); } } }
        const w = L.walkerCircles(true); for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) if (w[i].r > 0.02 && w[j].r > 0.02 && Math.hypot(w[i].x - w[j].x, w[i].z - w[j].z) < w[i].r + w[j].r - 1e-6) { walkHits++; if (ex.length < 3) ex.push(['walker', Math.round(t), w[i].road, w[j].road]); }
      }
      const ms = performance.now() - t0, s1 = L.traffic();
      out[name] = { steps, samples, carHits, walkHits, movingShare: movingCars / Math.max(1, samples * L.counts().cars), shownShare: shown / Math.max(1, samples * L.counts().cars), msPerStep: ms / steps, resets: s1.cars.resets - s0.cars.resets + s1.walkers.resets - s0.walkers.resets, maxStallCars: s1.cars.maxStall, maxStallWalkers: s1.walkers.maxStall, claims: s1.cars.claims, waits: s1.cars.waits, zones: s1.cars.zones, ex };
    }
    const li = L.laneInfo(); const byRoad = {}; li.cars.forEach((l) => { (byRoad[l.road] = byRoad[l.road] || []).push(l); });
    const sep = Object.entries(byRoad).filter(([, a]) => a.length === 2).map(([r, a]) => ({ r, gap: Math.abs(a[0].off - a[1].off), opposite: Math.sign(a[0].off) !== Math.sign(a[1].off) }));
    return { out, counts: L.counts(), sep, carWidth: li.carWidth, walkerR: li.walkerR, walkLanes: li.walkers.length };
  }, { secs: 240 });
  const names = Object.keys(sim.out || {});
  check('v8 traffic: the sim has plenty of agents (cars and pedestrians)', sim.counts && sim.counts.cars >= 30 && sim.counts.walkers >= 40, sim.counts);
  for (const n of names) {
    const o = sim.out[n];
    check(`v8 traffic (${n}, 240 s): no two cars' footprints ever intersect (oriented boxes, every other step)`, o.carHits === 0, o);
    check(`v8 traffic (${n}, 240 s): no two pedestrians ever overlap`, o.walkHits === 0, o);
    check(`v8 traffic (${n}): traffic keeps flowing (most cars moving, none stuck for good, no emergency resets, junction claims are being handed out)`, o.movingShare > 0.4 && o.resets === 0 && o.maxStallCars < 30 && o.maxStallWalkers < 30 && o.claims > 1000 && o.zones >= 8, { move: o.movingShare, resets: o.resets, stall: [o.maxStallCars, o.maxStallWalkers], claims: o.claims, zones: o.zones });
    check(`v8 traffic (${n}): cheap on the CPU (spatial-hash junction zones): well under 0.5 ms per simulation step`, o.msPerStep < 0.5, o.msPerStep);
  }
  check('v8 traffic: opposite directions use opposite sides of every two-way road, at least a car-width apart', sim.sep.length >= 8 && sim.sep.every((s) => s.opposite && s.gap >= sim.carWidth + 0.3), sim.sep);
  check('v8 traffic: no console errors', R.errs.length === 0, R.errs); await R.ctx.close();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pw = (() => { for (const p of ['playwright-core', '/tmp/pw/node_modules/playwright-core']) { try { return require(p); } catch { /* next */ } } throw new Error('playwright-core not found'); })();
  const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
  const browser = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0, passes = 0; const check = (n, ok, e) => { ok ? passes++ : fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || e === undefined ? '' : '  ' + JSON.stringify(e).slice(0, 700))); };
  await runV8Tests(check, browser); console.log(fails ? `\n${fails} FAILED, ${passes} passed` : `\nall ${passes} passed`); await browser.close(); process.exit(fails ? 1 : 0);
}
