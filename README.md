# Village Blockout — miniature town prototype (v8)

A playable three.js blockout of a fictional, **generic** small town (a rebuild of the old eLearning "village" map with all
brand names removed). It is a working study for a future realistic, modular, miniature 3D town that can be reused in web
interactions, videos, games and eLearning sales / customer-service modules.

## Run it

Double-click **index.html** in Chrome (it works from `file://`, no server needed). three.js loads from the jsDelivr CDN
through an import map, so you need an internet connection the first time.

> Why plain `<script>` files instead of ES modules? Chrome blocks `import` of local files on `file://`. A tiny inline
> module in index.html loads three.js and then injects the local scripts in order (they share a `window.Village` namespace).
> If you later serve it over http you can convert them to modules without changing the logic.

## Controls

| Input | Action |
|---|---|
| Drag (mouse or touch) | Pan (clamped to the town) |
| **Right-drag** or **Shift + left-drag** | **Free orbit** around the vertical axis (isometric only: stays orthographic at the 35.264° iso elevation) |
| **Pinch** / **double-tap** (touch) | Zoom, centred on the pinch midpoint. Double-tap zooms in. One-finger drag pans |
| **Two-finger twist** (touch, isometric) | Orbit, only after a clear ~15° twist *and* the pinch distance is barely changing. The dominant gesture locks for the rest of the stroke. *Orbit lock* (K, or in the ⋯ menu) disables twist entirely. Top-down never rotates |
| Compass (bottom-left, by the mini-map) | Click to snap the view angle back to the default |
| Wheel / pinch | Zoom toward the cursor (clamped) |
| **V** or the *Isometric / Top-down* buttons | Switch camera: classic isometric (orthographic, 35.264°) or straight-down (north up) |
| **Q / E** (or ⟲ ⟳) | Snap-rotate presets: ease to the next 45° diagonal view (isometric only; disabled in top-down, which is pan + zoom only) |
| **G**, **1–9**, **0**, **C** | Data layers panel · toggle overlays (stackable): 1–8 as before, 9 Support tickets, 0 Sales opportunities, C Churn risk |
| **N** / **J** | Sky & weather panel / Quests & progress panel |
| **Space** | Pause / resume the living town (cars, walkers, weather motion) |
| **M** | Sound on/off (starts after your first click) |
| Hover | Highlights a building and shows a glowing card: name, category, explored state and two simulated stats |
| Click | Selects a building: info panel + smooth camera focus. The first click on a building *explores* it (XP, toast, chime, lights up) |
| Mini-map (bottom-left) | Click or drag to jump the camera |
| Sidebar | Search, filter by category chips, click to fly to a business |
| **F** | Re-focus the selected building |
| **R** (or ⌂) | Reset the view |
| **L** | Toggle name labels |
| **B** (or *List*) | Plain list view of every building (keyboard and screen-reader friendly); Tab once from the top of the page for the skip link |
| Arrows / WASD, + / − | Nudge camera, zoom |
| **Esc** | Close panel / deselect (focus goes back to where you were) |
| ~~Export .glb~~ | Moved to the admin in v6 (Models tab); not on the public page |

URL hash selects a building on load, e.g. `index.html#hotel`.

## File map

```
index.html          markup + three.js import map + loader that injects js/*.js in order
styles.css          dark glowing UI (creativeitches accents)
js/layout.js        ALL data: categories, roads, lots, buildings (edit this to change the town)
js/util.js          seeded RNG (mulberry32), flat-geometry mesher, gable/solid helpers
js/textures.js      canvas textures: window tiles, signs, awnings, banners + material cache
js/buildings.js     one builder per style: shop, bank, house, apartment, office, hotel, hospital, cityhall, law, church,
                    gas, garage, gym, daycare, playground, school, chinese, carlotoffice, watertower, construction
js/world.js         diorama slab, hills, roads (polylines / curves / roundabout), lots, fountain
js/scatter.js       seeded instanced trees, cars, streetlights (kept off roads and buildings)
js/optimize.js      merges the authoring scene into a few dozen static render meshes (see Performance architecture)
js/overlay-data.js  ★ simulated town data + layer config (seeded). `Village.overlayData` — the swap point for real data (setProvider)
js/town-config.js   ★ stats-bar economy, XP/levels, quests, sky/weather defaults, life counts, sound levels, copy
js/overlays.js      the 8 data layers: merged/instanced meshes, shaders, legend, panel, labels (lazy-built)
js/environment.js   time of day (browser clock by default), sun, sky, weather state, fog, night windows + snow via one shader hook
js/life.js          instanced cars + walkers on the road polylines, fountain sparkle, lamp pools, headlights, rain/snow particles
js/progress.js      visited/unvisited buildings (markers + lit footprints), XP, levels, localStorage, LMS hooks
js/quests.js        quests with a glowing waypoint and a road-following dashed path
js/audio.js         procedural Web Audio ambience (no files)
js/hud.js           stats bar, quest banner, dock, sky panel, quests panel (with the course), mini-map, toasts
js/course.js        v7: the course (modules, rule, path, mastery), module-complete messages, Mark complete, the glow on the next module
js/scorm.js         v7: SCORM 1.2 / 2004 runtime (API search, suspend_data, location, status, score, commit, finish) + localStorage fallback
js/analytics.js     v7: opt-in anonymous usage events to api/events.php (batched, no personal data)
js/theme.js         v8: the wording presets (Sales & Support default, Classic town), resolve / migrate / apply; runs in Node and the browser
js/traffic.js       v8: lanes, car-following, junction right-of-way, spatial hash, sim stats
js/tour.js          v7: first-time tour (3–4 steps, desktop + phone wording), replay from Help
js/camera.js        orthographic rig (iso / top-down, pan, zoom, free orbit + snap presets, fly-to)
js/exporter.js      GLTFExporter wrapper that builds a clean guide scene
js/ui.js            sidebar, info panel, top bar, keyboard
js/main.js          renderer, lights, picking, render-on-demand loop
village-layout.glb  pre-exported layout (generated by tools/verify.mjs --glb)
tools/verify.mjs    headless Chrome end-to-end test (desktop + phone + v7 + API + admin; exports the .glb with --glb)
tools/v8-test.mjs   v8 checks: theme + migration, quest-path start, the headless traffic sim (no car or pedestrian footprints overlap)
tools/v7-test.mjs   v7 checks: status, sign audit, SCORM 1.2/2004 (mock APIs + scorm-again), path, package, tour, a11y, motion
tools/perf.mjs      draw calls / triangles / render-time check incl. life, night, weather and all layers; `--budget` fails if the scene outgrows the budget
tools/closeups.mjs  per-building close-up screenshots for checking a change
tools/validate-layout.js   node script: bounds / road clearance / overlap check for layout.js
HANDOFF.md          project brief and next steps for whoever continues this
```

## Data structure (js/layout.js)

Units are metres. **+X east, +Z south, +Y up. North is −Z. The roundabout is at (0, 0).**

```js
// BUILDINGS — one record per lot/building
{ id:'hospital', name:'Riverside General Hospital', type:'medical',  // type = key of CATEGORIES
  style:'hospital',            // which builder in buildings.js draws it
  x:-104, z:-90,               // footprint centre
  w:32, d:20, h:24,            // front width, depth, height (local frame)
  facing:'S',                  // side the door/sign faces: S(+Z) N(-Z) E(+X) W(-X)
  wall:'#e9eff3', accent:'#22d3ee',   // wall colour / awning + sign colour
  sign:'RIVERSIDE GENERAL',    // text on the canvas-texture sign (defaults to the name)
  scenario:'…' }               // optional; otherwise the category placeholder is used

// ROADS
{ id:'main-e', name:'Main St (east)', kind:'line', width:10, points:[[16,0],[122,0]], crosswalks:[9] }
{ id:'orchard', kind:'line', width:8, curve:true, capEnd:true, points:[…] }   // curve:true = Catmull-Rom smoothing
{ id:'roundabout', kind:'ring', cx:0, cz:0, r:16, width:9, islandR:11.5 }

// LOTS — flat ground decals: kind 'parking' | 'carlot' | 'plaza' | 'field' (parking lots get bays + parked cars)
{ id:'lot-hospital', kind:'parking', x:-104, z:-74, w:30, d:10 }
```

### How to edit the layout

1. Open `js/layout.js`. Move a building by changing `x`/`z`; resize with `w`/`d`/`h`; recolour with `wall`/`accent`.
2. Add a business with `add(id, name, type, style, x, z, w, d, h, facing, wall, accent, {sign})`. New categories go in
   `CATEGORIES` (avoid green and red, which the UI reserves for status).
3. Add a new building *style* by writing `S.mystyle = function (g, rec, rand) {…}` in `js/buildings.js` (local frame: origin at
   the footprint centre, front = +Z, base at y = 0).
4. Run `node tools/validate-layout.js` to catch out-of-bounds lots, buildings on roads and overlaps.
5. Trees, cars and streetlights re-scatter automatically from the seed (`SEED` in `js/scatter.js`) and avoid roads, lots
   and buildings, so you never place them by hand. Change the seed for a different arrangement.

## Export to Houdini

From v6 the export lives in the admin only (Models tab → Download town .glb / blockout .glb); the public page has none.
The town export (or `village-layout.glb` in this folder) writes a guide scene: `slab`, `hills`, `roads`, `lots`, `fountain`,
`buildings/<id>` (each with `extras`: id, name, category, style) and `scatter` expanded into individual nodes
(`tree-round_001`, `cars-body_014`, …). Window tiles are exported as flat colours; sign plates keep their textures.
Y-up, metres. Import with File → Import → glTF or a glTF SOP/LOP.

## Performance architecture

Keep these rules when adding content; they are what keeps the town smooth when panning and zooming.

1. **Two scene graphs.** `buildBuilding()` / `buildWorld()` / `buildScatter()` build the *authoring* graph (`root` in `main.js`):
   named nodes, `userData`, many small meshes. It is never rendered; it feeds `Export .glb` and the layout metadata.
   `V.optimize([root])` (`js/optimize.js`) bakes it into the *render* graph: meshes merged per material, world transforms
   baked in, colour-only materials turned into one shared vertex-coloured material per roughness/metalness/flat combo,
   matte materials drawn with `MeshLambertMaterial` (same diffuse light, no GGX specular). Result: ~870 draw calls and ~290
   materials became ~130 draw calls. Add new props in `buildings.js` / `world.js` as usual; they are merged automatically.
   Transparent, double-sided, basic-material and instanced objects are not merged (they get render copies).
2. **Picking uses proxies, not meshes.** `main.js` makes an invisible AABB per main mass of each building (+ its pad) and raycasts
   only those (~250 boxes, ~0.05 ms), throttled to 32 ms on hover. The highlight uses `rec._bbox`.
3. **Static shadows.** One directional light, 4096 shadow map rendered once (`autoUpdate = false`, `needsUpdate` at start).
   If you ever move the sun or a casting object, set `renderer.shadowMap.needsUpdate = true`. Don't add more shadow-casting lights.
4. **Render on demand.** The rAF loop sleeps at rest (0 frames idle) and wakes on input, fly-to or UI changes (`wake()`).
5. **Resolution budget.** Pixel ratio is capped at 1.5 and at ~4.2 MP (never below 1). While the camera moves, an adaptive
   governor lowers the ratio (down to 0.55x) if frames take longer than ~20 ms and restores it as soon as the view is still,
   so a slow GPU gets smooth motion and the resting image stays crisp. *Fast* mode (P) additionally caps the ratio at 1 and
   swaps the soft shadow filter for a single hard tap.
6. **Instancing** for trees / cars / lamps / flowers (`scatter.js`). Trunks are open-ended (caps are never visible).
7. **Tilt-shift** is off by default; it renders to a 4x MSAA half-float target plus two blur passes and roughly doubles frame cost.

Budget (checked by `node tools/perf.mjs --budget`): ≤ 200 draw calls and ≤ 120k triangles in the default iso view.
Debug A/B: `index.html?lambert=0` keeps `MeshStandardMaterial` everywhere. `window.VillageApp.perf()` returns live draw calls,
triangles, programs, pixel ratio and merge stats.

Measured before → after (headless Chrome + SwiftShader, 1280×720, so a CPU rasteriser: counts are exact, milliseconds are only
good for relative comparison on the same machine): draw calls 871 → 128, scene meshes 660 → 129, materials 292 → 115, triangles
87.6k → 79.7k, JS render submission ~3.0 → ~0.65 ms per frame. Synchronous render of the iso view ~115 → ~100 ms at pixel ratio 1
and ~274 → ~176 ms on a 2x display (pixel ratio 2 → 1.5). Frame rate while dragging (scripted pointer moves, software
rendering): 6.9 → 11.4 fps at 1x, 2.6 → 5.3 fps at 2x. Real-GPU frame times have **not** been measured on this box.

## Verification (headless)

```
npm i playwright-core         # or let tools/verify.mjs find an existing install (/tmp/pw/node_modules)
node tools/perf.mjs --budget  # draw calls, triangles, render time, budget check
node tools/verify.mjs --glb   # file:// load, both camera modes, hover/click, filter, labels, tilt-shift, pan/zoom, idle frames, GLB export
```
Screenshots go to /tmp/village-shots (override with SHOTS=…), not into this folder.

## Businesses (37 buildings)

| id | name | category | style | (x, z) | faces |
|---|---|---|---|---|---|
| `hospital` | Riverside General Hospital | medical | hospital | (-104, -90) | S |
| `clinic` | Family Medical Clinic | medical | shop | (-58, -88) | S |
| `pizza` | Slice House Pizza | food | shop | (-12, -88) | S |
| `gas` | Main St Fuel | auto | gas | (24, -86) | S |
| `garage` | Main St Garage | auto | garage | (56, -88) | S |
| `construction` | Maple Commons Construction Site | construction | construction | (104, -86) | S |
| `cityhall` | City Hall | civic | cityhall | (0, -44) | S |
| `dental` | Bright Smile Dental | medical | shop | (-65, -40) | S |
| `credit-union` | Community Credit Union | finance | bank | (-48, -18) | S |
| `worship` | Hillside House of Worship | civic | church | (-104, -32) | S |
| `bookstore` | Page & Bean Books + Coffee | retail | shop | (50, -20) | S |
| `watertower` | Town Water Tower | utility | watertower | (67, -40) | S |
| `strip-pharmacy` | Town Square Pharmacy | retail | shop | (90.5, -30) | S |
| `strip-barber` | Sharp Cuts Barber | services | shop | (97.5, -30) | S |
| `strip-cleaners` | Spin Cycle Dry Cleaners | services | shop | (104.5, -30) | S |
| `strip-pet` | Pet Pals Supply | retail | shop | (111.5, -30) | S |
| `strip-wireless` | Signal Wireless | retail | shop | (118.5, -30) | S |
| `house-w1` | Elm Street House 1 | residential | house | (-97, -12) | S |
| `house-w2` | Elm Street House 2 | residential | house | (-113, -12) | S |
| `hotel` | Grand Meridian Hotel | hospitality | hotel | (30, 32) | W |
| `electronics` | Volt Electronics | retail | shop | (58, 24) | S |
| `convenience` | Quick Stop Convenience | retail | shop | (58, 46) | S |
| `gym` | Pulse Fitness Club | fitness | gym | (-24, 34) | S |
| `daycare` | Little Steps Day Care | education | daycare | (-52, 26) | S |
| `playground` | Sunny Park Playground | education | playground | (-52, 46) | S |
| `school` | Lincoln Elementary School | education | school | (-104, 26) | S |
| `sportsbar` | Final Whistle Sports Bar & Grill | food | shop | (104, 24) | N |
| `law` | Hartwell & Associates Law Office | services | law | (104, 48) | N |
| `chinese` | Jade Garden Chinese Restaurant | food | chinese | (-104, 88) | N |
| `apts-orchard` | Orchard View Apartments | residential | apartment | (-19, 86) | N |
| `apts-maple` | Maple Court Apartments | residential | apartment | (24, 86) | N |
| `office` | Summit Office Building | services | office | (56, 86) | N |
| `usedcars` | Honest Wheels Used Cars | auto | carlotoffice | (104, 92) | N |
| `house-o1` | Orchard Lane House 1 | residential | house | (-35, 74) | W |
| `house-o2` | Orchard Lane House 2 | residential | house | (-41, 90) | W |
| `house-o3` | Orchard Lane House 3 | residential | house | (-68, 76) | E |
| `house-o4` | Orchard Lane House 4 | residential | house | (-69, 91) | E |

---

# v3 additions

## Data overlay layers (G, keys 1–8)

Eight stackable layers, all **simulated** from `layout.js` with a fixed seed (`SEED` 7351 in `js/overlay-data.js`). Generic, fictional.

| Key | Layer | Look |
|---|---|---|
| 1 | Power grid | Poles along the roads, trunk + feeder + service-drop lines, substation with a beam and label (amber) |
| 2 | Water mains | Ground becomes an x-ray grid; mains offset from the road centre, service pipes, valves, hydrants, plant / pump / tower (cyan) |
| 3 | Sewer | Same x-ray ground; gravity mains, manholes, treatment plant (violet) |
| 4 | Population | Density heat map on the ground plus tinted roofs and instanced bars; top-3 labels (magenta ramp) |
| 5 | Property value | Land-value heat map + roof tint (purple → gold) |
| 6 | Happiness | Smoothed score field (parks / amenities vs. noise / traffic / industry) + roof tint |
| 7 | Traffic | Animated additive flow streaks on every road (speed and spacing follow the load), congestion colouring (cool → hot), pulsing hot-spot discs, top-3 labelled — Village Circle and Main St lead; legend entries fly to them |
| 8 | Land use | Residential / commercial / civic / industrial tints on lots and roofs |

When any layer is on the base town is desaturated and dimmed (one shared uniform, eased), underground layers add the x-ray grid,
a legend section appears per layer, and layers can be stacked freely. Press **G** (or the *Layers* button) for the panel, **1–8** to toggle.

**One tidy module drives it:** `js/overlay-data.js` → `Village.overlayData` = `{ LAYERS, GROUPS, RAMPS, ZONES, simulate(), setProvider(fn), buildingStats(id) }`.
`simulate()` returns `{ buildings[id] (residents, workers, trips, power, water, value, happiness…), roads[] (polyline + per-sample load), hotspots[],
crossings[], power, water, sewer }`. To drive the layers from real content call `Village.overlayData.setProvider((data, layout) => modifiedData)`
before the app boots (or edit the module): the renderer only reads that structure. Layers are **lazy-built** the first time they're switched on
(a few draw calls each: field plane, roof-tile mesh, instanced bars/props, one merged ribbon mesh).

## Free orbit in isometric mode

* **Right-drag** (or **middle-drag**, or **Shift + left-drag**) orbits continuously around the vertical axis. The camera stays *orthographic* at the fixed
  35.264° isometric elevation; the orbit pivots on the ground point under the centre of the free (un-covered) screen area, so the map never swims.
* On touch: **two-finger twist** orbits while pinch zooms and two-finger drag pans, all at once.
* **Q / E** (and ⟲ ⟳) are *presets*: they ease to the next 45° diagonal from wherever you are. The **compass** (bottom-left) shows the angle and snaps back to the default on click.
* **Top-down:** pan + zoom only (north up). Rotation buttons are disabled; right-drag pans. The free isometric angle is remembered and restored when you switch back.
* Orbit is wired into labels, overlay labels, the hover card and the mini-map footprint, which all follow the camera. First launch shows a one-time hint.

## Living town: sky, weather, life

* **Time of day** (`js/environment.js`) follows the visitor's **browser clock** by default (*Live*). Real-ish solar geometry for `town.latitude`
  (seasonal swing softened so a winter afternoon is still readable): sunrise/sunset, golden hour, a cool moon light at night. **Sky** panel (N or the clock chip):
  slider override, *Live* button to return to the real time, and a *Time-lapse* (a full day in 90 s).
* **Dusk:** windows glow (a few light first, most by night — a shader hook on the merged walls: no new geometry), streetlamps brighten, ground light pools and car headlights fade in.
* **Weather:** clear · rain (streak particles, wet darkening, soft fog) · snow (flakes **and snow on roofs, lawns and tree tops**) · fog. *Auto* re-rolls every few minutes (seeded, repeatable).
* **Life** (`js/life.js`): ~50 cars follow the road polylines (right-hand lanes, the roundabout circulates counter-clockwise, speed drops with the simulated traffic load),
  ~54 walkers use the sidewalks, the fountain sparkles. Traffic and walkers thin out at night and in bad weather; rush hours are busier.
* **Cost:** cars (2 draw calls), walkers (1), headlights (1), lamp pools (1), fountain (1), rain (1), snow (1); all instanced / GPU-animated. Motion is *continuous rendering*, so it is
  budgeted: *Space* (or the **Life** dock button) pauses it and the loop returns to **0 frames at rest**; Fast mode halves the agents, drops the sparkle and throttles animation frames to ~30 fps;
  a hidden tab stops the loop outright. `?life=0` (or the OS "reduce motion" setting) starts paused.

## Town stats, progress, quests

* **Stats bar** (top centre): population, happiness, budget (+ monthly balance, green/red are used for this status only), date + clock, and exploration progress. All derived from
  `overlayData.simulate()` + the numbers in `js/town-config.js`, so the bar always agrees with the layers.
* **Explore** every building: unvisited ones float a glowing category-coloured diamond; the first click bursts it, adds XP, lights a soft footprint under the building, shows a toast and chime,
  and ticks the counter (`4 / 37`). Saved in `localStorage` (`village.progress.v1`), *Reset progress* in the Quests panel (two clicks).
* **Hover card:** glowing tooltip with name, category, *New to you / Explored*, residents (or staff) and happiness.
* **Quests** (J): "Find the bank" (a waypoint beam + a dashed path that follows the roads from your last stop), "Meet three locals", "Pay a visit to City Hall", "Chase the traffic",
  "Night owl", "Rain check", "Care and community", "Say cheese". Quests complete themselves; all defined in `town-config.js`.
* **Mini-map** (bottom-left): click or drag to jump; shows the view footprint, explored buildings and the quest target.
* **Photo mode** (O): hides the UI, enables tilt-shift, *Save PNG*, Esc exits.
* **Sound** (M): procedural Web Audio (wind, town murmur, rain, fountain, birds by day, crickets at night, chimes). It starts after your first click (autoplay rules); the mute choice is remembered.
  It follows zoom (far = murmur, close = birds / fountain), time of day and weather. No audio files.

## Verification (v3)

`node tools/verify.mjs` runs 65 PASS/FAIL checks over: both camera modes, hover card, click, sidebar filter, free orbit (right-drag, Shift-drag, presets, compass, top-down lock), all 8
layers (stacking, dimming, legend, draw-call budget), render-on-demand (0 idle frames; traffic layer / Life on = animated; off = asleep), day/night + weather, stats bar, progress persistence
across reload, hooks, quests, mini-map, photo mode, sound, and zero console errors. `node tools/perf.mjs --budget` also measures the living town, night, rain, snow, and every layer at once.

## Performance budget (v3, measured)

Headless Chrome + SwiftShader (CPU rasteriser), 1280×720, `node tools/perf.mjs --budget`. Draw calls and triangles are exact; milliseconds are only good for comparing runs on the same machine (run-to-run noise ≈ ±20 %), not real-GPU frame times.

| Scene (iso view) | Draw calls | Triangles | Sync render ms |
|---|---|---|---|
| v2 baseline | 128 | 79,654 | 104–147 |
| v3 default (Life on, clear day) | 136 | 92,574 | 119–146 |
| v3 night + Life | 138 | 92,770 | ≈143 |
| v3 rain / snow + Life | 137 | 92,574 | ≈126–131 |
| v3 Traffic layer on | 138 | 93,808 | ≈131–139 |
| v3 **all 8 layers** stacked | 162 | 107,798 | ≈168–175 |
| v3 worst case: all layers + night + rain + Life | 165 | 107,994 | ≈175–196 |
| v3 tilt-shift on | 138 | 92,578 | ≈250–297 |

Budget (≤ 200 calls, ≤ 120k triangles) holds in every case. Idle frames: **0** with Life paused and no animated layer; Life on or the Traffic layer on render continuously
(SwiftShader manages ~8–11 fps for that at the lowest resolution, which says nothing about a GPU). If the always-on town cannot keep ~30 fps even at minimum resolution, it
pauses itself with a slim notification chip. Load-to-first-frame ≈3.4–3.9 s here (v2 ≈3.4 s): the extra modules are small, shaders for fog/night/snow compile once.


---

# v4 — phone layout and touch gestures

Todd tried v3 on an iPhone in portrait (~390px, Safari). The stats bar overflowed (`POPULATIONHAPPINESS`, the Newcomer chip was clipped), the quest card wrapped one word per line and covered the map, and a pinch in isometric view orbited instead of zooming.

**Desktop is unchanged.** On phones (max-width 600px, and landscape phones with a short viewport) the chrome is rearranged:

- Top bar: menu, isometric / top-down, and a ⋯ menu (rotate, home, layers, labels, tilt-shift, Fast, export, help, orbit lock). 44px targets, safe-area insets.
- Stats collapse into a compact pill (`234 pop · 61% happy · 4:00 PM · 0/37`). Tap to expand the full card.
- The quest card is a full-width, dismissible bottom sheet (✕ or swipe down) above the dock. In landscape it becomes a single line (title + actions).
- Mini-map is hidden by default; a Map button (and the compass) sit in the corner, and stay above the quest sheet. Tap Map to open it.
- Layers, Sky, Quests, Help, the business list and the info panel open as bottom sheets with a drag handle and a dim scrim.
- `viewport-fit=cover`, `maximum-scale=1`, `user-scalable=no`, `touch-action: none` on the page (sheets keep `pan-y` so they still scroll). Safari's page-pinch is cancelled.

**Gestures:** one-finger drag pans; two-finger pinch zooms about the midpoint; two-finger twist orbits only after ~15° with little scale change, then that choice is locked. Orbit lock turns twist off. Top-down is pan + pinch-zoom only. Double-tap zooms in.

Asset URLs are cache-busted with `?v=5`. `window.VILLAGE_VERSION === "5"`.

`node tools/verify.mjs` now also boots an iPhone 14 viewport, checks for overflow / overlapping text, and drives pinch and twist through CDP `Input.dispatchTouchEvent`.


---

# v5 — notifications that stay out of the way

Toasts used to float mid-screen (on phones, just above the dock) and covered the building info sheet — the name, the Explored badge and Town Data.

They are now a **single compact chip** in a notification lane anchored under the stats pill / stats bar:

- One line: icon + `Explored Signal Wireless · +100 XP` (or quest complete, level-up, a gentle pause note, …). Auto-dismisses in about 2.5s; tap or swipe to dismiss early.
- Queued, never stacked. The lane itself ignores pointer events; only the chip is clickable.
- The lane is positioned in JS so it never covers an open sheet, panel or menu, never sits in the middle of the screen, and respects safe-area insets.
- Exploring a building no longer uses a popup for that fact: the info sheet already has a `✓ Explored` badge (it flashes `· +XP` briefly), and the stats pill / XP number does a short glow and count-up. Level-ups pulse the pill.
- Tap the stats pill (phone) or the XP cell (desktop) for a **Recent activity** log, so the warmer copy is not lost. The Quests panel also lists the latest finds.

`node tools/verify.mjs` now also checks bounding-rect overlap between toasts and open sheets/panels/menus on iPhone 14 portrait, landscape, and desktop.

On a phone the ⋯ menu spells out **Rotate ◀**, **Rotate ▶**, **Reset view**, and **Controls & help** (instead of tiny unlabeled icons). The help sheet lists touch gestures on a touch device, and keyboard shortcuts on a desktop.

Each building card now has a prominent **Start training** button (Re-focus camera stays as a quieter secondary action). It opens a practice preview — full-screen on a phone, a modal on the desktop — with the building name and category, the placeholder scenario text, a **Coming soon** state, and **Back to town**. Scenario copy and future module hooks live in `js/town-config.js` under `scenarios` (`byCategory` defaults, `byBuilding` overrides with `{ id, title, url, open }`). If a `url` is set, it opens in an iframe or a new tab (`open: 'iframe'` or `'tab'`). Launching also fires a `village:scenario-launch` event (and `Village.onScenarioLaunch` if you assign one) so a later SCORM/xAPI layer can hook in.


# v6 — admin dashboard, data-driven city

The town's editable data now lives in **`data/city.json`**; geometry (lot positions, footprints, building styles) stays
in `js/layout.js`, keyed by building id. The public page is read-only: no Export .glb, no editing UI.

## Getting into the admin
- `…/admin/` directly, or `…/?admin` on the town URL, or **long-press the town title** (about a second). These only open
  the admin page; they grant nothing.
- **Security comes from signing in (PHP) or from the GitHub token (Pages), not from hiding the page.** Anyone can open
  `/admin/` and look around read-only (and download blockouts); nobody can save without a valid sign-in or token.

## Where the data comes from (public page)
`api/city.php` (PHP host) → `data/city.json` (static host) → `js/city-default.js` (embedded copy, so a double-clicked
`index.html` on `file://` still works). `VillageApp.citySource` says which one was used (`api`, `json`, `embedded`).
`tools/city-sync.mjs` regenerates `js/city-default.js` from `data/city.json`; publishing from the admin does it for you.

## city.json (schema 1)
```
town        { name, tagline }                     – {town} in copy strings is replaced with the name
economy     stats-bar budget tuning               happiness   happiness tuning      progress   { xpPerBuilding, levels }
overlay     { seed, residentsScale, workersScale, trafficScale, valueBias, happinessBias }
quests      [ { id, title, type, target|category|count, xp, intro, done } ]
scenarios   { open: "iframe"|"tab", byCategory: { <category>: { title, text, url } } }
buildings   { <id>: { name, category, sign, description, hidden, stats: { residents, workers, value, happiness, traffic, power, water },
                     scenario: { title, text, url, open }, model: null | { url: "models/<id>.glb", v, tris, bytes } } }
```
Blank stats mean "simulate as before". (v7 replaces `hidden` with `status`; see below. Old files with `hidden: true` load as empty lots.)

## Admin sections
- **Top bar:** storage chip (Server · files / MySQL, or GitHub (testing)), sign-in state (click it to change the password),
  unsaved-change count, Undo (also Ctrl/Cmd+Z), Discard, View live site, Sign in / Sign out.
- **List + live 3D preview:** search the 37 buildings; click one in the list or in the 3D preview. Name and description
  update the preview instantly; structural edits (category, sign, visibility, stats, models, town settings) rebuild it
  in a few seconds, keeping the camera.
- **Building:** name, category, status (v7), sign text, description, stat overrides, training scenario link.
- **Models:** download this building's blockout .glb (the frame to model in), upload a replacement .glb with a fit check
  (readable glTF 2.0, metres not centimetres, base on y = 0, fits the lot, centred, triangles vs the 8k-per-building
  budget, file size), see it in place, revert to the blockout. Also: whole-town .glb and a layout reference JSON.
- **Town:** name, tagline, budget/happiness/XP tuning, overlay simulation tuning.
- **Quests:** edit, reorder, add, remove.
- **Publish:** readable list of changes, a note for the history, Publish, then status. Export / Import city.json
  (local backup of the draft). On the PHP host: History with Restore.

## Replacement models (Houdini / Blender)
Model each building **centred on its lot at the origin, base on y = 0, metres, Y up, front facing +Z** (the town rotates
it to face its street). Aim for ≤ 8k triangles per building; the town budget is ≤ 200 draw calls and ≤ 120k triangles.
The public page loads `models/<id>.glb` for buildings that list one; if it fails to load, the blockout stays.
Picking always uses the blockout's box. Draco/meshopt compression is not wired in (plain .glb only).

## Backends (picked automatically)
1. **PHP (DreamHost, final home)** — `api/` + `admin/setup.php`. Real login (password_hash, sessions with HttpOnly +
   SameSite=Strict + Secure cookies, CSRF tokens, Origin check, rate-limited login), atomic writes, every publish kept
   in history (restore any), replaced/deleted models backed up. Flat files by default; MySQL via PDO if configured in
   `config.php`. See **DEPLOY-DREAMHOST.md**.
2. **GitHub token (Pages, phone testing only)** — used when `api/` isn't running PHP. Sign in with a fine-grained
   personal access token: github.com/settings/personal-access-tokens/new → only the `village-prototype` repository →
   Repository permissions → **Contents: Read and write** (Actions: Read-only optional, to watch the deploy). The admin
   checks it can write before accepting it, keeps it only in this browser's localStorage, and Sign out deletes it.
   Publishing makes one commit (city.json + city-default.js + any models) and watches the Pages deploy.

## Files added in v6
```
data/city.json, js/city-default.js       the city data (+ embedded copy)
admin/index.html, admin.css, admin.js    the dashboard
admin/setup.php                          one-time setup (web with a code from storage/, or CLI)
api/_lib.php, auth.php, city.php, history.php, models.php   PHP API (+ api/.htaccess)
config.sample.php                        settings; setup writes config.php (never commit it)
.htaccess, storage/.htaccess             block config, storage, tools, docs, dotfiles
models/                                  uploaded replacement models (<id>.glb)
tools/city-sync.mjs, sample-glb.mjs, api-test.mjs, admin-test.mjs
DEPLOY-DREAMHOST.md
```

## Verification (v6)
```
node tools/verify.mjs          # everything below + the v1–v5 checks
node tools/api-test.mjs        # PHP API only (php -S): setup, login/rate limit/CSRF, save/conflict, models, history
VILLAGE_TEST_MYSQL="mysql:host=127.0.0.1;port=3307;dbname=village;charset=utf8mb4|user|pass" node tools/verify.mjs   # adds a MySQL run
node tools/admin-test.mjs      # admin dashboard in Chrome: PHP backend + GitHub adapter against a mocked api.github.com
node tools/perf.mjs --budget
```


# v7 — the town as a course

## Building status (replaces "Visible")
Every building is **Active**, **Coming soon** or an **Empty lot** (admin → Building → Status).
- **Active:** a normal building and a course module.
- **Coming soon:** stays in the town, dimmed, with a "Coming soon" card. No training, never counts toward the course.
- **Empty lot:** the building is gone and a tidy lot is left. No label, no picking, and it is left out of layers, stats,
  lists and search. In the admin preview a small marker shows where it is. v6 files with `hidden: true` load as empty lots.

## Signs
- **Sign matches business name** is on by default. Renaming a building updates its sign live: capitals, up to 40 characters.
- Untick it to write your own sign text.
- Signs that are part of an uploaded .glb model can't be changed here.
- Every painted sign is audited by `tools/v7-test.mjs`: rays are cast out from the sign face, so nothing may cut into it.
  The water tower sign, four shop fronts, the convenience store, the gym, the bank and the car-lot office were all fixed.

## Course + SCORM
The whole map is **one SCORM course (one SCO)**. Each Active building is a module inside it.
- **Admin → Course:** title, SCORM version (1.2 by default, or 2004 4th Edition), required modules, the rule (all of them,
  or any N), the mastery score (optional), and the learning path (free roam, or an order with "after X" prerequisites).
- **Runtime (`js/scorm.js`):** finds the LMS API through the parent frames and the opener. It saves progress as compact
  `suspend_data` (e.g. `V7|C0~90.5|X…|Q…|D0`), plus the location (last building), the status, the score (the mean of the
  completed modules; a module without a score counts as 100) and the session time. It commits on each change and
  finishes on unload. With no LMS it falls back to localStorage, so the same page works on the open web.
- **Progress copy** stays warm: "3 of 5 modules complete" (the quests panel, the stats bar and the plain list).
- **Learning paths:** a locked module's card says "Finish X first", and the next module glows on the map.

### Connecting a module
Training content opened from a building (iframe or new tab) reports back with:
```js
(window.opener || window.parent).postMessage({ type: 'village:module-complete', id: 'pizza', score: 85, passed: true }, '*');
```
- `score` (0–100, or `scaled` 0–1) and `passed` are optional.
- The town only accepts the message from the window it opened, and the origin must match the scenario URL.
- `passed: false` marks the module "Try again".
- Buildings that only have the placeholder scenario get a **Mark complete** button.
- `scenarios/sample-module.html` is a working example (score slider, Finish, Fail).

### Export SCORM package
Admin → Course → **Export SCORM package** builds the .zip in the browser (fflate) from the current draft. It contains:
- `imsmanifest.xml`;
- `index.html` marked as a package;
- styles, the `js/` files, `data/city.json` + `js/city-default.js` with the SCORM version pinned;
- the models in use and relative scenario pages;
- three.js, when **Bundle three.js** is ticked (the default), so it works offline and in strict LMSs.

It never contains `admin/`, `api/`, `storage/`, `tools/`, `config.php`, docs or reference images.

On the PHP host, **Build on the server** does the same with ZipArchive (`api/scorm.php`).

Upload the .zip to the LMS as a SCORM package. Verified here against mock 1.2 / 2004 APIs and the scorm-again runtime
(see Verification). It has **not** been tried in SCORM Cloud or a specific LMS yet.

## Presets
Admin → Presets: save the whole town (buildings, course, quests, settings) under a name; load, duplicate, export, delete;
import a preset .json. Loading only fills the draft. Nothing goes live until you publish.
- **PHP:** `storage/presets/<slug>.json`, or the `village_presets` table.
- **GitHub (testing):** `data/presets/<slug>.json` in the repo.

## Usage dashboard (opt-in, anonymous)
Admin → Usage → **Count visits** (off by default) makes the public page send small batches to `api/events.php`. It
records visits, scenario starts, module completions and course completions.
- **Stored:** the day and time, a random per-visit id, the event kind, the building id and a score.
- **Never stored:** IP addresses, user agents or names.
- Inside an LMS the learner id is only kept (as a salted hash) when **Include the learner id** is ticked.
- **The tab shows:** a funnel (visited → started → completed a module → finished the course), per-building counts and
  average score, visits per day, a date range, and Clear.
- **Storage:** `storage/events/YYYY-MM-DD.jsonl`, or the `village_events` table (SQLite / MySQL).
- **On GitHub Pages** the tab says counts are available once the town is hosted on your server.

## First-time tour, accessibility, motion
- **First-time tour:** 3–4 short steps with desktop or phone wording, shown once. It waits for toasts, never covers a
  panel, and you can replay it from Help.
- **Plain list view** (B, the List button, or the skip link): every Active building as a button, plus the Coming soon list.
- **Accessibility:** visible focus rings, ARIA labels on every control, and Esc returns focus.
- **Motion** (Help → Motion: Auto / Calm / Full): Auto follows the OS `prefers-reduced-motion`. Calm stops the living
  town, the camera easing and the CSS animations.

## Removed in v7
- **Photo mode and tilt-shift** (the O and T keys, `js/post.js`).
- **The manual Fast mode** (P). The automatic optimizations stay: adaptive pixel ratio, the weak-GPU auto-pause, and
  the loop stopping at rest.

# v8 — sales & support town, smarter traffic, quest path from the camera

## 1. The Quest Path starts where you are looking
- The route now starts at the road node nearest the centre of the current view (the camera target, top-down or isometric).
- It is recomputed only after the camera has settled (about 400 ms of stillness) and only if that start node, or the
  quest target, actually changed. It never recomputes per frame.
- If the nearest node is too close to the goal to show a route, it starts from a road node at least 30 m away so a route is always visible.

## 2. Traffic that does not overlap
- Each lane is the road line plus a fixed sideways offset, so the two directions never share space.
- Cars follow the car ahead with a minimum gap and a braking limit, and slow for curves.
- Junctions are claimed one car at a time (longest waiter first, and nobody stops inside the junction).
- Cars and pedestrians are checked against each other with a spatial hash (about 0.05 ms per step).
- `tools/v8-test.mjs` runs a headless 240 s sim (steady and jittery frame times) and fails if any two car footprints,
  or a car and a pedestrian, intersect.

## 3. Sales & customer support theme (default)
Everything the player reads comes from a **wording preset** (`js/theme.js`), so the same town can speak either way:
- **Sales & Support** (default): Customers, Customer satisfaction (CSAT %), Monthly sales against goal (like "$362k of $500k"),
  Modules. Overlays: Delivery delays, Network (outages red, healthy green), Service coverage, Customer density, plus
  new Support tickets (9), Sales opportunities (0) and Churn risk (C). Building cards show customers served, account
  value, CSAT, open tickets, delivery status and service plan / bandwidth. Quests, help and tour use the same voice.
- **Classic town** (built in): the old city wording, kept exactly.
- `city.json` keeps only sparse overrides in `theme` (preset id plus any edited words). Green and red are used for status only.
- **Admin → Town → Wording** edits stat labels, overlay names / legend ends / units / hide, group and segment names and
  the per-building stat labels (the Building tab follows). **Presets → Built-in wording presets → Load wording** swaps preset.
- Schema is now 3. Older files migrate when loaded (untouched default words are dropped, the old quest list and economy
  are replaced by the preset's, `monthlyGoal` is added). `node tools/city-sync.mjs --migrate` re-bakes `data/city.json` and `js/city-default.js`.

## Verification (v8)
```
node tools/verify.mjs          # v1–v6 checks + tools/v7-test.mjs + tools/v8-test.mjs + API (files, SQLite, MySQL if configured) + admin
node tools/v7-test.mjs         # v7 only
node tools/v8-test.mjs         # v8 only
node tools/perf.mjs --budget [--course]
```
