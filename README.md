# Village Blockout — miniature town prototype (v3)

An interactive three.js blockout of a fictional, generic small town. It is a working study for a future realistic, modular, miniature 3D town that can be reused in web interactions, videos, games, and eLearning sales / customer-service modules.

**Live demo:** [https://toddomatic.github.io/village-prototype/](https://toddomatic.github.io/village-prototype/)

## Run it locally

You can also open **index.html** in Chrome (it works from `file://`, no server needed). three.js loads from the jsDelivr CDN through an import map, so you need an internet connection the first time.

> Why plain `<script>` files instead of ES modules? Chrome blocks `import` of local files on `file://`. A tiny inline module in `index.html` loads three.js and then injects the local scripts in order (they share a `window.Village` namespace).

## Controls

| Input | Action |
|---|---|
| Drag (mouse or touch) | Pan (clamped to the town) |
| **Right-drag** or **Shift + left-drag** | **Free orbit** around the vertical axis (isometric only: stays orthographic at the 35.264° iso elevation; two-finger twist on touch) |
| Compass (bottom-left, by the mini-map) | Click to snap the view angle back to the default |
| Wheel / pinch | Zoom toward the cursor (clamped) |
| **V** or the *Isometric / Top-down* buttons | Switch camera: classic isometric (orthographic, 35.264°) or straight-down (north up) |
| **Q / E** (or ⟲ ⟳) | Snap-rotate presets: ease to the next 45° diagonal view (isometric only; disabled in top-down, which is pan + zoom only) |
| **G**, **1–8** | Data layers panel · toggle layers 1–8 (stackable) |
| **N** / **J** | Sky & weather panel / Quests & progress panel |
| **Space** | Pause / resume the living town (cars, walkers, weather motion) |
| **O** | Photo mode (hides the UI, turns tilt-shift on; Esc exits, *Save PNG* in the chip) |
| **M** | Sound on/off (starts after your first click) |
| Hover | Highlights a building and shows a glowing card: name, category, explored state and two simulated stats |
| Click | Selects a building: info panel + smooth camera focus. The first click on a building *explores* it (XP, toast, chime, lights up) |
| Mini-map (bottom-left) | Click or drag to jump the camera |
| Sidebar | Search, filter by category chips, click to fly to a business |
| **F** | Re-focus the selected building |
| **R** (or ⌂) | Reset the view |
| **L** | Toggle name labels |
| **T** | Toggle the tilt-shift blur (the scene only goes through the blur passes while it is on) |
| **P** (or *Fast*) | Fast mode for slower GPUs: pixel ratio capped at 1, hard-edged shadow filter (remembered between visits) |
| Arrows / WASD, + / − | Nudge camera, zoom |
| **Esc** | Close panel / deselect |
| **Export .glb** | Download the layout as `village-layout.glb` (guide geometry for Houdini) |

URL hash selects a building on load, e.g. `https://toddomatic.github.io/village-prototype/#hotel`.

## What's in this version

- **Data overlay layers** (G, keys 1–8): power grid, water mains, sewer, population, property value, happiness, traffic, and land use. Layers are stackable and driven by simulated town data in `js/overlay-data.js`.
- **Free isometric orbit:** right-drag (or Shift + left-drag) rotates around the vertical axis while staying orthographic at the isometric elevation. Top-down is pan and zoom only.
- **Day / night cycle:** follows the visitor's browser clock by default (*Live*). A slider lets you scrub time; *Live* snaps back to real time. Windows and streetlights glow at dusk.
- **Weather:** clear, rain, snow (including snow on roofs), or fog.
- **Living town:** cars on the roads, pedestrians on sidewalks, fountain sparkle, headlights and lamp pools.
- **Town stats bar:** population, happiness, budget, date/clock, and exploration progress.
- **Progress and quests:** unvisited buildings light up when first clicked; short missions with waypoints and road-following paths.
- **Hover cards, mini-map, photo mode, and procedural ambient sound.**

All overlay and economy numbers are generic and fictional, kept in `js/overlay-data.js` and `js/town-config.js` so they can later be tailored to a training module.

## File map

```
index.html          markup + three.js import map + loader that injects js/*.js in order
styles.css          dark glowing UI
js/layout.js        ALL data: categories, roads, lots, buildings (edit this to change the town)
js/util.js          seeded RNG, flat-geometry mesher, gable/solid helpers
js/textures.js      canvas textures: window tiles, signs, awnings, banners + material cache
js/buildings.js     one builder per building style
js/world.js         diorama slab, hills, roads, lots, fountain
js/scatter.js       seeded instanced trees, cars, streetlights
js/optimize.js      merges the authoring scene into a few dozen static render meshes
js/overlay-data.js  simulated town data + layer config
js/town-config.js   stats-bar economy, XP/levels, quests, sky/weather defaults
js/overlays.js      the 8 data layers
js/environment.js   time of day, sun, sky, weather, night windows, snow
js/life.js          instanced cars + walkers, fountain sparkle, rain/snow particles
js/progress.js      visited/unvisited buildings, XP, levels, localStorage
js/quests.js        quests with a waypoint and a road-following path
js/audio.js         procedural Web Audio ambience (no files)
js/hud.js           stats bar, quest banner, dock, sky/quests panels, mini-map, photo mode
js/post.js          optional tilt-shift
js/camera.js        orthographic rig (iso / top-down, pan, zoom, free orbit + snap presets)
js/exporter.js      GLTFExporter wrapper that builds a clean guide scene
js/ui.js            sidebar, info panel, top bar, keyboard
js/main.js          renderer, lights, picking, render-on-demand loop
village-layout.glb  pre-exported layout (guide geometry, Y-up, metres)
tools/              headless verification, perf budget, layout validation, close-ups
```

Units are metres. **+X east, +Z south, +Y up. North is −Z. The roundabout is at (0, 0).**

## Performance notes

The authoring scene is merged into a render graph (fewer draw calls), picking uses invisible boxes rather than the visible meshes, shadows are static, and the loop sleeps when the town is at rest. Press **P** for Fast mode on slower GPUs. Tilt-shift is the heaviest effect, so leave it off while moving around.

Budget (checked by `node tools/perf.mjs --budget`): ≤ 200 draw calls and ≤ 120k triangles in the default iso view.

## Verification (headless)

```
npm i playwright-core
node tools/perf.mjs --budget
node tools/verify.mjs --glb
```

## License

Prototype source in this repository is provided for viewing and feedback on the live demo. All rights reserved unless a later license is added.
