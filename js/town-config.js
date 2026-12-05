/* town-config.js — the one tidy place for everything the "game layer" says and counts.
 *
 * Generic, fictional data for now. To tailor it to real training content, edit this file (or call
 * Village.townConfig.set({...}) before the app boots): town name, the stats bar, per-building XP, quests, sky/weather defaults,
 * sound levels, training scenarios (id / title / url), and the warm-and-friendly copy. Layer / simulation data lives next door in overlay-data.js.
 *
 * Nothing here touches three.js or the DOM, so it can be swapped for JSON from a server later.
 */
(function () {
  const V = (window.Village = window.Village || {});

  const config = {
    town: { name: 'Maplewood', tagline: 'a small town with a lot going on', latitude: 40.7 /* only used for the sun's day length */ },

    // ---- stats bar (derived from the overlay simulation, so they always agree with the layers) --------------------
    economy: {
      startingBalance: 12000,        // $ in the town purse on day one
      taxPerResident: 30,            // $ per month
      taxPerWorker: 10,              // $ per month, businesses
      upkeepPerRoadMetre: 4,       // $ per month
      upkeepPerUtility: 1100,        // $ per month for each utility plant
      visitBonus: 120,               // $ of "community spirit" the town earns each time a building is explored
    },
    happiness: { visitBoost: 0.35 },  // up to +0.35 points of happiness per % of the town explored

    // ---- progression -------------------------------------------------------------------------------------------------
    progress: {
      storageKey: 'village.progress.v1',
      xpPerBuilding: 100,
      // optional per-building override, e.g. { hospital: { xp: 250 } }
      overrides: {},
      levels: [ // XP needed for each level title
        { xp: 0, title: 'Newcomer' }, { xp: 500, title: 'Regular' }, { xp: 1200, title: 'Local' }, { xp: 2200, title: 'Neighbour' }, { xp: 3200, title: 'Mayor' },
      ],
    },

    // ---- quests -------------------------------------------------------------------------------------------------------
    // type: visit (building id) · visitCategory (count of a category) · visitCount (any n buildings) · layer (layer id turned on) ·
    //       hotspot (clicked a hot spot in the Traffic legend) · night (viewed after dark) · weather (a weather kind)
    // Quests only count Active buildings: a "visit" quest whose building is Coming soon or an empty lot is skipped.
    quests: [
      { id: 'bank', title: 'Find the bank', type: 'visit', target: 'credit-union', xp: 150,
        intro: 'Somebody needs to deposit a cheque before closing. Can you find the credit union?', done: 'Cheque deposited. The teller says thanks!' },
      { id: 'sights', title: 'Meet three locals', type: 'visitCount', count: 3, xp: 150,
        intro: 'Say hello to any three buildings. Click one to step inside its story.', done: 'You are practically on first-name terms with the whole street.' },
      { id: 'hall', title: 'Pay a visit to City Hall', type: 'visit', target: 'cityhall', xp: 150,
        intro: 'The mayor has a question about parking. Head up to City Hall.', done: 'Parking is still complicated, but the mayor appreciated the visit.' },
      { id: 'traffic', title: 'Chase the traffic', type: 'layer', layer: 'traffic', xp: 100,
        intro: 'Something is clogging the roundabout. Turn on the Traffic layer (press 7) and have a look.', done: 'Aha, rush hour. The circle never stands a chance.' },
      { id: 'night', title: 'Night owl', type: 'night', xp: 100,
        intro: 'The town looks different after dark. Open the Sky panel and slide the clock to the evening.', done: 'Look at those windows glow.' },
      { id: 'rain', title: 'Rain check', type: 'weather', weather: 'rain', xp: 100,
        intro: 'Bring in some weather. Open the Sky panel and pick rain.', done: 'Umbrellas out, everybody.' },
      { id: 'care', title: 'Care and community', type: 'visitCategory', category: 'medical', count: 3, xp: 200,
        intro: 'Three medical stops keep this town healthy. Can you find them all?', done: 'Healthy town, happy town.' },
      { id: 'mood', title: 'Take the town’s temperature', type: 'layer', layer: 'happiness', xp: 100,
        intro: 'How is everyone feeling? Turn on the Happiness layer (press 6) and have a look around.', done: 'Mostly sunny moods. Lovely.' },
    ],

    // ---- sky & weather ------------------------------------------------------------------------------------------------
    sky: {
      liveByDefault: true,           // follow the visitor's own clock
      weatherDefault: 'clear',       // clear · rain · snow · fog
      autoWeatherMinutes: 12,        // when "Auto" is on, weather re-rolls this often (seeded, so it is repeatable)
      autoWeatherMix: { clear: 0.55, rain: 0.17, fog: 0.14, snow: 0.14 },
    },

    // ---- living town ---------------------------------------------------------------------------------------------------
    life: { cars: 46, walkers: 54, nightTrafficShare: 0.18, nightWalkerShare: 0.06 },

    // ---- stats bar labels (rename them to suit the training topic, e.g. "Customers" instead of "Population") ------------------
    labels: { population: 'Population', happiness: 'Happiness', budget: 'Budget' },

    // ---- the course (SCORM): the whole town is ONE course, every Active building is a module -----------------------------------
    // required: module ids that count toward completion (null = every Active building) · rule: 'all' | 'count' (count of required)
    // masteryScore: 0–100 or null (no pass/fail, just complete) · freeRoam: false turns on the learning path (order / prereqs)
    // order: the suggested path; with freeRoam off each module waits for the one before it, unless prereqs[id] says otherwise.
    course: { title: '', scormVersion: '1.2', required: null, rule: 'all', count: 3, masteryScore: null, freeRoam: true, order: [], prereqs: {}, storageKey: 'village.course.v1' },

    // ---- anonymous usage numbers (only when hosted on your own server with api/events.php) -------------------------------------
    analytics: { enabled: false, includeLearnerId: false, endpoint: '' },


    // ---- training scenarios ------------------------------------------------------------------------------------------
    // Each building can later get a real module via byBuilding[id] = { id, title, url, open }.
    // open: 'iframe' (default) embeds the url in the scenario overlay; 'tab' opens a new tab.
    // Until a url is set, Start training shows a Coming soon preview with the placeholder text.
    scenarios: {
      open: 'iframe',
      byCategory: {
        medical:     { text: 'Placeholder scenario: a nervous first-time visitor asks how long the wait will be. Practice calm, empathetic expectation-setting.' },
        food:        { text: 'Placeholder scenario: a table of six arrives with an allergy concern during the dinner rush. Practice clear, confident service recovery.' },
        retail:      { text: 'Placeholder scenario: a customer wants to return an item without a receipt. Practice offering options while staying friendly.' },
        auto:        { text: 'Placeholder scenario: a customer is surprised by a repair estimate. Practice explaining value and asking for the sale.' },
        civic:       { text: 'Placeholder scenario: a resident is frustrated about a permit delay. Practice active listening and a clear next step.' },
        finance:     { text: 'Placeholder scenario: a member asks about a fee they do not understand. Practice plain-language explanation and trust-building.' },
        hospitality: { text: 'Placeholder scenario: a guest arrives early and the room is not ready. Practice turning a delay into a good first impression.' },
        education:   { text: 'Placeholder scenario: a parent raises a concern at pick-up. Practice professional, reassuring communication.' },
        fitness:     { text: 'Placeholder scenario: a prospective member is unsure about committing. Practice discovery questions before presenting options.' },
        services:    { text: 'Placeholder scenario: a walk-in client is unsure what they need. Practice asking open questions and setting expectations.' },
        construction:{ text: 'Placeholder scenario: a neighbour complains about site noise. Practice listening, acknowledging and following up.' },
        residential: { text: 'Placeholder scenario: a resident calls about a service visit window. Practice confirming details and closing the loop.' },
        utility:     { text: 'Placeholder scenario: a customer reports low water pressure. Practice gathering facts and giving a realistic timeline.' },
      },
      byBuilding: {
        worship:    { text: 'Placeholder scenario: a first-time visitor is not sure where to go before a gathering. Practice a warm welcome and clear directions.' },
        playground: { text: 'Placeholder scenario: a parent reports a small scrape on the playground. Practice calm, honest, reassuring communication.' },
      },
    },

    // ---- sound (procedural Web Audio, nothing to download) -----------------------------------------------------------------
    sound: { master: 0.5, storageKey: 'village.sound' },

    // ---- warm copy ---------------------------------------------------------------------------------------------------------
    copy: {
      welcome: 'Welcome to {town}. Wander about, click a building and see what it has to say.',
      greeting: { night: 'Quiet night in town', dawn: 'Early start in town', morning: 'Good morning, {town}', afternoon: 'Good afternoon, {town}', evening: 'Good evening, {town}' },
      visit: ['Nice find.', 'Door is open.', 'Good to see you.', 'Say hello.', 'Pop in.'],
      allVisited: 'You have been everywhere. {town} officially knows your name.',
      locked: 'Coming soon',
      soonCard: 'This spot isn’t open for training just yet. Have a wander and check back soon.',
      lockedCard: 'Finish {need} first and this one opens up.',
      moduleDone: ['Lovely work.', 'Nailed it.', 'That’s one more under your belt.', 'Nicely done.'],
      courseDone: 'That’s the whole course. {town} is proud of you!',
      courseProgress: '{done} of {total} modules complete',
      soundHint: 'Click anywhere to wake up the town’s sound',
    },
  };

  const QUEST_TYPES = ['visit', 'visitCount', 'visitCategory', 'layer', 'hotspot', 'night', 'weather'];
  // ---- the editable city (data/city.json, api/city.php or the embedded js/city-default.js) overrides the defaults above --------
  // Only plain data is taken from it; anything missing keeps the default. Geometry stays in layout.js (keyed by building id).
  function applyCity(city) {
    if (!city || typeof city !== 'object') return;
    const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const t = city.town || {};
    if (typeof t.name === 'string' && t.name.trim()) config.town.name = t.name.trim().slice(0, 60);
    if (typeof t.tagline === 'string') config.town.tagline = t.tagline.slice(0, 140);
    for (const k of Object.keys(config.economy)) config.economy[k] = num((city.economy || {})[k], config.economy[k]);
    config.happiness.visitBoost = num((city.happiness || {}).visitBoost, config.happiness.visitBoost);
    const pr = city.progress || {};
    config.progress.xpPerBuilding = num(pr.xpPerBuilding, config.progress.xpPerBuilding);
    if (Array.isArray(pr.levels) && pr.levels.length) config.progress.levels = pr.levels.filter((l) => l && typeof l.title === 'string').map((l) => ({ xp: num(+l.xp, 0), title: l.title })).sort((a, b) => a.xp - b.xp);
    if (Array.isArray(city.quests)) config.quests = city.quests.filter((q) => q && q.id && q.title && QUEST_TYPES.includes(q.type)).map((q) => Object.assign({}, q));
    const lb = city.labels || {};
    for (const k of Object.keys(config.labels)) if (typeof lb[k] === 'string' && lb[k].trim()) config.labels[k] = lb[k].trim().slice(0, 24);
    const co = city.course || {}, idList = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && /^[a-z0-9-]{1,64}$/.test(x)) : null);
    if (typeof co.title === 'string') config.course.title = co.title.slice(0, 120);
    if (co.scormVersion === '2004' || co.scormVersion === '1.2') config.course.scormVersion = co.scormVersion;
    if (co.required === null || Array.isArray(co.required)) config.course.required = idList(co.required);
    if (co.rule === 'all' || co.rule === 'count') config.course.rule = co.rule;
    config.course.count = Math.max(1, Math.round(num(co.count, config.course.count)));
    config.course.masteryScore = typeof co.masteryScore === 'number' && isFinite(co.masteryScore) ? Math.max(0, Math.min(100, co.masteryScore)) : null;
    if (typeof co.freeRoam === 'boolean') config.course.freeRoam = co.freeRoam;
    if (Array.isArray(co.order)) config.course.order = idList(co.order);
    if (co.prereqs && typeof co.prereqs === 'object' && !Array.isArray(co.prereqs)) { config.course.prereqs = {}; for (const [k, v] of Object.entries(co.prereqs)) { const l = idList(v); if (l) config.course.prereqs[k] = l; } }
    const an = city.analytics || {};
    config.analytics.enabled = an.enabled === true; config.analytics.includeLearnerId = an.includeLearnerId === true;
    if (typeof an.endpoint === 'string' && /^(https:\/\/|\.{0,2}\/|api\/)/.test(an.endpoint)) config.analytics.endpoint = an.endpoint.slice(0, 300);
    const sc = city.scenarios || {};
    if (sc.open === 'tab' || sc.open === 'iframe') config.scenarios.open = sc.open;
    if (sc.byCategory) for (const k of Object.keys(sc.byCategory)) config.scenarios.byCategory[k] = Object.assign({}, config.scenarios.byCategory[k], sc.byCategory[k]);
    config.scenarios.byBuilding = {};
    for (const [id, b] of Object.entries(city.buildings || {})) {
      const s = b && b.scenario; if (!s || typeof s !== 'object') continue;
      const clean = {}; for (const k of ['id', 'title', 'url', 'open', 'text']) if (typeof s[k] === 'string' && s[k].trim()) clean[k] = s[k].trim();
      if (clean.url && !/^(https?:\/\/|\.{0,2}\/|[a-z0-9_-]+\/)/i.test(clean.url)) delete clean.url; // no javascript: or data: urls
      if (Object.keys(clean).length) config.scenarios.byBuilding[id] = clean;
    }
  }
  function fillTown(o) {
    for (const k of Object.keys(o)) {
      if (typeof o[k] === 'string') o[k] = o[k].split('{town}').join(config.town.name);
      else if (o[k] && typeof o[k] === 'object') fillTown(o[k]);
    }
  }
  applyCity(V.CITY || V.CITY_DEFAULT);
  if (!config.course.title) config.course.title = 'Welcome to ' + config.town.name;
  fillTown(config.copy);
  if (V.EMBED) { config.progress.storageKey += '.admin-preview'; config.course.storageKey += '.admin-preview'; } // the admin preview never touches the visitor's own progress

  function asScenario(raw) {
    if (!raw) return {};
    if (typeof raw === 'string') return { text: raw };
    return raw;
  }

  /** Resolve the training scenario for a building record (category default + per-building override). */
  function scenarioFor(rec) {
    if (!rec) return null;
    const sc = config.scenarios || {};
    const cat = asScenario(sc.byCategory && sc.byCategory[rec.type]);
    const own = asScenario((sc.byBuilding && sc.byBuilding[rec.id]) || rec.scenario);
    const merged = Object.assign({}, cat, own);
    const url = merged.url || '';
    const open = merged.open || sc.open || 'iframe';
    const name = rec.name || 'this place';
    return {
      id: merged.id || ('scenario-' + (rec.id || 'building')),
      title: merged.title || ('A conversation at ' + name),
      text: merged.text || rec.scenario || '',
      url,
      open: open === 'tab' ? 'tab' : 'iframe',
      comingSoon: !url,
      buildingId: rec.id,
      buildingName: name,
      category: rec.type,
    };
  }

  V.townConfig = {
    data: config, QUEST_TYPES,
    scenarioFor,
    /** Shallow-merge overrides per top-level key (call before the app boots). scenarios.byCategory / byBuilding are merged in. */
    set(over) {
      for (const k of Object.keys(over || {})) {
        if (k === 'scenarios' && over.scenarios && typeof over.scenarios === 'object' && !Array.isArray(over.scenarios)) {
          const s = over.scenarios;
          if (s.open) config.scenarios.open = s.open;
          if (s.byCategory) Object.assign(config.scenarios.byCategory, s.byCategory);
          if (s.byBuilding) Object.assign(config.scenarios.byBuilding, s.byBuilding);
        } else {
          config[k] = Array.isArray(over[k]) ? over[k] : (over[k] && typeof over[k] === 'object' ? Object.assign(config[k] || {}, over[k]) : over[k]);
        }
      }
    },
  };
})();
