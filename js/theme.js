/* theme.js — the wording and numbers behind every stat, overlay and building card (v8).
 *
 * The town is generic; what it is ABOUT is a theme. v8 ships two built-in presets:
 *   'sales-support'  the default: customers, CSAT, monthly sales against a goal, delivery delays, network status, tickets, leads, churn risk
 *   'classic'        the original town wording: population, happiness, budget, traffic, water and sewer, power
 * A preset is plain data. The editable city (data/city.json -> theme / labels / economy / quests) layers sparse overrides on top, so
 * the admin can rename any overlay, legend, unit or stat per preset without touching code.
 *
 *   V.theme.PRESETS        the built-in presets (id -> {name, labels, stats, fields, groups, layers, zones, names, card, economy, overlay, quests})
 *   V.theme.resolve(city)  -> the merged theme for a city (presets + overrides)
 *   V.theme.current        the resolved theme for the page's city (set below)
 *   V.theme.migrate(city)  -> a schema-3 copy of an older city file (sensible defaults, custom wording kept)
 *   V.theme.apply(city, id)-> a copy of the city with a built-in preset's wording applied (admin "Load wording")
 *
 * No three.js, no DOM: it also runs under Node (tools use it to bake data/city.json).
 */
(function (root) {
  const V = (root.Village = root.Village || {});
  const DEFAULT_ID = 'sales-support';
  const OLD_LABELS = { population: 'Population', happiness: 'Happiness', budget: 'Budget' };
  const OLD_ECONOMY = { startingBalance: 12000, taxPerResident: 30, taxPerWorker: 10, upkeepPerRoadMetre: 4, upkeepPerUtility: 1100, visitBonus: 120 };

  // ------------------------------------------------------------------------------------------------ quests
  const CLASSIC_QUESTS = [
    { id: 'bank', title: 'Find the bank', type: 'visit', target: 'credit-union', xp: 150, intro: 'Somebody needs to deposit a cheque before closing. Can you find the credit union?', done: 'Cheque deposited. The teller says thanks!' },
    { id: 'sights', title: 'Meet three locals', type: 'visitCount', count: 3, xp: 150, intro: 'Say hello to any three buildings. Click one to step inside its story.', done: 'You are practically on first-name terms with the whole street.' },
    { id: 'hall', title: 'Pay a visit to City Hall', type: 'visit', target: 'cityhall', xp: 150, intro: 'The mayor has a question about parking. Head up to City Hall.', done: 'Parking is still complicated, but the mayor appreciated the visit.' },
    { id: 'traffic', title: 'Chase the traffic', type: 'layer', layer: 'traffic', xp: 100, intro: 'Something is clogging the roundabout. Turn on the Traffic layer (press 7) and have a look.', done: 'Aha, rush hour. The circle never stands a chance.' },
    { id: 'night', title: 'Night owl', type: 'night', xp: 100, intro: 'The town looks different after dark. Open the Sky panel and slide the clock to the evening.', done: 'Look at those windows glow.' },
    { id: 'rain', title: 'Rain check', type: 'weather', weather: 'rain', xp: 100, intro: 'Bring in some weather. Open the Sky panel and pick rain.', done: 'Umbrellas out, everybody.' },
    { id: 'care', title: 'Care and community', type: 'visitCategory', category: 'medical', count: 3, xp: 200, intro: 'Three medical stops keep this town healthy. Can you find them all?', done: 'Healthy town, happy town.' },
    { id: 'mood', title: 'Take the town’s temperature', type: 'layer', layer: 'happiness', xp: 100, intro: 'How is everyone feeling? Turn on the Happiness layer (press 6) and have a look around.', done: 'Mostly sunny moods. Lovely.' },
  ];
  const SALES_QUESTS = [
    { id: 'bank', title: 'Visit a key account', type: 'visit', target: 'credit-union', xp: 150, intro: 'A long-standing customer would love a quick check-in. Can you find the credit union?', done: 'Check-in done. They said you made their week!' },
    { id: 'sights', title: 'Meet three customers', type: 'visitCount', count: 3, xp: 150, intro: 'Say hello to any three buildings. Click one to step inside its story.', done: 'You are practically on first-name terms with the whole street.' },
    { id: 'hall', title: 'Win over the town office', type: 'visit', target: 'cityhall', xp: 150, intro: 'City Hall has questions about its service plan. Head over and see how you can help.', done: 'A friendly chat and a promising next step. Nicely done.' },
    { id: 'traffic', title: 'Chase the delays', type: 'layer', layer: 'traffic', xp: 100, intro: 'A few orders are running late near the roundabout. Turn on Delivery delays (press 7) and have a look.', done: 'Found them. The circle is where deliveries love to dawdle.' },
    { id: 'network', title: 'Check the network', type: 'layer', layer: 'water', xp: 100, intro: 'Everything runs on the network. Turn on the Network layer (press 2) and see which links are green and which need a hand.', done: 'Green is good. Red gets a phone call.' },
    { id: 'tickets', title: 'Clear the queue', type: 'layer', layer: 'tickets', xp: 100, intro: 'Support is busy today. Turn on Support tickets (press 9) and spot where the cases are piling up.', done: 'Now you know where a helping hand goes the furthest.' },
    { id: 'leads', title: 'Spot the next big deal', type: 'layer', layer: 'leads', xp: 100, intro: 'Some neighbours are asking about upgrades. Turn on Sales opportunities (press 0) and follow the glow.', done: 'Plenty of promising conversations waiting out there.' },
    { id: 'churn', title: 'Keep a customer', type: 'layer', layer: 'churn', xp: 100, intro: 'A few customers might be thinking about leaving. Turn on Churn risk (press C) and see who could use a call.', done: 'A quick, kind check-in goes a long way.' },
    { id: 'mood', title: 'Take the pulse', type: 'layer', layer: 'happiness', xp: 100, intro: 'How happy are your customers? Turn on Customer satisfaction (press 6) and have a look around.', done: 'Mostly sunny moods. Lovely.' },
    { id: 'night', title: 'Night owl', type: 'night', xp: 100, intro: 'Support never really sleeps. Open the Sky panel and slide the clock to the evening.', done: 'Look at those windows glow.' },
    { id: 'rain', title: 'Rain check', type: 'weather', weather: 'rain', xp: 100, intro: 'Bring in some weather. Open the Sky panel and pick rain.', done: 'Umbrellas out, everybody.' },
    { id: 'care', title: 'Care and community', type: 'visitCategory', category: 'medical', count: 3, xp: 200, intro: 'Three care accounts keep this town healthy. Can you find them all?', done: 'Healthy accounts, happy customers.' },
  ];

  // ------------------------------------------------------------------------------------------------ presets
  // Layer text keys: label, desc, low, high, note, unit, items[] (legend line/swatch names, in order), status (true = green/red status colours),
  // hidden (true = layer not offered). Everything is optional: whatever a preset leaves out falls back to the base layer in overlay-data.js.
  const SALES = {
    id: 'sales-support', name: 'Sales & support', builtin: true,
    blurb: 'Customers, satisfaction, sales against goal, delivery delays, network status, tickets, leads and churn risk.',
    labels: { population: 'Customers', happiness: 'Customer satisfaction', budget: 'Monthly sales', modules: 'Course' },
    stats: {
      population: { short: 'customers', tip: 'Customers served across town, from the same simulated data as the layers' },
      happiness: { short: 'CSAT', unit: '%', tip: 'Customer satisfaction (CSAT), weighted by customers' },
      budget: { short: 'sales', mode: 'goal', tip: 'Sales this month against the monthly goal' },
    },
    groups: { utilities: 'Network & service', people: 'Customers', movement: 'Delivery & segments', sales: 'Sales & support' },
    layers: {
      power: { label: 'Service coverage', desc: 'Signal strength from the core hub and relays', items: ['Backhaul link', 'Local link', 'Core hub'], low: 'Weak', high: 'Strong', note: 'Signal strength, 0–100%', unit: '% signal' },
      water: { label: 'Network', desc: 'Backbone lines, hubs and nodes: green is healthy, red is an outage', items: ['Healthy backbone', 'Outage', 'Hub / node'], status: true, unit: 'links' },
      sewer: { label: 'Network (secondary)', desc: 'Not used in this theme', hidden: true },
      population: { label: 'Customer density', desc: 'Where your customers live and work, as a heat map and bars', low: 'Sparse', high: 'Dense', note: 'Bars: customers per building', unit: 'customers' },
      value: { label: 'Account value', desc: 'Monthly recurring value of each account', low: 'Low', high: 'High', note: 'Index 0–100', unit: '/ 100' },
      happiness: { label: 'Customer satisfaction', desc: 'CSAT: service quality and on-time delivery against open issues', low: 'Frustrated', high: 'Delighted', note: 'CSAT, 0–100', unit: '%' },
      traffic: { label: 'Delivery delays', desc: 'Animated order flow and late-order hot spots along the routes', low: 'On time', high: 'Running late', note: 'Streaks slow down and bunch up where orders run late', unit: '% late' },
      zoning: { label: 'Customer segments', desc: 'Households · small business · public sector · enterprise', unit: '' },
      tickets: { label: 'Support tickets', desc: 'Open cases per building, as a heat map', low: 'None', high: 'Busy', note: 'Bars: open tickets per building', unit: 'tickets' },
      leads: { label: 'Sales opportunities', desc: 'Open leads, shown as glowing beacons', low: 'Few', high: 'Hot', note: 'Beacon height: open leads', unit: 'leads' },
      churn: { label: 'Churn risk', desc: 'Customers who might be thinking of leaving', low: 'Settled', high: 'At risk', note: 'Estimated chance of leaving, 0–100%', unit: '%' },
    },
    zones: { residential: 'Households', commercial: 'Small business', civic: 'Public sector', industrial: 'Enterprise & logistics' },
    names: { substation: 'Core hub', 'water-plant': 'Main hub', pump: 'Relay hub', 'water-tower': 'Edge hub', outage: 'Outage' },
    fields: {
      residents: 'Customers served', workers: 'Team members', value: 'Account value index (0–100)', happiness: 'Customer satisfaction (%)',
      tickets: 'Open tickets', late: 'Late orders (%)', signal: 'Signal strength (%)', bandwidth: 'Bandwidth (Mbps)', leads: 'Open leads', churn: 'Churn risk (%)',
    },
    economyLabels: { startingBalance: '', taxPerResident: 'Sales per customer ($/mo)', taxPerWorker: 'Sales per business seat ($/mo)', upkeepPerRoadMetre: '', upkeepPerUtility: '', visitBonus: 'Bonus per account explored ($)', monthlyGoal: 'Monthly sales goal ($)' },
    economy: { startingBalance: 0, taxPerResident: 1150, taxPerWorker: 95, upkeepPerRoadMetre: 0, upkeepPerUtility: 0, visitBonus: 1300, monthlyGoal: 500000 },
    card: ['customers', 'account', 'csat', 'tickets', 'delivery', 'plan', 'signal'],
    tour: [
      { t: 'Read the room', b: 'The bar up top shows {population}, {happiness} and {budget}. Open Data layers (G) to see delivery delays, the network, support tickets, sales opportunities and churn risk on the map.' },
    ],
    quests: SALES_QUESTS,
  };
  const CLASSIC = {
    id: 'classic', name: 'Classic town', builtin: true,
    blurb: 'The original town wording: population, happiness, budget, traffic, water, sewer and power.',
    labels: { population: 'Population', happiness: 'Happiness', budget: 'Budget', modules: 'Course' },
    stats: { population: { short: 'pop', tip: 'Residents, from the same simulated data as the layers' }, happiness: { short: 'happy', unit: '%', tip: 'Average happiness, weighted by residents' }, budget: { short: 'budget', mode: 'balance', tip: 'Town purse and monthly balance' } },
    groups: { utilities: 'Utilities', people: 'People & places', movement: 'Movement & land', sales: 'Sales & support' },
    layers: { tickets: { hidden: true }, leads: { hidden: true }, churn: { hidden: true } },
    zones: {}, names: {},
    fields: { residents: 'Residents', workers: 'Workers', value: 'Property value', happiness: 'Happiness' },
    economyLabels: { startingBalance: 'Starting balance ($)', taxPerResident: 'Tax per resident ($/mo)', taxPerWorker: 'Tax per worker ($/mo)', upkeepPerRoadMetre: 'Road upkeep ($/m/mo)', upkeepPerUtility: 'Utility upkeep ($/mo)', visitBonus: 'Community bonus per visit ($)' },
    economy: Object.assign({}, OLD_ECONOMY),
    card: ['residents', 'value', 'happiness', 'utilities', 'traffic'],
    tour: [],
    quests: CLASSIC_QUESTS,
  };
  const PRESETS = { 'sales-support': SALES, classic: CLASSIC };
  // the original wording of every layer: the fallback behind any preset, and the placeholder text in the admin
  const LAYER_IDS = ['power', 'water', 'sewer', 'population', 'value', 'happiness', 'traffic', 'zoning', 'tickets', 'leads', 'churn'];
  const BASE_TEXT = {
    power: { label: 'Power grid', desc: 'Substation, poles and feeder lines', items: ['Trunk line', 'Feeder / service drop', 'Substation'] },
    water: { label: 'Water mains', desc: 'Pipes under an x-ray ground, valves, hydrants', items: ['Water main', 'Service pipe', 'Plant / valve / hydrant'] },
    sewer: { label: 'Sewer', desc: 'Gravity mains, manholes, treatment plant', items: ['Sewer main', 'Lateral', 'Plant / manhole'] },
    population: { label: 'Population', desc: 'Resident density heat map and bars', low: 'Sparse', high: 'Dense', note: 'Bars: residents per building' },
    value: { label: 'Property value', desc: 'Simulated land value index', low: 'Low', high: 'High', note: 'Index 0–100' },
    happiness: { label: 'Happiness', desc: 'Parks, noise and traffic vs. amenities', low: 'Unhappy', high: 'Delighted', note: 'Index 0–100' },
    traffic: { label: 'Traffic', desc: 'Animated flow and congestion hot spots', low: 'Free flow', high: 'Jammed', note: 'Streaks slow down and bunch up as load rises' },
    zoning: { label: 'Land use', desc: 'Residential · commercial · civic · industrial' },
    tickets: { label: 'Support tickets', desc: 'Open cases per building, as a heat map', low: 'None', high: 'Busy', note: 'Bars: open tickets per building' },
    leads: { label: 'Sales opportunities', desc: 'Open leads, shown as glowing beacons', low: 'Few', high: 'Hot', note: 'Beacon height: open leads' },
    churn: { label: 'Churn risk', desc: 'Customers who might be thinking of leaving', low: 'Settled', high: 'At risk', note: 'Estimated chance of leaving, 0–100%' },
  };
  const FIELD_KEYS = ['residents', 'workers', 'value', 'happiness', 'tickets', 'late', 'signal', 'bandwidth', 'leads', 'churn'];
  const FIELD_RANGE = { residents: [0, null], workers: [0, null], value: [0, 100], happiness: [0, 100], tickets: [0, null], late: [0, 100], signal: [0, 100], bandwidth: [0, null], leads: [0, null], churn: [0, 100] };

  // ------------------------------------------------------------------------------------------------ helpers
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const cleanStr = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  /** Sparse text overrides from the city: only known keys, only short strings. */
  function cleanOverrides(o) {
    const out = {};
    if (!isObj(o)) return out;
    if (typeof o.preset === 'string' && PRESETS[o.preset]) out.preset = o.preset;
    const maps = { groups: 40, zones: 40, names: 40, fields: 48 };
    for (const k in maps) if (isObj(o[k])) { out[k] = {}; for (const key of Object.keys(o[k]).slice(0, 40)) { const s = cleanStr(o[k][key], maps[k]); if (s) out[k][key] = s; } }
    if (isObj(o.layers)) {
      out.layers = {};
      for (const id of Object.keys(o.layers).slice(0, 24)) {
        const l = o.layers[id]; if (!isObj(l) || !/^[a-z0-9-]{1,24}$/.test(id)) continue;
        const c = {};
        for (const [k, max] of [['label', 32], ['desc', 120], ['low', 24], ['high', 24], ['note', 80], ['unit', 16]]) { const s = cleanStr(l[k], max); if (s) c[k] = s; }
        if (Array.isArray(l.items)) c.items = l.items.slice(0, 6).map((s) => cleanStr(s, 40) || '');
        if (typeof l.hidden === 'boolean') c.hidden = l.hidden;
        if (Object.keys(c).length) out.layers[id] = c;
      }
    }
    if (isObj(o.stats)) {
      out.stats = {};
      for (const k of ['population', 'happiness', 'budget']) if (isObj(o.stats[k])) { const c = {}; for (const [kk, max] of [['short', 12], ['tip', 120], ['unit', 8]]) { const s = cleanStr(o.stats[k][kk], max); if (s) c[kk] = s; } if (Object.keys(c).length) out.stats[k] = c; }
    }
    return out;
  }

  /** The merged theme for a city: preset first, then the city's own overrides (labels, theme.*). Pure; safe to call any time. */
  function resolve(city) {
    city = isObj(city) ? city : {};
    const th = cleanOverrides(city.theme), base = PRESETS[th.preset || DEFAULT_ID] || SALES, t = clone(base);
    for (const k of ['groups', 'zones', 'names', 'fields']) Object.assign(t[k] = t[k] || {}, th[k] || {});
    for (const id in (th.layers || {})) t.layers[id] = Object.assign({}, t.layers[id] || {}, th.layers[id]);
    for (const k in (th.stats || {})) t.stats[k] = Object.assign({}, t.stats[k] || {}, th.stats[k]);
    if (isObj(city.labels)) for (const k of ['population', 'happiness', 'budget', 'modules']) { const s = cleanStr(city.labels[k], 24); if (s) t.labels[k] = s; }
    t.preset = base.id;
    return t;
  }

  /** Older city files (schema 1 or 2) keep their numbers and custom wording; untouched defaults take the new default theme. */
  function migrate(city) {
    if (!isObj(city)) return city;
    const c = clone(city);
    if (c.schema >= 3 && isObj(c.theme)) return c;
    const base = SALES;
    c.schema = 3; c.theme = Object.assign({ preset: base.id }, isObj(c.theme) ? c.theme : {});
    // labels: the old defaults are dropped (so the theme's words show), anything someone typed is kept
    if (isObj(c.labels) && !Array.isArray(c.labels)) { for (const k of Object.keys(OLD_LABELS)) if (typeof c.labels[k] === 'string' && c.labels[k].trim().toLowerCase() === OLD_LABELS[k].toLowerCase()) delete c.labels[k]; } else c.labels = {};
    // quests: the untouched built-in list becomes the sales list; a hand-edited list stays exactly as it was
    const q = Array.isArray(c.quests) ? c.quests : null;
    const same = q && q.length === CLASSIC_QUESTS.length && q.every((x, i) => x && x.id === CLASSIC_QUESTS[i].id && x.title === CLASSIC_QUESTS[i].title && x.intro === CLASSIC_QUESTS[i].intro);
    if (!q || same) c.quests = clone(base.quests);
    // economy: untouched defaults become the sales figures; custom numbers stay (and keep their old meaning)
    const e = isObj(c.economy) ? c.economy : (c.economy = {});
    const untouched = Object.keys(OLD_ECONOMY).every((k) => e[k] == null || e[k] === OLD_ECONOMY[k]);
    if (untouched) Object.assign(e, base.economy); else if (e.monthlyGoal == null) e.monthlyGoal = base.economy.monthlyGoal;
    return c;
  }

  /** Apply a built-in preset's wording to a copy of the city (the admin's "Load wording"): theme, labels, quests, economy numbers. */
  function apply(city, id) {
    const p = PRESETS[id]; if (!p) return city;
    const c = clone(city);
    c.schema = 3; c.theme = { preset: p.id }; c.labels = {};
    c.quests = clone(p.quests);
    c.economy = Object.assign(isObj(c.economy) ? c.economy : {}, p.economy);
    return c;
  }

  const theme = { DEFAULT_ID, PRESETS, LAYER_IDS, BASE_TEXT, FIELD_KEYS, FIELD_RANGE, OLD_LABELS, OLD_ECONOMY, resolve, migrate, apply, cleanOverrides, clone };
  theme.reload = function (city) { const m = migrate(city || V.CITY || V.CITY_DEFAULT || {}); theme.city = m; theme.current = resolve(m); return theme.current; };
  theme.reload();   // theme.city: the migrated city (overlay-data reads its tuning from here); theme.current: the resolved wording
  V.theme = theme;
  if (typeof module !== 'undefined' && module.exports) module.exports = theme;
})(typeof window !== 'undefined' ? window : globalThis);
