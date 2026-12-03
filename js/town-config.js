/* town-config.js — the one tidy place for everything the "game layer" says and counts.
 *
 * Generic, fictional data for now. To tailor it to real training content, edit this file (or call
 * Village.townConfig.set({...}) before the app boots): town name, the stats bar, per-building XP, quests, sky/weather defaults,
 * sound levels and the warm-and-friendly copy. Layer / simulation data lives next door in overlay-data.js.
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
    //       hotspot (clicked a hot spot in the Traffic legend) · night (viewed after dark) · weather (a weather kind) · photo (used photo mode)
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
      { id: 'snapshot', title: 'Say cheese', type: 'photo', xp: 100,
        intro: 'Frame a lovely shot in Photo mode (press O).', done: 'Frame it, hang it, show everyone.' },
    ],

    // ---- sky & weather ------------------------------------------------------------------------------------------------
    sky: {
      liveByDefault: true,           // follow the visitor's own clock
      weatherDefault: 'clear',       // clear · rain · snow · fog
      autoWeatherMinutes: 12,        // when "Auto" is on, weather re-rolls this often (seeded, so it is repeatable)
      autoWeatherMix: { clear: 0.55, rain: 0.17, fog: 0.14, snow: 0.14 },
    },

    // ---- living town ---------------------------------------------------------------------------------------------------
    life: { cars: 46, walkers: 54, fastModeShare: 0.4, nightTrafficShare: 0.18, nightWalkerShare: 0.06 },

    // ---- sound (procedural Web Audio, nothing to download) -----------------------------------------------------------------
    sound: { master: 0.5, storageKey: 'village.sound' },

    // ---- warm copy ---------------------------------------------------------------------------------------------------------
    copy: {
      welcome: 'Welcome to Maplewood. Wander about, click a building and see what it has to say.',
      greeting: { night: 'Quiet night in town', dawn: 'Early start in town', morning: 'Good morning, Maplewood', afternoon: 'Good afternoon, Maplewood', evening: 'Good evening, Maplewood' },
      visit: ['Nice find.', 'Door is open.', 'Good to see you.', 'Say hello.', 'Pop in.'],
      allVisited: 'You have been everywhere. Maplewood officially knows your name.',
      photoHint: 'Photo mode · Esc to exit',
      soundHint: 'Click anywhere to wake up the town’s sound',
    },
  };

  V.townConfig = {
    data: config,
    /** Shallow-merge overrides per top-level key (call before the app boots). */
    set(over) { for (const k of Object.keys(over || {})) config[k] = Array.isArray(over[k]) ? over[k] : (over[k] && typeof over[k] === 'object' ? Object.assign(config[k] || {}, over[k]) : over[k]); },
  };
})();
