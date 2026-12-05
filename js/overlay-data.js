/* overlay-data.js — configuration + simulated data for the SimCity-style data layers.
 *
 * This is the ONE module to touch when the layers should be driven by real content. Everything here is pure data
 * (no three.js): it reads js/layout.js (categories, roads, lots, buildings), derives a deterministic fictional town
 * model from a fixed seed, and returns plain objects that js/overlays.js turns into geometry, textures and UI.
 *
 *   V.overlayData.LAYERS            layer config (id, label, group, colour, legend, hotkey)  <- edit to add/rename layers
 *   V.overlayData.simulate()        -> data (cached)  { buildings, roads, hotspots, power, water, sewer }
 *   V.overlayData.setProvider(fn)   fn(simulatedData, layout) may return replacement/merged data (e.g. from a real feed);
 *                                   call it BEFORE the first layer is switched on (or call V.overlays.refresh()).
 *
 * v8: every label, legend entry and unit comes from the theme (js/theme.js), so the same layers read as 'Delivery delays' or 'Traffic'.
 *
 * Data contract (all coordinates are world metres, [x, z]):
 *   buildings[id] = { zone, residents, workers, daytime, value 0-100, happiness 0-100, powerKw, waterM3, trips, traffic 0-1,
 *                     v8: tickets, leads, late 0-100, signal 0-100, churn 0-100, bandwidth Mbps, acct $k/mo, plan, delivery }
 *   network       = { outages:[{road,name,pts,x,z,near}], downNodes:[[x,z]..], links, healthy }   (v8: status red/green on the backbone)
 *   roads[]       = { id, name, cls:'arterial'|'collector'|'local', closed, pts:[[x,z]..], s:[metres..], load:[0-1..] }
 *   hotspots[]    = { name, x, z, load }
 *   power         = { substation:{x,z,w,d}, poles:[{x,z,road,trunk}], lines:[{kind:'trunk'|'feeder'|'link'|'drop', pts:[[x,z,y]..]}] }
 *   water / sewer = { facilities:[{id,label,x,z,w,d}], mains:[{pts, kind:'main'|'service'}], nodes:[[x,z]..] (valves / manholes), hydrants:[[x,z]..] }
 * Everything is generic and fictional.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const L = V.layout;
  // Tuning from the editable city (data/city.json -> overlay): seed + simple scales/biases on the simulated numbers.
  const TUNE = Object.assign({ seed: 7351, residentsScale: 1, workersScale: 1, trafficScale: 1, valueBias: 0, happinessBias: 0 }, ((V.theme && V.theme.city) || V.CITY || V.CITY_DEFAULT || {}).overlay || {});
  const TH = (V.theme && V.theme.current) || { layers: {}, groups: {}, zones: {}, names: {}, labels: {} };
  const SEED = Math.floor(+TUNE.seed) || 7351;

  // ---- layer configuration (colours: creativeitches accents; green/red are never used) ---------------------------
  const GROUPS = [
    { id: 'utilities', label: TH.groups.utilities || 'Utilities' },
    { id: 'people', label: TH.groups.people || 'People & places' },
    { id: 'movement', label: TH.groups.movement || 'Movement & land' },
    { id: 'sales', label: TH.groups.sales || 'Sales & support' },
  ];
  const RAMPS = {
    density:   ['#2a1b4d', '#8b5cf6', '#d946ef', '#fb923c', '#fde68a'],
    value:     ['#1e1b4b', '#6366f1', '#a78bfa', '#f472b6', '#facc15'],
    happiness: ['#334155', '#3b82f6', '#22d3ee', '#a5f3fc', '#f9a8d4'],
    traffic:   ['#22d3ee', '#facc15', '#ea580c', '#d946ef'],
    signal:    ['#312e81', '#6366f1', '#22d3ee', '#a5f3fc', '#f0fdfa'],
    tickets:   ['#1e1b4b', '#6366f1', '#d946ef', '#fb923c', '#fde68a'],
    leads:     ['#164e63', '#22d3ee', '#a78bfa', '#f0abfc', '#fde68a'],
    churn:     ['#334155', '#8b5cf6', '#d946ef', '#fb923c', '#fde68a'],
  };
  const STATUS = { ok: '#22c55e', okPale: '#86efac', down: '#ef4444', downPale: '#fca5a5' };   // v8: the ONLY green and red in the app: network status
  const ZONES = {
    residential: { label: TH.zones.residential || 'Residential',            color: '#a5b4fc' },
    commercial:  { label: TH.zones.commercial || 'Commercial',             color: '#d946ef' },
    civic:       { label: TH.zones.civic || 'Civic & institutional',  color: '#3b82f6' },
    industrial:  { label: TH.zones.industrial || 'Industrial, auto & works', color: '#facc15' },
  };
  const ZONE_OF = { residential: 'residential', retail: 'commercial', food: 'commercial', hospitality: 'commercial', finance: 'commercial',
    fitness: 'commercial', services: 'commercial', medical: 'civic', education: 'civic', civic: 'civic', utility: 'industrial', auto: 'industrial', construction: 'industrial' };

  const BASE_LAYERS = [
    { id: 'power',      key: '1', group: 'utilities', label: 'Power grid',       desc: 'Substation, poles and feeder lines', color: '#facc15', underground: false,
      legend: { type: 'lines', items: [{ color: '#facc15', label: 'Trunk line', w: 3 }, { color: '#fde68a', label: 'Feeder / service drop', w: 1.5 }, { color: '#facc15', label: 'Substation', dot: true }] } },
    { id: 'water',      key: '2', group: 'utilities', label: 'Water mains',      desc: 'Pipes under an x-ray ground, valves, hydrants', color: '#22d3ee', underground: true,
      legend: { type: 'lines', items: [{ color: '#22d3ee', label: 'Water main', w: 3 }, { color: '#a5f3fc', label: 'Service pipe', w: 1.5, dash: true }, { color: '#22d3ee', label: 'Plant / valve / hydrant', dot: true }] } },
    { id: 'sewer',      key: '3', group: 'utilities', label: 'Sewer',            desc: 'Gravity mains, manholes, treatment plant', color: '#a78bfa', underground: true,
      legend: { type: 'lines', items: [{ color: '#a78bfa', label: 'Sewer main', w: 3, dash: true }, { color: '#ddd6fe', label: 'Lateral', w: 1.5, dash: true }, { color: '#a78bfa', label: 'Plant / manhole', dot: true }] } },
    { id: 'population', key: '4', group: 'people', label: 'Population',         desc: 'Resident density heat map and bars', color: '#d946ef',
      legend: { type: 'ramp', stops: RAMPS.density, low: 'Sparse', high: 'Dense', note: 'Bars: residents per building' } },
    { id: 'value',      key: '5', group: 'people', label: 'Property value',      desc: 'Simulated land value index', color: '#8b5cf6',
      legend: { type: 'ramp', stops: RAMPS.value, low: 'Low', high: 'High', note: 'Index 0–100' } },
    { id: 'happiness',  key: '6', group: 'people', label: 'Happiness',           desc: 'Parks, noise and traffic vs. amenities', color: '#f472b6',
      legend: { type: 'ramp', stops: RAMPS.happiness, low: 'Unhappy', high: 'Delighted', note: 'Index 0–100' } },
    { id: 'traffic',    key: '7', group: 'movement', label: 'Traffic',           desc: 'Animated flow and congestion hot spots', color: '#ea580c', animated: true,
      legend: { type: 'ramp', stops: RAMPS.traffic, low: 'Free flow', high: 'Jammed', note: 'Streaks slow down and bunch up as load rises' } },
    { id: 'zoning',     key: '8', group: 'movement', label: 'Land use',          desc: 'Residential · commercial · civic · industrial', color: '#3b82f6',
      legend: { type: 'swatches', items: Object.keys(ZONES).map((k) => ({ color: ZONES[k].color, label: ZONES[k].label })) } },
    // v8: three layers for the sales & support theme (the Classic town theme hides them)
    { id: 'tickets',    key: '9', group: 'sales', label: 'Support tickets',      desc: 'Open cases per building, as a heat map', color: '#fb923c',
      legend: { type: 'ramp', stops: RAMPS.tickets, low: 'None', high: 'Busy', note: 'Bars: open tickets per building' } },
    { id: 'leads',      key: '0', group: 'sales', label: 'Sales opportunities',  desc: 'Open leads, shown as glowing beacons', color: '#22d3ee',
      legend: { type: 'ramp', stops: RAMPS.leads, low: 'Few', high: 'Hot', note: 'Beacon height: open leads' } },
    { id: 'churn',      key: 'c', group: 'sales', label: 'Churn risk',           desc: 'Customers who might be thinking of leaving', color: '#d946ef',
      legend: { type: 'ramp', stops: RAMPS.churn, low: 'Settled', high: 'At risk', note: 'Estimated chance of leaving, 0–100%' } },
  ];
  /** Apply the theme's words to one base layer (label, description, legend text, unit; hidden layers are dropped below). */
  function themed(base) {
    const o = TH.layers[base.id] || {}, l = Object.assign({}, base, { baseLabel: base.label, unit: o.unit || '', status: !!o.status });
    for (const k of ['label', 'desc']) if (o[k]) l[k] = o[k];
    const lg = Object.assign({}, base.legend);
    if (o.low && lg.type === 'ramp') lg.low = o.low;
    if (o.high && lg.type === 'ramp') lg.high = o.high;
    if (o.note) lg.note = o.note;
    if (lg.items) lg.items = lg.items.map((it, i) => Object.assign({}, it, o.items && o.items[i] ? { label: o.items[i] } : {}));
    if (o.status && base.id === 'water') { lg.items = lg.items.map((it, i) => Object.assign({}, it, [{ color: STATUS.ok }, { color: STATUS.down }, { color: STATUS.okPale }][i] || {})); lg.items[1].dash = false; }
    if (base.id === 'power' && o.low) { lg.ramp = { stops: RAMPS.signal, low: o.low, high: o.high || 'Strong' }; }
    l.legend = lg; return l;
  }
  const LAYERS = BASE_LAYERS.filter((b) => !(TH.layers[b.id] || {}).hidden).map(themed);

  // ---- small helpers -----------------------------------------------------------------------------------------------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  function polyLen(pts) { let l = 0; for (let i = 0; i < pts.length - 1; i++) l += dist(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); return l; }
  function cumulative(pts) { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])); return s; }
  /** Resample a polyline so no segment is longer than `step` (keeps the original corners). */
  function densify(pts, step) {
    const out = [pts[0].slice()];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(dist(a[0], a[1], b[0], b[1]) / step));
      for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  }
  /** Point + unit tangent at distance s along a polyline. */
  function at(pts, s) {
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz);
      if (s <= l || i === pts.length - 2) { const t = l ? Math.min(s, l) / l : 0; return { x: pts[i][0] + dx * t, z: pts[i][1] + dz * t, dx: l ? dx / l : 1, dz: l ? dz / l : 0 }; }
      s -= l;
    }
  }
  /** Offset a polyline sideways (positive = right-hand side of travel on a +Z-south map). */
  function offsetPoly(pts, off) {
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      return [p[0] + -dz * off, p[1] + dx * off];
    });
  }
  function nearestOnPoly(pts, x, z) {
    let best = { d: Infinity, x: 0, z: 0, s: 0 }, acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      const t = l2 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0, px = ax + dx * t, pz = az + dz * t, d = dist(x, z, px, pz);
      if (d < best.d) best = { d, x: px, z: pz, s: acc + l * t, seg: i };
      acc += l;
    }
    return best;
  }
  function segIntersect(a, b, c, d) {
    const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
  }
  /** Smooth 1-D value noise from the seeded rng: returns f(s) in [-1, 1]. */
  function noise1(rand, spacing) {
    const tab = []; for (let i = 0; i < 64; i++) tab.push(rand() * 2 - 1);
    return (s) => { const u = s / spacing, i = Math.floor(u), f = u - i, w = f * f * (3 - 2 * f); return tab[((i % 64) + 64) % 64] * (1 - w) + tab[(((i + 1) % 64) + 64) % 64] * w; };
  }

  // ---- the simulation ------------------------------------------------------------------------------------------------
  let cache = null, provider = null;

  function simulate() {
    if (cache) return cache;
    const rand = V.rng(SEED);
    const B = L.BUILDINGS, rects = B.map((b) => L.rectOf(b));
    const blocked = (x, z, m) => { for (const r of rects) if (x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m) return true; return false; };
    const blockedLot = (x, z, m) => { for (const l of L.LOTS) { const r = L.lotRect(l); if (x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m) return true; } return false; };

    // ---- per-building model
    const WORK_DENS = { shop: 38, office: 24, hospital: 22, hotel: 55, bank: 30, cityhall: 28, law: 28, church: 90, gas: 60, garage: 45, gym: 45, daycare: 40, playground: 400, school: 40, chinese: 28, carlotoffice: 40, watertower: 600, construction: 80, house: 0, apartment: 0 };
    const POWER_K = { house: 0.05, apartment: 0.045, office: 0.09, hospital: 0.15, hotel: 0.08, shop: 0.07, gym: 0.1, gas: 0.12, school: 0.06, chinese: 0.14, bank: 0.07, cityhall: 0.07, law: 0.07, church: 0.04, garage: 0.09, daycare: 0.06, playground: 0.01, carlotoffice: 0.06, watertower: 0.05, construction: 0.08 };
    const TRIPS = { shop: 1.0, office: 1.5, hospital: 2.4, hotel: 1.6, bank: 0.9, cityhall: 1.1, law: 0.6, church: 0.8, gas: 1.3, garage: 0.8, gym: 0.9, daycare: 1.2, playground: 0.5, school: 1.8, chinese: 1.2, carlotoffice: 0.8, watertower: 0.05, construction: 0.9, house: 0.2, apartment: 0.9 };
    const BASE_VALUE = { finance: 70, civic: 62, hospitality: 78, medical: 66, retail: 58, food: 55, residential: 58, auto: 40, construction: 34, utility: 28, education: 56, fitness: 52, services: 58 };
    const b = {};
    const stats = {};
    for (const r of B) {
      const area = r.w * r.d, floors = Math.max(1, Math.round(r.h / 3.4));
      let residents = 0;
      if (r.style === 'house') residents = 3 + Math.floor(rand() * 3);
      else if (r.style === 'apartment') residents = Math.round(floors * Math.max(2, Math.round(area / 80)) * 2.1);
      else if (r.style === 'hotel') residents = 70 + Math.floor(rand() * 20);
      else if (r.style === 'hospital') residents = 40 + Math.floor(rand() * 10);
      const workers = WORK_DENS[r.style] ? Math.max(2, Math.round(area * floors / WORK_DENS[r.style])) : 0;
      const trips = (TRIPS[r.style] || 0.7) * Math.sqrt(area) / 6;
      const water = residents * 0.15 + workers * 0.05 + (r.style === 'hospital' ? 9 : r.style === 'hotel' ? 7 : r.style === 'chinese' || r.style === 'gym' ? 3 : 0) + (r.style === 'playground' ? 1 : 0);
      stats[r.id] = { rec: r, zone: ZONE_OF[r.type] || 'commercial', residents, workers, trips, daytime: Math.round(residents * 0.45 + workers + trips * 4),
        powerKw: +(area * floors * (POWER_K[r.style] || 0.07)).toFixed(1), waterM3: +water.toFixed(1), cx: (L.rectOf(r).minX + L.rectOf(r).maxX) / 2, cz: (L.rectOf(r).minZ + L.rectOf(r).maxZ) / 2 };
    }

    // ---- roads: classes, samples, traffic load
    const CLASS = { roundabout: 'arterial', 'main-e': 'arterial', 'main-w': 'arterial', 'main-s': 'arterial', 'diag-ne': 'collector', 'diag-nw': 'collector', maple: 'collector', oak: 'collector', 'west-st': 'collector', 'east-st': 'collector', orchard: 'local' };
    const CLASS_BASE = { arterial: 0.62, collector: 0.4, local: 0.12 };
    const roads = [];
    for (const r of L.ROADS) {
      let pts, closed = false;
      if (r.kind === 'ring') { pts = []; for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; pts.push([r.cx + Math.cos(a) * r.r, r.cz + Math.sin(a) * r.r]); } closed = true; }
      else pts = densify(r._pts || (r._pts = L.samplePolyline(r)), 3);
      roads.push({ id: r.id, name: r.name, cls: CLASS[r.id] || 'collector', width: r.width, closed, ring: r.kind === 'ring', src: r, pts, s: cumulative(pts), load: [] });
    }
    const tripAt = (x, z) => { let t = 0; for (const k in stats) { const s = stats[k], d2 = (x - s.cx) ** 2 + (z - s.cz) ** 2; if (d2 < 3600) t += s.trips * Math.exp(-d2 / (2 * 24 * 24)); } return t; };
    const raw = [];
    for (const r of roads) { const nz = noise1(rand, 38); r.raw = r.pts.map((p, i) => ({ t: tripAt(p[0], p[1]), c: Math.exp(-Math.hypot(p[0], p[1]) / 95), n: nz(r.s[i]) })); r.raw.forEach((q) => raw.push(q.t)); }
    raw.sort((a, c) => a - c); const tNorm = raw[Math.floor(raw.length * 0.92)] || 1;
    for (const r of roads) {
      const vals = r.raw.map((q) => CLASS_BASE[r.cls] * 0.5 + 0.5 * Math.min(1.1, q.t / tNorm) + 0.22 * q.c + 0.07 * q.n + (r.ring ? 0.22 : 0));
      // light smoothing along the road
      r.load = vals.map((v, i) => clamp((vals[Math.max(0, i - 2)] + vals[Math.max(0, i - 1)] + v * 2 + vals[Math.min(vals.length - 1, i + 1)] + vals[Math.min(vals.length - 1, i + 2)]) / 6, 0.04, 0.99));
      delete r.raw;
    }
    const loadNear = (x, z, maxD) => { let best = 0; for (const r of roads) for (let i = 0; i < r.pts.length; i++) { const d = dist(x, z, r.pts[i][0], r.pts[i][1]); if (d < maxD) best = Math.max(best, r.load[i] * (1 - d / (maxD * 1.6))); } return best; };

    // ---- intersections -> traffic hot spots
    const lineRoads = roads.filter((r) => !r.ring), ring = roads.find((r) => r.ring);
    const crossings = [];
    for (let i = 0; i < lineRoads.length; i++) for (let j = i + 1; j < lineRoads.length; j++) {
      const A = lineRoads[i], C = lineRoads[j]; let hit = null;
      for (let a = 0; a < A.pts.length - 1 && !hit; a++) for (let c = 0; c < C.pts.length - 1 && !hit; c++) hit = segIntersect(A.pts[a], A.pts[a + 1], C.pts[c], C.pts[c + 1]);
      if (hit) crossings.push({ x: hit[0], z: hit[1], a: A, b: C });
    }
    if (ring) for (const r of lineRoads) for (const end of [r.pts[0], r.pts[r.pts.length - 1]]) if (Math.abs(Math.hypot(end[0] - ring.src.cx, end[1] - ring.src.cz) - ring.src.r) < ring.src.width) crossings.push({ x: end[0], z: end[1], a: ring, b: r, onRing: true });
    const hot = [];
    if (ring) hot.push({ name: ring.name, x: ring.src.cx, z: ring.src.cz, load: clamp(Math.max(...ring.load) + 0.04, 0, 1), r: ring.src.r + 6 });
    for (const c of crossings) {
      if (c.onRing) continue;
      const lo = loadNear(c.x, c.z, 14) + 0.06; hot.push({ name: c.a.name.replace(/ \(.*\)/, '') + ' × ' + c.b.name.replace(/ \(.*\)/, ''), x: c.x, z: c.z, load: clamp(lo, 0, 1), r: 9 });
    }
    hot.sort((a, c) => c.load - a.load);
    const hotspots = hot.slice(0, 5);

    // per-building traffic exposure (nearest road load) -> noise penalty / trips
    for (const k in stats) stats[k].traffic = clamp(loadNear(stats[k].cx, stats[k].cz, 26) * 1.3, 0, 1);

    // ---- value + happiness (index 0-100)
    const parks = B.filter((r) => r.style === 'playground' || r.style === 'church' || r.style === 'school' || r.style === 'daycare');
    for (const k in stats) {
      const s = stats[k], r = s.rec, c = Math.exp(-Math.hypot(s.cx, s.cz) / 85);
      let amen = 0; for (const p of parks) if (p !== r) amen += Math.exp(-dist(s.cx, s.cz, p.x, p.z) / 28);
      let ind = 0; for (const q of B) if (q !== r && (q.type === 'auto' || q.type === 'construction' || q.type === 'utility')) ind += Math.exp(-dist(s.cx, s.cz, q.x, q.z) / 22);
      const jitter = (rand() - 0.5) * 12;
      s.value = clamp(Math.round((BASE_VALUE[r.type] || 55) + 24 * c + 7 * Math.min(1, amen) - 12 * s.traffic - 6 * Math.min(1, ind) + jitter + (r.style === 'house' ? 6 : 0)), 5, 99);
      s.happiness = clamp(Math.round(66 + 16 * Math.min(1.2, amen) - 24 * s.traffic - 12 * Math.min(1, ind) + (r.style === 'house' ? 8 : 0) + (r.type === 'residential' ? 3 : 0) + (rand() - 0.5) * 12), 8, 98);
    }

    // ---- facility placement (deterministic search for open ground)
    const bnd = L.BOUNDS;
    function freeSpot(ax, az, w, d) {
      for (let rad = 0; rad < 90; rad += 2) {
        const n = Math.max(1, Math.round(rad * 0.7));
        for (let k = 0; k < n; k++) {
          const a = k / n * Math.PI * 2 + rad * 0.37, x = Math.round(ax + Math.cos(a) * rad), z = Math.round(az + Math.sin(a) * rad);
          if (x - w / 2 < bnd.minX + 6 || x + w / 2 > bnd.maxX - 6 || z - d / 2 < bnd.minZ + 6 || z + d / 2 > bnd.maxZ - 6) continue;
          let ok = true;
          for (const [dx, dz] of [[0, 0], [-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, -d / 2], [0, d / 2], [-w / 2, 0], [w / 2, 0]]) {
            if (blocked(x + dx, z + dz, 5) || blockedLot(x + dx, z + dz, 3) || L.roadClearance(x + dx, z + dz) < 5) { ok = false; break; }
          }
          if (ok) return { x, z, w, d };
        }
      }
      return { x: ax, z: az, w, d };
    }
    const place = (ax, az, w, d) => { const f = freeSpot(ax, az, w, d); rects.push({ minX: f.x - w / 2, maxX: f.x + w / 2, minZ: f.z - d / 2, maxZ: f.z + d / 2 }); return f; };
    const subst = place(-34, -40, 14, 10);
    const waterPlant = place(100, -64, 16, 12);
    const sewerPlant = place(-14, 100, 18, 12);
    const pump = place(78, -14, 8, 6);
    const wt = B.find((r) => r.style === 'watertower');

    // ---- helpers for networks
    const arter = (r) => r.cls === 'arterial';
    const linkPts = (a, b, y) => [[a[0], a[1], y], [b[0], b[1], y]];

    // ---- power
    const poles = [], lines = [];
    const POLE_OFF = 3.4, TOP = 7.2, TRUNK_TOP = 8.6;
    const polePts = new Map();
    for (const r of roads) {
      const pl = [];
      if (r.ring) {
        const rr = r.src.r + r.src.width / 2 + 3.2;
        for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2 + 0.2; pl.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, rot: Math.atan2(Math.sin(a), -Math.cos(a)) }); }
      } else {
        const len = r.s[r.s.length - 1];
        for (let s = 9; s < len - 5; s += 22) {
          const p = at(r.pts, s); let placed = null;
          for (const side of [-1, 1]) { const x = p.x + -p.dz * (r.width / 2 + POLE_OFF) * side, z = p.z + p.dx * (r.width / 2 + POLE_OFF) * side; if (!blocked(x, z, 1.2) && !blockedLot(x, z, 0.5) && x > bnd.minX && x < bnd.maxX && z > bnd.minZ && z < bnd.maxZ) { placed = { x, z, rot: Math.atan2(-p.dx, -p.dz) }; break; } }
          if (placed) pl.push(placed);
        }
      }
      const trunk = arter(r);
      pl.forEach((p) => { p.road = r.id; p.trunk = trunk; poles.push(p); });
      polePts.set(r.id, pl);
      const y = trunk ? TRUNK_TOP : TOP;
      if (pl.length > 1) { const pts = pl.map((p) => [p.x, p.z, y]); if (r.ring) pts.push(pts[0]); lines.push({ kind: trunk ? 'trunk' : 'feeder', pts }); }
    }
    const nearestPole = (x, z, maxD, onlyRoad) => { let best = null, bd = maxD; for (const p of poles) { if (onlyRoad && p.road !== onlyRoad) continue; const d = dist(x, z, p.x, p.z); if (d < bd) { bd = d; best = p; } } return best; };
    for (const c of crossings) {
      const pa = nearestPole(c.x, c.z, 26, c.a.id), pb = nearestPole(c.x, c.z, 26, c.b.id);
      if (pa && pb && pa !== pb) lines.push({ kind: pa.trunk || pb.trunk ? 'trunk' : 'link', pts: linkPts([pa.x, pa.z], [pb.x, pb.z], pa.trunk && pb.trunk ? TRUNK_TOP : TOP) });
    }
    const sp = nearestPole(subst.x, subst.z, 200);
    if (sp) lines.push({ kind: 'trunk', pts: [[subst.x, subst.z, 6.5], [(subst.x + sp.x) / 2, (subst.z + sp.z) / 2 + 0.01, 7.6], [sp.x, sp.z, sp.trunk ? TRUNK_TOP : TOP]] });
    for (const k in stats) {
      const s = stats[k], p = nearestPole(s.cx, s.cz, 44); if (!p) continue;
      lines.push({ kind: 'drop', pts: [[p.x, p.z, TOP - 0.6], [s.cx, s.cz, s.rec._bbox ? s.rec._bbox.max[1] + 0.6 : s.rec.h + 1]] });
    }
    const power = { substation: subst, poles, lines };

    // ---- water + sewer
    function pipes(side, offBase, kindOffsets) {
      const mains = [], nodes = [], hyd = [];
      for (const r of roads) {
        const pts = r.ring ? r.pts.map((p) => { const a = Math.atan2(p[1] - r.src.cz, p[0] - r.src.cx), rr = r.src.r + side * offBase; return [r.src.cx + Math.cos(a) * rr, r.src.cz + Math.sin(a) * rr]; }) : offsetPoly(r.pts, side * offBase);
        mains.push({ pts, kind: 'main', road: r.id, cls: r.cls });
        const len = polyLen(pts);
        for (let s = kindOffsets.first; s < len - 4; s += kindOffsets.step) { const p = at(pts, s); nodes.push([p.x, p.z]); }
        if (kindOffsets.hydrants) for (let s = 24; s < len - 6; s += 54) { const p = at(r.pts, s), off = (r.width / 2 + 1.1) * side; const x = p.x + -p.dz * off, z = p.z + p.dx * off; if (!blocked(x, z, 0.6)) hyd.push([x, z]); }
      }
      const services = [];
      for (const k in stats) {
        const s = stats[k]; let best = null;
        for (const r of roads) { const q = nearestOnPoly(r.pts, s.cx, s.cz); if (!best || q.d < best.q.d) best = { r, q }; }
        const { r, q } = best, tan = at(r.pts, q.s);
        const sx = q.x + -tan.dz * side * offBase, sz = q.z + tan.dx * side * offBase;
        services.push({ pts: [[sx, sz], [s.cx, s.cz]], kind: 'service' });
      }
      return { mains: mains.concat(services), nodes, hydrants: hyd };
    }
    const wp = pipes(+1, 2.3, { first: 14, step: 46, hydrants: true });
    const sp2 = pipes(-1, 2.3, { first: 10, step: 36, hydrants: false });
    const nearestMainPt = (net, x, z) => { let best = null; for (const m of net.mains) { if (m.kind !== 'main') continue; const q = nearestOnPoly(m.pts, x, z); if (!best || q.d < best.d) best = q; } return best; };
    const w1 = nearestMainPt(wp, waterPlant.x, waterPlant.z), w2 = nearestMainPt(wp, pump.x, pump.z);
    wp.mains.push({ pts: [[waterPlant.x, waterPlant.z], [w1.x, w1.z]], kind: 'main' }, { pts: [[pump.x, pump.z], [w2.x, w2.z]], kind: 'main' });
    if (wt) { const q = nearestMainPt(wp, wt.x, wt.z); wp.mains.push({ pts: [[wt.x, wt.z], [q.x, q.z]], kind: 'main' }); }
    const s1 = nearestMainPt(sp2, sewerPlant.x, sewerPlant.z); sp2.mains.push({ pts: [[s1.x, s1.z], [sewerPlant.x, sewerPlant.z]], kind: 'main' });
    const water = { facilities: [{ id: 'water-plant', label: 'Water treatment plant', ...waterPlant }, { id: 'pump', label: 'Pump station', ...pump }].concat(wt ? [{ id: 'water-tower', label: 'Water tower · storage', x: wt.x, z: wt.z, w: 8, d: 8, tower: true }] : []),
      mains: wp.mains, nodes: wp.nodes, hydrants: wp.hydrants };
    const sewer = { facilities: [{ id: 'sewer-plant', label: 'Wastewater plant', ...sewerPlant }], mains: sp2.mains, nodes: sp2.nodes, hydrants: [] };

    // ---- v8: network status (healthy / outage) on the backbone, from a separate seeded stream so nothing above moves
    const rn = V.rng(SEED ^ 0x6e37);
    const slicePoly = (pts, s0, s1) => { const out = [], tot = polyLen(pts); s0 = clamp(s0, 0, tot); s1 = clamp(s1, 0, tot); out.push(at(pts, s0)); let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) { const l = dist(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); if (acc + l > s0 && acc + l < s1) out.push({ x: pts[i + 1][0], z: pts[i + 1][1] }); acc += l; }
      out.push(at(pts, s1)); return out.map((p) => [p.x, p.z]); };
    const outages = [], downNodes = [];
    const backbone = water.mains.filter((m) => m.kind === 'main' && m.road);
    const wantOut = Math.min(2, backbone.length);
    for (let k = 0, tries = 0; k < wantOut && tries < 40; tries++) {
      const m = backbone[Math.floor(rn() * backbone.length)], len = polyLen(m.pts); if (len < 60 || outages.some((o) => o.road === m.road)) continue;
      const a = len * (0.2 + 0.5 * rn()), span = 22 + 16 * rn(), pts = slicePoly(m.pts, a, a + span), mid = at(m.pts, a + span / 2);
      let near = null, nd = 1e9; for (const q of Object.values(stats)) { const d = dist(mid.x, mid.z, q.cx, q.cz); if (d < nd) { nd = d; near = q; } }
      const rd = roads.find((r) => r.id === m.road);
      outages.push({ road: m.road, name: (rd ? rd.name.replace(/ \(.*\)/, '') : 'Backbone') + ' link', pts, x: mid.x, z: mid.z, near: near ? near.rec.id : null }); k++;
    }
    for (const n of water.nodes) for (const o of outages) if (nearestOnPoly(o.pts, n[0], n[1]).d < 3) { downNodes.push(n); break; }
    const network = { outages, downNodes, links: backbone.length, healthy: backbone.length - outages.length };

    // ---- city tuning + per-building overrides (admin dashboard)
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const rs = clamp(num(+TUNE.residentsScale, 1), 0, 10), ws = clamp(num(+TUNE.workersScale, 1), 0, 10), ts = clamp(num(+TUNE.trafficScale, 1), 0, 3);
    const vb = clamp(num(+TUNE.valueBias, 0), -100, 100), hb = clamp(num(+TUNE.happinessBias, 0), -100, 100);
    if (ts !== 1) { for (const r of roads) r.load = r.load.map((v) => clamp(v * ts, 0.02, 0.99)); for (const h of hotspots) h.load = clamp(h.load * ts, 0, 1); }
    for (const k in stats) {
      const s = stats[k], o = (s.rec && s.rec.statOverrides) || {};
      s.residents = Math.round(s.residents * rs); s.workers = Math.round(s.workers * ws);
      if (ts !== 1) s.traffic = clamp(s.traffic * ts, 0, 1);
      s.value = clamp(s.value + vb, 0, 100); s.happiness = clamp(s.happiness + hb, 0, 100);
      for (const f of ['residents', 'workers']) if (typeof o[f] === 'number' && isFinite(o[f]) && o[f] >= 0) s[f] = Math.round(o[f]);
      for (const f of ['value', 'happiness']) if (typeof o[f] === 'number' && isFinite(o[f])) s[f] = clamp(o[f], 0, 100);
      s.daytime = Math.round(s.residents * 0.45 + s.workers + s.trips * 4);
      // v8 sales & support model: all derived from the numbers above (plus a separate seeded stream), then per-building overrides win
      const r = s.rec, dSub = dist(s.cx, s.cz, subst.x, subst.z);
      s.late = clamp(Math.round(s.traffic * 100 * (0.7 + 0.5 * rn())), 0, 100);
      s.signal = clamp(Math.round(97 - 44 * (1 - Math.exp(-dSub / 150)) + (rn() - 0.5) * 10), 15, 100);
      s.bandwidth = r.style === 'house' ? 300 : r.style === 'apartment' ? 1000 : s.workers < 12 ? 500 : s.workers < 40 ? 1000 : s.workers < 120 ? 2000 : 5000;
      s.tickets = Math.round((s.residents * 0.16 + s.workers * 0.2 + s.trips * 1.2) * (1.15 - s.happiness / 100) * (0.7 + 0.9 * s.traffic) * (0.8 + 0.4 * rn()));
      s.leads = Math.round((s.workers * 0.04 + s.trips * 0.9 + (s.zone === 'commercial' ? 2 : 0)) * (0.6 + 0.8 * rn()) * (0.5 + s.value / 100));
      s.churn = clamp(Math.round(0.95 * (100 - s.happiness) - 14 + s.tickets * 0.8 + s.late * 0.15 + (rn() - 0.5) * 8), 2, 95);
      for (const f of ['late', 'signal', 'churn']) if (typeof o[f] === 'number' && isFinite(o[f])) s[f] = clamp(Math.round(o[f]), 0, 100);
      for (const f of ['tickets', 'leads', 'bandwidth']) if (typeof o[f] === 'number' && isFinite(o[f]) && o[f] >= 0) s[f] = Math.round(o[f]);
      s.acct = Math.round((s.residents * 0.05 + s.workers * 0.14 + 1.2) * (0.55 + s.value / 100) * 10) / 10;      // account value, $k per month
      s.plan = s.bandwidth >= 2000 ? 'Enterprise' : s.bandwidth >= 1000 ? 'Pro' : s.bandwidth >= 500 ? 'Plus' : 'Starter';
      s.delivery = s.late >= 45 ? 'late' : s.late >= 25 ? 'watch' : 'on-time';
    }
    let data = { seed: SEED, zones: ZONES, buildings: stats, roads, hotspots, crossings: crossings.map((c) => ({ x: c.x, z: c.z })), power, water, sewer, network };
    if (typeof provider === 'function') { const out = provider(data, L); if (out) data = out; }
    return (cache = data);
  }

  V.overlayData = {
    LAYERS, GROUPS, RAMPS, ZONES, STATUS, SEED, simulate, theme: TH,
    setProvider(fn) { provider = fn; cache = null; },
    reset() { cache = null; },
    /** Plain stat sheet for one building (used by the info panel). */
    buildingStats(id) { const s = simulate().buildings[id]; if (!s) return null; return { zone: s.zone, residents: s.residents, workers: s.workers, daytime: s.daytime, value: s.value, happiness: s.happiness, powerKw: s.powerKw, waterM3: s.waterM3, traffic: s.traffic, tickets: s.tickets, late: s.late, signal: s.signal, bandwidth: s.bandwidth, leads: s.leads, churn: s.churn, acct: s.acct, plan: s.plan, delivery: s.delivery }; },
    helpers: { clamp, dist, at, offsetPoly, polyLen, nearestOnPoly },
  };
})();
