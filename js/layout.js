/* layout.js — ALL town data lives here (no fetch, so it works from file://).
 *
 * Units: 1 unit = 1 metre. +X east, +Z south (toward the viewer on a north-up map), +Y up.
 * North is -Z.  The roundabout is at (0,0).
 *
 * BUILDINGS: w = width of the front face, d = depth, h = height.
 *   (x,z) is the centre of the footprint.  `facing` is the side the front door/sign faces:
 *   'S' (+Z, default), 'N' (-Z), 'E' (+X), 'W' (-X).  w/d are in the building's LOCAL frame, so
 *   a building facing E or W has its world footprint swapped (see rectOf()).
 * Edit this file to move, resize, add or remove anything; the rest of the app reads it.
 */
(function () {
  const V = (window.Village = window.Village || {});

  // Category accents use the creativeitches palette. Green/red are deliberately NOT used here
  // (they are reserved for status colours in the UI).
  const CATEGORIES = {
    medical:     { label: 'Medical',        color: '#22d3ee' },
    food:        { label: 'Food & Drink',   color: '#ea580c' },
    retail:      { label: 'Retail',         color: '#d946ef' },
    auto:        { label: 'Auto',           color: '#facc15' },
    civic:       { label: 'Civic',          color: '#3b82f6' },
    finance:     { label: 'Finance',        color: '#8b5cf6' },
    hospitality: { label: 'Hospitality',    color: '#f472b6' },
    education:   { label: 'Education',      color: '#a5b4fc' },
    fitness:     { label: 'Fitness',        color: '#fb923c' },
    services:    { label: 'Services',       color: '#94a3b8' },
    construction:{ label: 'Construction',   color: '#fde047' },
    residential: { label: 'Residential',    color: '#cbd5e1' },
    utility:     { label: 'Utility',        color: '#67e8f9' },
  };

  // Fallback placeholder lines if town-config.js has not loaded yet. Canonical copy lives in Village.townConfig.scenarios.
  const SCENARIOS = {
    medical:     'Placeholder scenario: a nervous first-time visitor asks how long the wait will be. Practice calm, empathetic expectation-setting.',
    food:        'Placeholder scenario: a table of six arrives with an allergy concern during the dinner rush. Practice clear, confident service recovery.',
    retail:      'Placeholder scenario: a customer wants to return an item without a receipt. Practice offering options while staying friendly.',
    auto:        'Placeholder scenario: a customer is surprised by a repair estimate. Practice explaining value and asking for the sale.',
    civic:       'Placeholder scenario: a resident is frustrated about a permit delay. Practice active listening and a clear next step.',
    finance:     'Placeholder scenario: a member asks about a fee they do not understand. Practice plain-language explanation and trust-building.',
    hospitality: 'Placeholder scenario: a guest arrives early and the room is not ready. Practice turning a delay into a good first impression.',
    education:   'Placeholder scenario: a parent raises a concern at pick-up. Practice professional, reassuring communication.',
    fitness:     'Placeholder scenario: a prospective member is unsure about committing. Practice discovery questions before presenting options.',
    services:    'Placeholder scenario: a walk-in client is unsure what they need. Practice asking open questions and setting expectations.',
    construction:'Placeholder scenario: a neighbour complains about site noise. Practice listening, acknowledging and following up.',
    residential: 'Placeholder scenario: a resident calls about a service visit window. Practice confirming details and closing the loop.',
    utility:     'Placeholder scenario: a customer reports low water pressure. Practice gathering facts and giving a realistic timeline.',
  };

  // Play-area bounds (camera is clamped to this) and the diorama slab that surrounds it.
  const BOUNDS = { minX: -122, maxX: 122, minZ: -100, maxZ: 100 };
  const SLAB = { halfX: 140, halfZ: 118, depth: 5 };

  // ROADS: kind 'line' (polyline, optionally smoothed with curve:true) or 'ring' (roundabout).
  // width in metres. crosswalks = distances along the line (from its first point).
  const ROADS = [
    { id: 'roundabout', name: 'Village Circle', kind: 'ring', cx: 0, cz: 0, r: 16, width: 9, islandR: 11.5 },
    { id: 'main-e', name: 'Main St (east)', kind: 'line', width: 10, points: [[16, 0], [122, 0]], crosswalks: [9] },
    { id: 'main-w', name: 'Main St (west)', kind: 'line', width: 10, points: [[-16, 0], [-122, 0]], crosswalks: [9] },
    { id: 'main-s', name: 'Village Ave', kind: 'line', width: 10, points: [[0, 16], [0, 100]], crosswalks: [9] },
    { id: 'diag-ne', name: 'Civic Way (east)', kind: 'line', width: 10, points: [[11.31, -11.31], [62, -62]], crosswalks: [9] },
    { id: 'diag-nw', name: 'Civic Way (west)', kind: 'line', width: 10, points: [[-11.31, -11.31], [-62, -62]], crosswalks: [9] },
    { id: 'maple', name: 'Maple Ave', kind: 'line', width: 10, points: [[-122, -62], [122, -62]] },
    { id: 'oak', name: 'Oak Ave', kind: 'line', width: 10, points: [[-122, 62], [122, 62]] },
    { id: 'west-st', name: 'West St', kind: 'line', width: 10, points: [[-80, -100], [-80, 100]] },
    { id: 'east-st', name: 'East St', kind: 'line', width: 10, points: [[80, -100], [80, 100]] },
    { id: 'orchard', name: 'Orchard Lane', kind: 'line', width: 8, curve: true, capEnd: true,
      points: [[-46, 62], [-48, 72], [-56, 80], [-58, 90], [-52, 96]] },
  ];

  // LOTS: flat ground decals (parking lots, lawns, fields). Parking lots get painted bays + parked cars.
  const LOTS = [
    { id: 'lot-hospital', kind: 'parking', x: -104, z: -74, w: 30, d: 10 },
    { id: 'lot-clinic',   kind: 'parking', x: -58,  z: -74.5, w: 24, d: 9 },
    { id: 'lot-strip',    kind: 'parking', x: 104.5, z: -15.5, w: 35, d: 13 },
    { id: 'lot-sportsbar',kind: 'parking', x: 104,  z: 10.5, w: 28, d: 7 },
    { id: 'lot-carlot',   kind: 'carlot',  x: 104,  z: 77,  w: 34, d: 14 },
    { id: 'lot-chinese',  kind: 'parking', x: -104, z: 74.5, w: 26, d: 10 },
    { id: 'lot-apts1',    kind: 'parking', x: 24,   z: 73,  w: 26, d: 8 },
    { id: 'lot-apts2',    kind: 'parking', x: -19,  z: 73,  w: 20, d: 8 },
    { id: 'lot-office',   kind: 'parking', x: 56,   z: 73,  w: 22, d: 8 },
    { id: 'plaza-cityhall', kind: 'plaza', x: 0,    z: -28, w: 24, d: 10 },
    { id: 'field-school', kind: 'field',   x: -104, z: 48,  w: 30, d: 14 },
  ];

  const B = [];
  function add(id, name, type, style, x, z, w, d, h, facing, wall, accent, extra) {
    B.push(Object.assign({ id, name, type, style, x, z, w, d, h, facing, wall, accent }, extra || {}));
  }

  // --- North row (north of Maple Ave) -------------------------------------------------------
  add('hospital',   'Riverside General Hospital', 'medical', 'hospital', -104, -90, 32, 20, 24, 'S', '#e9eff3', '#22d3ee', { sign: 'RIVERSIDE GENERAL' });
  add('clinic',     'Family Medical Clinic',      'medical', 'shop',      -58, -88, 22, 16, 9,  'S', '#dbe9ee', '#22d3ee', { sign: 'FAMILY MEDICAL CLINIC' });
  add('pizza',      'Slice House Pizza',          'food',    'shop',      -12, -88, 18, 14, 6,  'S', '#f3d9b8', '#ea580c', { sign: 'SLICE HOUSE PIZZA', roofStyle: 'pizza' });
  add('gas',        'Main St Fuel',               'auto',    'gas',        24, -86, 28, 20, 5,  'S', '#e8e4da', '#facc15', { sign: 'MAIN ST FUEL' });
  add('garage',     'Main St Garage',             'auto',    'garage',     56, -88, 20, 14, 7,  'S', '#c9ced6', '#facc15', { sign: 'MAIN ST GARAGE' });
  add('construction','Maple Commons Construction Site','construction','construction', 104, -86, 32, 28, 16, 'S', '#c8c2b6', '#fde047', { sign: 'FUTURE DEVELOPMENT' });

  // --- North-middle band --------------------------------------------------------------------
  add('cityhall',   'City Hall',                  'civic',   'cityhall',    0, -44, 34, 18, 13, 'S', '#efe7d6', '#3b82f6', { sign: 'CITY HALL' });
  add('dental',     'Bright Smile Dental',        'medical', 'shop',      -65, -40, 14, 14, 6,  'S', '#e6f0f1', '#22d3ee', { sign: 'BRIGHT SMILE DENTAL' });
  add('credit-union','Community Credit Union',    'finance', 'bank',      -48, -18, 18, 14, 7,  'S', '#e3e0ee', '#8b5cf6', { sign: 'COMMUNITY CREDIT UNION' });
  add('worship',    'Hillside House of Worship',  'civic',   'church',   -104, -32, 24, 26, 9,  'S', '#f1ece0', '#3b82f6', { sign: 'HOUSE OF WORSHIP' });
  add('bookstore',  'Page & Bean Books + Coffee', 'retail',  'shop',       50, -20, 18, 14, 6,  'S', '#e4cdb6', '#d946ef', { sign: 'PAGE & BEAN BOOKS + COFFEE' });
  add('watertower', 'Town Water Tower',           'utility', 'watertower', 67, -40, 12, 12, 30, 'S', '#d8dde3', '#67e8f9', { sign: 'WATER TOWER' });

  // Strip mall: five adjoining shops
  const stripX = [90.5, 97.5, 104.5, 111.5, 118.5];
  const strip = [
    ['strip-pharmacy', 'Town Square Pharmacy',  'retail',   '#e8eef0', '#22d3ee', 'TOWN SQUARE PHARMACY'],
    ['strip-barber',   'Sharp Cuts Barber',     'services', '#eadbc8', '#94a3b8', 'SHARP CUTS BARBER'],
    ['strip-cleaners', 'Spin Cycle Dry Cleaners','services','#dfe6f0', '#3b82f6', 'SPIN CYCLE DRY CLEANERS'],
    ['strip-pet',      'Pet Pals Supply',       'retail',   '#efe2c4', '#d946ef', 'PET PALS SUPPLY'],
    ['strip-wireless', 'Signal Wireless',       'retail',   '#e2e2ea', '#8b5cf6', 'SIGNAL WIRELESS'],
  ];
  strip.forEach((s, i) => add(s[0], s[1], s[2], 'shop', stripX[i], -30, 7, 12, 5, 'S', s[3], s[4], { sign: s[5], strip: true }));

  add('house-w1', 'Elm Street House 1', 'residential', 'house', -97, -12, 10, 9, 4.5, 'S', '#e9d8c4', '#8a6a52');
  add('house-w2', 'Elm Street House 2', 'residential', 'house', -113, -12, 10, 9, 4.5, 'S', '#d4dde6', '#6b7a8f');

  // --- South-middle band (between Main St and Oak Ave) -----------------------------------------
  add('hotel',      'Grand Meridian Hotel',       'hospitality','hotel',    30, 32, 22, 22, 58, 'W', '#bfd6e6', '#f472b6', { sign: 'GRAND MERIDIAN' });
  add('electronics','Volt Electronics',           'retail',  'shop',        58, 24, 22, 16, 8,  'S', '#d5d9e3', '#d946ef', { sign: 'VOLT ELECTRONICS' });
  add('convenience','Quick Stop Convenience',     'retail',  'shop',        58, 46, 18, 12, 5,  'S', '#f0e0c0', '#fb923c', { sign: 'QUICK STOP' });
  add('gym',        'Pulse Fitness Club',         'fitness', 'gym',        -24, 34, 20, 16, 8,  'S', '#dfe3ea', '#fb923c', { sign: 'PULSE FITNESS' });
  add('daycare',    'Little Steps Day Care',      'education','daycare',    -52, 26, 20, 14, 5,  'S', '#f4e3b5', '#a5b4fc', { sign: 'LITTLE STEPS DAY CARE' });
  add('playground', 'Sunny Park Playground',      'education','playground', -52, 46, 24, 14, 3,  'S', '#9cc57a', '#a5b4fc', { sign: 'SUNNY PARK' });
  add('school',     'Lincoln Elementary School',  'education','school',    -104, 26, 32, 22, 8,  'S', '#d9b99b', '#a5b4fc', { sign: 'LINCOLN ELEMENTARY' });
  add('sportsbar',  'Final Whistle Sports Bar & Grill','food','shop',      104, 24, 28, 18, 6,  'N', '#c9a98a', '#ea580c', { sign: 'FINAL WHISTLE SPORTS BAR & GRILL' });
  add('law',        'Hartwell & Associates Law Office','services','law',    104, 48, 26, 14, 9,  'N', '#ece8df', '#94a3b8', { sign: 'HARTWELL & ASSOCIATES' });

  // --- South row (south of Oak Ave) ---------------------------------------------------------
  add('chinese',    'Jade Garden Chinese Restaurant','food', 'chinese',    -104, 88, 24, 14, 6, 'N', '#d9c6a0', '#ea580c', { sign: 'JADE GARDEN CHINESE RESTAURANT' });
  add('apts-orchard','Orchard View Apartments',   'residential','apartment', -19, 86, 20, 16, 14, 'N', '#d7c6b4', '#cbd5e1', { sign: 'ORCHARD VIEW APARTMENTS' });
  add('apts-maple', 'Maple Court Apartments',     'residential','apartment',  24, 86, 26, 16, 18, 'N', '#cfd6dc', '#cbd5e1', { sign: 'MAPLE COURT APARTMENTS' });
  add('office',     'Summit Office Building',     'services','office',        56, 86, 22, 18, 34, 'N', '#aebfcc', '#94a3b8', { sign: 'SUMMIT OFFICE BUILDING', banner: 'GRAND OPENING' });
  add('usedcars',   'Honest Wheels Used Cars',    'auto',    'carlotoffice', 104, 92, 20, 12, 4, 'N', '#e8e2d0', '#facc15', { sign: 'HONEST WHEELS USED CARS' });

  // Orchard Lane houses (curving cul-de-sac)
  add('house-o1', 'Orchard Lane House 1', 'residential', 'house', -35, 74, 10, 9, 4.5, 'W', '#e6d3bd', '#8a6a52');
  add('house-o2', 'Orchard Lane House 2', 'residential', 'house', -41, 90, 10, 9, 4.5, 'W', '#d6dfe0', '#5f7a86');
  add('house-o3', 'Orchard Lane House 3', 'residential', 'house', -68, 76, 9, 9, 4.5, 'E', '#efe0b8', '#7a5f4a');
  add('house-o4', 'Orchard Lane House 4', 'residential', 'house', -69, 91, 9, 9, 4.5, 'E', '#d9cfe0', '#6a5b7a');

  const ALL_IDS = B.map((b) => b.id); // every lot, including ones the city turns into empty lots (the admin needs them)
  const LOTS_BY_ID = {}; B.forEach((b) => { LOTS_BY_ID[b.id] = { id: b.id, name: b.name, type: b.type, style: b.style, x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, facing: b.facing || 'S', sign: b.sign || '' }; });
  // The editable city (data/city.json) renames, recategorises, re-signs, re-models and sets the status of buildings by id.
  // status: 'active' (normal) · 'soon' (shown locked, "Coming soon", not counted anywhere) · 'empty' (an empty lot: no building, no label, no picking).
  // v6 files used hidden:true, which now means an empty lot. Ids that are not in the layout are ignored.
  const STATUSES = ['active', 'soon', 'empty'];
  function statusOf(c) { if (!c || typeof c !== 'object') return 'active'; if (STATUSES.includes(c.status)) return c.status; return c.hidden === true ? 'empty' : 'active'; }
  /** Sign text for a building: its name (upper-cased, 40 characters) unless "Sign matches business name" is switched off. */
  function signFor(c, name, fallback) {
    if (c && c.signMatchesName === false) return (typeof c.sign === 'string' && c.sign.trim() ? c.sign.trim() : fallback || name).slice(0, 40).toUpperCase();
    if (c && c.signMatchesName === true) return String(name || '').trim().slice(0, 40).toUpperCase();
    return (c && typeof c.sign === 'string' && c.sign.trim() ? c.sign.trim() : fallback || name).slice(0, 40).toUpperCase(); // older files: keep their sign
  }
  const CITY = V.CITY || V.CITY_DEFAULT || {};
  const CB = CITY.buildings || {};
  const EMPTY_LOTS = [];
  for (let i = B.length - 1; i >= 0; i--) {
    const b = B[i], c = CB[b.id]; b.status = 'active';
    if (!c || typeof c !== 'object') continue;
    const st = statusOf(c);
    if (st === 'empty') { EMPTY_LOTS.unshift(Object.assign({}, b, { status: 'empty' })); B.splice(i, 1); continue; }
    b.status = st;
    if (typeof c.name === 'string' && c.name.trim()) b.name = c.name.trim().slice(0, 80);
    if (typeof c.category === 'string' && CATEGORIES[c.category]) b.type = c.category;
    b.sign = signFor(c, b.name, b.sign);
    if (typeof c.description === 'string') b.description = c.description.slice(0, 600);
    if (c.stats && typeof c.stats === 'object') b.statOverrides = c.stats;
    if (c.model && typeof c.model === 'object' && typeof c.model.url === 'string' && c.model.url) b.model = { url: c.model.url + (c.model.v && !/^blob:/.test(c.model.url) ? '?v=' + encodeURIComponent(c.model.v) : ''), tris: c.model.tris || 0 };
  }
  const BUILDINGS = B.map(b => {
    const sc = (V.townConfig && V.townConfig.scenarioFor) ? V.townConfig.scenarioFor(b) : null;
    return Object.assign({ scenario: (sc && sc.text) || SCENARIOS[b.type] }, b);
  });

  // Footprint rectangle in world space (accounts for facing).
  function rectOf(r) {
    const swap = r.facing === 'E' || r.facing === 'W';
    const hw = (swap ? r.d : r.w) / 2, hd = (swap ? r.w : r.d) / 2;
    return { minX: r.x - hw, maxX: r.x + hw, minZ: r.z - hd, maxZ: r.z + hd };
  }

  // Sample a road into a polyline of [x,z] points.
  function samplePolyline(road) {
    if (road.kind !== 'line') return [];
    if (!road.curve) return road.points.map(p => p.slice());
    const THREE = window.THREE;
    if (!THREE) { // node validation fallback: Catmull-Rom by hand
      const pts = road.points, out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        for (let t = 0; t < 1; t += 1 / 16) {
          const t2 = t * t, t3 = t2 * t;
          out.push([0, 1].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
        }
      }
      out.push(pts[pts.length - 1].slice());
      return out;
    }
    const curve = new THREE.CatmullRomCurve3(road.points.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'catmullrom', 0.5);
    return curve.getPoints(road.points.length * 14).map(v => [v.x, v.z]);
  }

  function distPointSeg(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }
  // Distance from a point to the nearest road centreline minus that road's half width (negative = on road).
  function roadClearance(px, pz, skipId) {
    let best = Infinity;
    for (const r of ROADS) {
      if (r.id === skipId) continue;
      if (r.kind === 'ring') {
        const d = Math.abs(Math.hypot(px - r.cx, pz - r.cz) - r.r) - r.width / 2;
        best = Math.min(best, d);
        // the lawn island inside the ring
        best = Math.min(best, Math.hypot(px - r.cx, pz - r.cz) - r.islandR);
      } else {
        const pts = r._pts || (r._pts = samplePolyline(r));
        for (let i = 0; i < pts.length - 1; i++) {
          const d = distPointSeg(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) - r.width / 2;
          if (d < best) best = d;
        }
      }
    }
    return best;
  }
  function rectClearance(rect) { // min clearance over rect corners/edges samples
    let best = Infinity;
    const xs = [], zs = [];
    for (let i = 0; i <= 8; i++) { xs.push(rect.minX + (rect.maxX - rect.minX) * i / 8); zs.push(rect.minZ + (rect.maxZ - rect.minZ) * i / 8); }
    for (const x of xs) for (const z of zs) best = Math.min(best, roadClearance(x, z));
    return best;
  }
  function inRect(x, z, r, m) { m = m || 0; return x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m; }

  V.layout = {
    CATEGORIES, SCENARIOS, BOUNDS, SLAB, ROADS, LOTS, BUILDINGS, ALL_IDS, LOTS_BY_ID, EMPTY_LOTS, STATUSES, statusOf, signFor,
    rectOf, samplePolyline, roadClearance, rectClearance, inRect, distPointSeg,
    lotRect(l) { return { minX: l.x - l.w / 2, maxX: l.x + l.w / 2, minZ: l.z - l.d / 2, maxZ: l.z + l.d / 2 }; },
  };
})();
