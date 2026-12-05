/* main.js — scene setup, picking, render-on-demand loop, camera + UI wiring, GLB export. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const L = V.layout;
  const $ = (id) => document.getElementById(id);

  const canvas = $('view');
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    $('loading').textContent = 'WebGL is not available in this browser.'; throw e;
  }
  // ---- resolution budget -------------------------------------------------------------------------------
  // Fill rate (pixels x shadow lookups x MSAA) is what makes this scene heavy on hi-DPI screens, so the backing
  // store is capped at 1.5x and at ~4.2 MP, and a governor drops it further *while the camera moves* if frames run slow.
  // At rest the view is always re-rendered at the full ratio, so the still image keeps its crispness.
  // (v7: the manual Fast toggle is gone; this automatic budget and the adaptive drop below do the work on their own.)
  const MAX_RATIO = 1.5, MAX_PIXELS = 4.2e6, MIN_MOVE_SCALE = 0.55;
  let moveScale = 1, curRatio = 1;
  function baseRatio() {
    const dpr = window.devicePixelRatio || 1, w = window.innerWidth, h = window.innerHeight;
    return Math.max(Math.min(dpr, 1), Math.min(dpr, MAX_RATIO, Math.sqrt(MAX_PIXELS / (w * h))));
  }
  function setRatio(r) {
    r = Math.round(r * 100) / 100; if (r === curRatio) return false;
    curRatio = r; renderer.setPixelRatio(r); return true;
  }
  renderer.info.autoReset = false; // counted per frame in render()
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.NoToneMapping;

  const scene = new T.Scene();
  scene.background = new T.Color('#0d0d12');

  // ---- soft daylight --------------------------------------------------------------------
  const hemi = new T.HemisphereLight('#e3eeff', '#b3a283', 1.5); scene.add(hemi);
  const sun = new T.DirectionalLight('#fff1da', 2.5);
  sun.position.set(-120, 150, 40);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera; sc.left = -185; sc.right = 185; sc.top = 165; sc.bottom = -165; sc.near = 20; sc.far = 520;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);

  // ---- world ----------------------------------------------------------------------------
  // `root` is the authoring graph (named nodes + metadata): it feeds the .glb export and is never rendered.
  // What is drawn is a merged copy of it (see optimize.js): a few dozen draw calls instead of ~870.
  const root = V.buildWorld();
  const bgroup = new T.Group(); bgroup.name = 'buildings'; root.add(bgroup);
  const recs = {};
  const proxyMat = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const pickables = []; // invisible AABB proxies of each building's main masses (+ pad): picking never touches the render meshes
  const _bb = new T.Box3(), _sz = new T.Vector3(), _ct = new T.Vector3();
  // Buildings with an uploaded model (city.json -> buildings[id].model) render their blockout separately so it can be swapped
  // for the .glb once it loads (and shown again if it fails). The invisible pick boxes always come from the blockout.
  const detached = {};
  for (const rec of L.BUILDINGS) {
    const g = V.buildBuilding(rec); bgroup.add(g); recs[rec.id] = rec;
    if (rec.model && rec.model.url) detached[rec.id] = g;
    rec._center = [(rec._bbox.min[0] + rec._bbox.max[0]) / 2, (rec._bbox.min[2] + rec._bbox.max[2]) / 2];
    g.traverse((o) => {
      if (!o.isMesh || o.userData.isSign) return;
      _bb.setFromObject(o); _bb.getSize(_sz); if (Math.max(_sz.x, _sz.y, _sz.z) < 1.2) return; // skip trim, doors, lamps
      _bb.getCenter(_ct);
      const px = new T.Mesh(new T.BoxGeometry(_sz.x, _sz.y, _sz.z), proxyMat); px.position.copy(_ct); px.updateMatrixWorld(true);
      px.userData.buildingId = rec.id; pickables.push(px);
    });
  }
  // Empty lots (status 'empty'): tidy grass + curb where the building was. Static, so they merge with the rest of the town.
  const emptyGroup = new T.Group(); emptyGroup.name = 'empty-lots'; root.add(emptyGroup);
  const lotsBuilt = []; // names of the lot groups before they merge (tests and the admin check these)
  for (const lot of L.EMPTY_LOTS) { const g = V.buildEmptyLot(lot); let meshes = 0; g.traverse((o) => { if (o.isMesh) meshes++; }); if (meshes) lotsBuilt.push(g.name); emptyGroup.add(g); }
  const scatterGroup = V.buildScatter(); root.add(scatterGroup);
  root.updateMatrixWorld(true);
  const cheapMats = !/[?&]lambert=0/.test(location.search);
  const detIds = Object.keys(detached);
  detIds.forEach((id) => bgroup.remove(detached[id]));
  const optimized = V.optimize([root], { cheap: cheapMats });
  detIds.forEach((id) => { bgroup.add(detached[id]); detached[id].updateMatrixWorld(true); }); // ?lambert=0 keeps MeshStandardMaterial everywhere (A/B check)
  scene.add(optimized.group);

  // ---- highlights (hover + selected), never part of the export ------------------------------
  function makeHL(opacity, lineOpacity) {
    const g = new T.Group(); g.userData.noExport = true; g.visible = false;
    const fill = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: '#fff', transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
    fill.rotation.x = -Math.PI / 2; fill.renderOrder = 9;
    const edges = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1)), new T.LineBasicMaterial({ color: '#fff', transparent: true, opacity: lineOpacity, depthTest: false }));
    edges.renderOrder = 10; g.add(fill, edges); g.userData.fill = fill; g.userData.edges = edges; scene.add(g); return g;
  }
  const hoverHL = makeHL(0.28, 0.85), selHL = makeHL(0.42, 1.0);
  function placeHL(hl, rec) {
    if (!rec) { hl.visible = false; return; }
    const b = rec._bbox, sx = b.max[0] - b.min[0], sy = Math.max(1, b.max[1]), sz = b.max[2] - b.min[2];
    const col = new T.Color(L.CATEGORIES[rec.type].color);
    hl.userData.fill.material.color.copy(col); hl.userData.edges.material.color.copy(col);
    hl.userData.fill.scale.set(sx + 1.6, sz + 1.6, 1); hl.userData.fill.position.set(rec._center[0], 0.34, rec._center[1]);
    hl.userData.edges.scale.set(sx, sy, sz); hl.userData.edges.position.set(rec._center[0], sy / 2 + 0.2, rec._center[1]);
    hl.visible = true;
  }

  // ---- camera rig + loop -----------------------------------------------------------------
  let raf = 0, settleT = 0, last = 0, dirty = true, frames = 0, frameEma = 16, slowRun = 0, fastRun = 0;
  const app = { scene, root, renderer, recs, frames: () => frames, sleeping: () => raf === 0 && !dirty };
  let ui = null;
  const labelsEl = $('labels');
  let labelsOn = false;
  const rig = new V.CameraRig(canvas, {
    bounds: L.BOUNDS, wake, insets: () => (ui ? ui.insets() : { top: 64, left: window.innerWidth < 820 ? 0 : 314 }),
    onHover: (x, y) => hover(x, y),
    onClick: (x, y) => { const id = pick(x, y); if (id) select(id); else select(null); if (window.matchMedia('(hover: none)').matches) setHover(null); },
    onMode: (m) => ui && ui.setMode(m),
    onOrbitLock: (on) => ui && ui.setToggle("orbit", on),
  });
  const cfg = V.townConfig.data;
  const qs = new URLSearchParams(location.search);
  const lampHeads = optimized.group.getObjectByName('lamp-heads');
  const env = V.createEnvironment({ scene, sun, hemi, renderer, cfg, wake: () => wake(), lampMats: lampHeads ? [lampHeads.material] : [] });
  const jumpTo = (x, z, keepZoom) => rig.flyTo(x, z, keepZoom ? rig.t.zoom : Math.max(rig.t.zoom, rig.fitZoom(rig.mode) * 2.2), rig.freeCenter());
  const overlays = V.createOverlays({
    scene, recs, wake: () => wake(), extraShader: env.shader,
    flyTo: (x, z) => jumpTo(x, z),
    onChange: () => { if (quests) quests.check(false); },
  });
  const blockRender = {};
  for (const id of detIds) { const o = V.optimize([detached[id]], { cheap: cheapMats }); o.group.name = 'blockout-' + id; scene.add(o.group); overlays.patch(o.group); blockRender[id] = o.group; }
  overlays.patch(optimized.group); // base town gets the env (night windows, snow) + dim/desaturate hooks before its first compile
  const life = V.createLife({ scene, env, cfg, wake: () => wake() });
  overlays.patch(life.root);
  const progress = V.createProgress({ scene, recs, cfg, wake: () => wake() });
  let quests = null, hud = null, tour = null;
  const sound = V.createSound({ cfg, onState: (s) => { if (hud) hud.setSoundBtn(s); },
    getState: () => { const es = env.state(), z = rig.s.zoom / rig.fitZoom(rig.mode), d = Math.hypot(rig.s.x, rig.s.z); return { near: clamp01((z - 0.9) / 3.2), night: es.night, rain: es.rain, snowfall: es.snowfall, fog: es.fog, activity: env.activity(), fountain: clamp01(1 - d / 70) * clamp01((z - 1.2) / 2) }; } });
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  if (qs.get('life') === '0') life.setEnabled(false);
  // Admin preview only: a small "LOT AVAILABLE" board on each empty lot (never in the public town)
  if (V.EMBED) for (const lot of L.EMPTY_LOTS) { const mk = V.buildLotMarker(lot); overlays.patch(mk); scene.add(mk); }
  // ---- the course (SCORM or localStorage) + anonymous usage ------------------------------------------------------------
  const lms = V.createLMS({ prefer: cfg.course.scormVersion, storageKey: cfg.course.storageKey, noLms: V.EMBED });
  const course = V.createCourse({ scene, recs, cfg, progress, lms, wake: () => wake() });
  const analytics = V.createAnalytics({ cfg, lms });
  document.addEventListener('village:scenario-launch', (e) => { const d = e.detail || {}; if (d.buildingId) analytics.track('scenario_start', d.buildingId); });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    curRatio = 0; setRatio(baseRatio()); // also re-creates the post targets at the right size
    renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    rig.resize(); wake();
  }
  function wake() { dirty = true; if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(t) {
    raf = 0;
    if (document.hidden) return; // background tab: stop the loop entirely (visibilitychange restarts it)
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const moving = rig.update(dt);
    if (quests) quests.watchView(rig.s.x, rig.s.z, rig.s.zoom);
    const eb = env.tick(t, dt), lb = life.tick(t, dt, rig), pb = progress.tick(life.time(), dt, env.U.uAmb.value), anim = overlays.tick(t) || eb || lb || pb;
    course.tick(life.time());
    const will = dirty || moving, drawn = will || anim;
    // "continuous" = this frame follows another rendered frame closely (dragging, wheel, fly-to), as opposed to a one-off
    // redraw such as a hover highlight. Only continuous frames are timed / drawn at the reduced moving resolution.
    const continuous = drawn && frame.prev > 0 && t - frame.prev < 350;
    if (continuous) govern(t - frame.prev, !will);
    frame.prev = drawn ? t : 0;
    if (drawn) { dirty = false; frame.drawn = t; render(continuous); }
    if (drawn || dirty) raf = requestAnimationFrame(frame); // after a drawn frame, one more tick: lets the next input frame count as continuous
    if (!raf && curRatio < baseRatio() - 0.01) { clearTimeout(settleT); settleT = setTimeout(() => { dirty = true; wake(); }, 140); } // crisp re-render at rest
  }

  /** Adaptive resolution while moving: if frames run slower than ~50 fps, render fewer pixels until they don't. */
  let animSlow = 0;
  function govern(ms, animOnly) {
    if (!(ms > 0) || ms > 600) return; // first frame of a move / tab was in the background
    frameEma += (Math.min(ms, 40) - frameEma) * 0.2; // clamped so a single hiccup (shader compile, GC) cannot trigger a drop
    // Safety net for weak GPUs: if the always-on living town cannot hold ~30 fps even at the lowest resolution, pause it for them
    if (animOnly && life.enabled() && moveScale <= MIN_MOVE_SCALE + 0.01 && frameEma > 32 && !window.__villageNoAutoPause) {
      if (++animSlow > 90) { animSlow = 0; setLife(false); if (hud) hud.toast('<b>Paused the living town to keep things smooth.</b><small>Press Space (or Life) to bring it back whenever you like.</small>', ''); }
    } else if (!animOnly || frameEma < 26) animSlow = 0;
    if (frameEma > 20 && moveScale > MIN_MOVE_SCALE) { if (++slowRun >= 4) { moveScale = Math.max(MIN_MOVE_SCALE, moveScale * 0.85); slowRun = 0; frameEma = 16; } } else slowRun = 0;
    if (frameEma < 13 && moveScale < 1) { if (++fastRun >= 40) { moveScale = Math.min(1, moveScale * 1.08); fastRun = 0; } } else fastRun = 0;
  }
  function render(moving) {
    frames++;
    const base = baseRatio(), want = moving ? Math.max(base * moveScale, 0.5) : base;
    setRatio(want);
    renderer.info.reset();
    env.cameraUp(rig.camera); life.setPixelRatio(curRatio);
    renderer.setRenderTarget(null); renderer.render(scene, rig.camera);
    if (labelsOn) updateLabels();
    overlays.updateLabels(rig.camera, window.innerWidth, window.innerHeight);
    if (hud) hud.drawMap();
    const az = rig.s.az; if (az !== lastAz) { lastAz = az; needle.style.transform = `rotate(${az}rad)`; }
  }
  let lastAz = NaN; const needle = $('needle');
  $('compass').onclick = () => rig.resetAzimuth();

  // ---- labels (HTML overlay, optional) -----------------------------------------------------
  const labelEls = {};
  for (const rec of L.BUILDINGS) {
    const el = document.createElement('div'); el.className = 'lbl'; el.textContent = rec.name;
    el.style.setProperty('--c', L.CATEGORIES[rec.type].color); labelsEl.appendChild(el); labelEls[rec.id] = el;
  }
  const _v = new T.Vector3();
  function updateLabels() {
    const w = window.innerWidth, h = window.innerHeight, big = rig.s.zoom > rig.fitZoom(rig.mode) * 1.6;
    for (const rec of L.BUILDINGS) {
      const el = labelEls[rec.id];
      _v.set(rec._center[0], rec._bbox.max[1] + 1.5, rec._center[1]).project(rig.camera);
      const x = (_v.x * 0.5 + 0.5) * w, y = (-_v.y * 0.5 + 0.5) * h;
      const vis = x > -40 && x < w + 40 && y > 40 && y < h + 20 && (big || rec.style !== 'house' && !rec.strip);
      el.style.display = vis ? 'block' : 'none';
      if (vis) el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }

  // ---- picking ----------------------------------------------------------------------------------
  const ray = new T.Raycaster(); const ndc = new T.Vector2();
  function pick(cx, cy) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1));
    ray.setFromCamera(ndc, rig.camera);
    const hits = ray.intersectObjects(pickables, false);
    for (const h of hits) if (h.object.userData.buildingId) return h.object.userData.buildingId;
    return null;
  }
  let hoverId = null, lastPick = 0;
  const tip = $('tip');
  const noHover = window.matchMedia('(hover: none)');
  function hover(cx, cy, force) {
    if (cx < 0 || noHover.matches) { setHover(null); return; }
    const now = performance.now(); if (!force && now - lastPick < 32) return; lastPick = now;
    const id = pick(cx, cy); setHover(id, cx, cy);
    if (id) { tip.style.transform = `translate(${cx + 16}px,${cy + 14}px)`; }
  }
  /** Glowing hover card: name, category, visited state and two simulated stats. */
  function fillTip(id) {
    const r = recs[id], c = L.CATEGORIES[r.type], st = V.overlayData.buildingStats(id) || {}, seen = progress.isVisited(id);
    tip.style.setProperty('--c', c.color); tip.innerHTML = '';
    const top = document.createElement('div'); top.className = 'tt';
    const d = document.createElement('i'); const b = document.createElement('b'); b.textContent = r.name; top.append(d, b);
    const cs = course.status(id), TAGS = { soon: ['Coming soon', 'lock'], locked: ['Locked', 'lock'], complete: ['Complete ✓', 'seen'], retry: ['Try again', 'new'] };
    const tg = TAGS[cs] || (seen ? ['Explored', 'seen'] : ['New to you', 'new']);
    const sub = document.createElement('div'); sub.className = 'ts'; sub.textContent = c.label; const tag = document.createElement('em'); tag.textContent = tg[0]; tag.className = tg[1]; sub.appendChild(tag);
    const rows = document.createElement('div'); rows.className = 'tr';
    const TH = (cfg.theme || (V.theme && V.theme.current) || {}), sales = (TH.preset || '') === 'sales-support';
    const people = st.residents ? [st.residents.toLocaleString('en-US'), sales ? 'customers' : 'residents'] : [st.workers ? st.workers.toLocaleString('en-US') : '0', sales ? 'team' : 'staff'];
    [[people[0], people[1]], [Math.round(st.happiness || 0) + '%', sales ? 'CSAT' : 'happiness']].forEach(([v, l]) => { const x = document.createElement('span'); x.innerHTML = '<b></b><small></small>'; x.firstChild.textContent = v; x.lastChild.textContent = l; rows.appendChild(x); });
    tip.append(top, sub, rows); tip.hidden = false;
  }
  function setHover(id, cx, cy) {
    if (id !== hoverId) {
      hoverId = id; placeHL(hoverHL, id ? recs[id] : null);
      if (id) fillTip(id); else tip.hidden = true;
      canvas.style.cursor = id ? 'pointer' : '';
      ui.setHoverItem(id); wake();
    }
    if (id && cx != null) tip.style.transform = `translate(${cx + 16}px,${cy + 14}px)`;
  }

  // ---- selection ---------------------------------------------------------------------------------
  let selectedId = null;
  function select(id, opts) {
    opts = opts || {};
    selectedId = id; placeHL(selHL, id ? recs[id] : null);
    if (V.EMBED && !opts.fromParent) parent.postMessage({ type: 'village:selected', id: id || null }, '*');
    if (id) { exploreBuilding(id); course.setLocation(id); if (!opts.fromParent) analytics.track('visit', id); if (tour) tour.notify('select'); }
    ui.showInfo(id ? recs[id] : null);
    if (id && opts.fly !== false) focus(id);
    wake();
  }
  /** First time a building is opened it lights up: XP, a chime, the sheet badge, and the quest path restarts from there. */
  function exploreBuilding(id) {
    const before = progress.level().index, prevCount = progress.count();
    if (!progress.visit(id)) return;
    quests.notifyVisit(id); sound.visit();
    const r = recs[id], lv = progress.level(), xp = progress.xpOf(id);
    const line = cfg.copy.visit[progress.count() % cfg.copy.visit.length];
    ui.refreshVisited();
    if (hud) {
      hud.refreshStats();
      hud.pulseXP(prevCount, progress.count(), progress.total);
      hud.flashBadge(xp);
      // Visit stays in the activity log + sheet badge; the lane is skipped while the info sheet is open.
      hud.notify({ kind: 'visit', title: r.name, xp, detail: line + ' ' + progress.count() + ' of ' + progress.total + ' places so far.' });
      if (lv.index > before) { hud.pulseLevel(); hud.notify({ kind: 'level', title: lv.title, detail: lv.xp + ' XP and counting.' }); }
      if (progress.count() === progress.total) hud.notify({ kind: 'quest', title: cfg.copy.allVisited, ms: 3500 });
      hud.drawMap(true);
    }
  }
  function focus(id) {
    const rec = recs[id]; if (!rec) return;
    rig.flyTo(rec._center[0], rec._center[1], rig.zoomForBox(rec._bbox), rig.freeCenter(), rig.mode === 'iso' ? rec._bbox.max[1] * 0.5 / Math.tan(V.ISO_EL) * 0.85 : 0);
  }

  // ---- toggles -------------------------------------------------------------------------------------
  function setLabels(on) { labelsOn = !!on; labelsEl.style.display = labelsOn ? 'block' : 'none'; ui.setToggle('labels', labelsOn); wake(); }

  // ---- export --------------------------------------------------------------------------------------
  async function exportGLB() { return V.exportGLB(root); }
  /** One building's blockout in its own frame: centred on its lot, base at y=0, metres, Y-up, front facing +Z. */
  async function exportBuildingGLB(id) {
    const g = bgroup.children.find((c) => c.name === id); if (!g) throw new Error('No building ' + id);
    const c = g.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0);
    const w = new T.Group(); w.add(c); w.updateMatrixWorld(true);
    return V.exportGLB(w);
  }

  // ---- uploaded models (models/<id>.glb) -----------------------------------------------------------------
  const models = {};
  function loadModel(id, url) {
    const rec = recs[id], g = detached[id];
    if (!rec || !g || !window.GLTFLoader) return Promise.resolve(false);
    models[id] = { state: 'loading', url };
    return new window.GLTFLoader().loadAsync(url).then((gltf) => {
      const node = gltf.scene; node.name = 'model-' + id;
      node.position.set(rec.x, 0, rec.z); node.rotation.y = g.rotation.y;
      let tris = 0, meshes = 0;
      node.traverse((o) => { if (o.isMesh) { meshes++; o.castShadow = true; o.receiveShadow = true; o.userData.buildingId = id; const gg = o.geometry; tris += (gg.index ? gg.index.count : gg.attributes.position.count) / 3; } });
      overlays.patch(node); scene.add(node);
      if (blockRender[id]) blockRender[id].visible = false;
      models[id] = { state: 'ready', url, node, tris: Math.round(tris), meshes };
      renderer.shadowMap.needsUpdate = true; wake(); return true;
    }).catch((err) => {
      models[id] = { state: 'error', url, error: String((err && err.message) || err) };
      console.info('[village] model for ' + id + ' did not load, keeping the blockout:', models[id].error);
      if (blockRender[id]) blockRender[id].visible = true; wake(); return false;
    });
  }
  const modelsReady = Promise.all(detIds.map((id) => loadModel(id, recs[id].model.url)));
  async function downloadGLB() {
    const buf = await exportGLB();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' })); a.download = 'village-layout.glb';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return buf.byteLength;
  }

  ui = V.createUI({
    recs, categories: L.CATEGORIES, rig,
    actions: { select, hoverItem: (id) => { setHover(id); }, setLabels, toggleLabels: () => setLabels(!labelsOn), exportGLB: downloadGLB, course, setMotion: (m) => setMotion(m), startTour: () => tour && tour.start(true),
      markComplete: (id) => { const r = course.complete(id, { source: 'manual' }); return r; }, isVisited: (id) => progress.isVisited(id), stats: (id) => overlays.statRows(id), closeLayers: () => { overlays.setPanel(false); hud && hud.closeAll(); }, focusSelected: () => selectedId && focus(selectedId), selected: () => selectedId, resize },
  });

  quests = V.createQuests({ scene, recs, progress, env, overlays, cfg, wake: () => wake(),
    notify: (qd) => { sound.quest(); hud.notify({ kind: 'quest', title: qd.title, xp: qd.xp, detail: qd.done, ms: 2800 }); } });
  function setLife(on) { life.setEnabled(on); hud.setLifeBtn(); wake(); }
  hud = V.createHUD({ recs, rig, env, life, overlays, progress, quests, sound, cfg, course,
    actions: { flyTo: jumpTo, setLife, resize, click: () => sound.click(), select } });
  // module + course completion: card, stats, a warm note in the lane, the LMS (course.js) and the usage counts
  course.onChange((ev) => {
    ui.refreshCourse(); hud.refreshCourse(); hud.drawMap(true);
    if (ev.kind === 'done' && recs[ev.id]) {
      sound.quest(); const c = course.counts(), sc = course.state().scores[ev.id];
      const line = cfg.copy.moduleDone[c.completedModules % cfg.copy.moduleDone.length];
      hud.notify({ kind: 'module', title: recs[ev.id].name + ' complete', detail: line + ' ' + progressText() + '.', ms: 3000 });
      analytics.track('module_complete', ev.id, { score: sc });
    } else if (ev.kind === 'retry' && recs[ev.id]) hud.notify({ kind: 'info', title: 'Not quite yet at ' + recs[ev.id].name, detail: 'Have another go whenever you’re ready.', ms: 3000 });
    if (ev.courseJustCompleted) { hud.notify({ kind: 'course', title: cfg.copy.courseDone, ms: 4200 }); analytics.track('course_complete', '', { score: course.score() }); }
  });
  function progressText() { const c = course.counts(); return cfg.copy.courseProgress.replace('{done}', c.done).replace('{total}', c.total); }
  hud.setSoundBtn(sound.status());
  const perf = () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures, programs: renderer.info.programs.length, pixelRatio: curRatio, moveScale, life: life.enabled(), lifeCounts: life.counts(), layers: overlays.active(), merge: optimized.stats });
  Object.assign(app, { models: () => Object.fromEntries(Object.entries(models).map(([k, v]) => [k, { state: v.state, tris: v.tris || 0, meshes: v.meshes || 0, error: v.error || null }])), modelsReady, exportBuildingGLB, citySource: V.CITY_SOURCE || 'embedded', perf, overlays, env, life, progress, quests, sound, hud, setLife, rig, select, pick, setLabels, exportGLB, downloadGLB, wake, render, ui,
    course, lms, analytics, progressText, selected: () => selectedId, setMotion: (m) => setMotion(m), motion: () => ({ pref: motionPref, calm: calm() }), emptyLots: () => L.EMPTY_LOTS.map((l) => l.id), lotsBuilt: () => lotsBuilt.slice(),
    screenPos(id) { const rec = recs[id]; _v.set(rec._center[0], Math.min(rec._bbox.max[1] * 0.5, 4), rec._center[1]).project(rig.camera); return [(_v.x * 0.5 + 0.5) * window.innerWidth, (-_v.y * 0.5 + 0.5) * window.innerHeight]; },
    stats: V.SCATTER, hoverId: () => hoverId, selectedId: () => selectedId });
  window.VillageApp = app;

  window.addEventListener('resize', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  // ---- motion: 'auto' follows the device's reduce-motion setting; 'calm' / 'full' are the visitor's own choice (Controls & help).
  // Calm = no traffic, walkers or weather particles, no camera fly-ins (the camera jumps), gentler CSS animation.
  const motionMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let motionPref = 'auto'; try { motionPref = localStorage.getItem('village.motion') || 'auto'; } catch (e) { /* ignore */ }
  if (!['auto', 'calm', 'full'].includes(motionPref)) motionPref = 'auto';
  const calm = () => motionPref === 'calm' || (motionPref === 'auto' && !!(motionMq && motionMq.matches));
  let lastCalm = null;
  function applyMotion() {
    const c = calm(); document.body.classList.toggle('calm', c); rig.reduceMotion = c;
    if (c !== lastCalm) { if (c) life.setEnabled(false); else if (lastCalm !== null && qs.get('life') !== '0') life.setEnabled(true); }
    lastCalm = c; hud.setLifeBtn(); ui.setMotion(motionPref, c); wake();
  }
  function setMotion(m) { if (!['auto', 'calm', 'full'].includes(m)) return; motionPref = m; try { localStorage.setItem('village.motion', m); } catch (e) { /* ignore */ } applyMotion(); }
  if (motionMq && motionMq.addEventListener) motionMq.addEventListener('change', () => { if (motionPref === 'auto') applyMotion(); });
  applyMotion();
  resize(); rig.home(true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); frame.prev = 0; wake(); } });
  renderer.shadowMap.needsUpdate = true;
  wake();
  requestAnimationFrame(() => requestAnimationFrame(() => { $('loading').classList.add('done'); }));
  const hint = $('hint');
  function showHint(text, ms) { hint.textContent = text; hint.hidden = false; hint.classList.add('show'); clearTimeout(showHint.t); showHint.t = setTimeout(() => { hint.classList.remove('show'); setTimeout(() => { hint.hidden = true; }, 400); }, ms); }
  // first-time tour (replaces the v4–v6 one-line hint); replay from Controls & help
  tour = V.createTour({ cfg, actions: { progressText: () => (course.counts().total ? progressText() : '') } });
  if (!V.EMBED) setTimeout(() => tour.start(false), 1400);
  app.tour = tour;
  V.watchPhone((phone) => {
    if (phone) { const side = $('sidebar'); side.classList.remove('open'); document.body.classList.remove('side-open', 'more-open'); }
    V.syncScrim && V.syncScrim(); resize(); wake();
  });
  const scrimObs = new MutationObserver(() => V.syncScrim && V.syncScrim());
  scrimObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  ['layers', 'sky', 'quests', 'help', 'info', 'sidebar'].forEach((id) => { const n = $(id); if (n) scrimObs.observe(n, { attributes: true, attributeFilter: ['hidden', 'class'] }); });
  document.addEventListener('touchmove', (e) => {
    if (e.target.closest && e.target.closest('#layers, #sky, #quests, #help, #info, #sidebar, #legend, #quest, #statsbar, #topbar .controls, #minimap')) return;
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });
  app.showHint = showHint;
  const h = decodeURIComponent((location.hash || '').slice(1));
  if (h && recs[h]) select(h);

  // ---- the way into the admin dashboard: long-press the title (or add ?admin to the URL). It only opens admin/,
  // which has its own sign-in; nothing here can edit the town.
  const logo = document.querySelector('#topbar h1');
  if (logo && !V.EMBED && !window.VILLAGE_PACKAGE) {
    let lp = 0;
    const cancel = () => clearTimeout(lp);
    logo.addEventListener('pointerdown', () => { cancel(); lp = setTimeout(() => { location.href = 'admin/'; }, 1100); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => logo.addEventListener(ev, cancel));
    logo.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---- admin preview bridge (index.html?embed=admin inside admin/) --------------------------------------
  if (V.EMBED) {
    document.body.classList.add('embed');
    const post = (m, tr) => parent.postMessage(m, '*', tr || []);
    const viewState = () => ({ mode: rig.mode, x: rig.t.x, z: rig.t.z, zoom: rig.t.zoom, az: rig.t.az });
    if (V.EMBED_VIEW) {
      const v = V.EMBED_VIEW; if (v.mode && v.mode !== rig.mode) rig.setMode(v.mode);
      for (const k of ['x', 'z', 'zoom', 'az']) if (typeof v[k] === 'number') { rig.t[k] = v[k]; rig.s[k] = v[k]; }
      rig.apply(); wake();
    }
    /** Live sign edit: repaint the sign texture in place (the merged material keeps its map slot), no rebuild needed. */
    function swapSign(rec, text) {
      if (text === rec.sign) return;
      const fg = V.luma(rec.accent) > 0.45 ? '#15151b' : '#ffffff', oldTex = V.signTex(rec.sign, rec.accent, fg), newTex = V.signTex(text, rec.accent, fg);
      const shared = Object.values(recs).some((r) => r !== rec && r.sign === rec.sign && r.accent === rec.accent);
      if (!shared) scene.traverse((o) => { if (!o.material) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map === oldTex) m.map = newTex; }); });
      rec.sign = text; wake();
    }
    function patchBuilding(id, f) {
      const rec = recs[id]; if (!rec || !f) return;
      if (typeof f.name === 'string' && f.name.trim()) { rec.name = f.name.trim(); if (labelEls[id]) labelEls[id].textContent = rec.name; const it = document.querySelector('.item[data-id="' + CSS.escape(id) + '"] span'); if (it) it.textContent = rec.name; }
      if (typeof f.description === 'string') rec.description = f.description;
      if (typeof f.sign === 'string' && f.sign.trim()) swapSign(rec, f.sign.trim().slice(0, 40).toUpperCase());
      if (f.scenario && typeof f.scenario === 'object') { const sc = {}; for (const k of ['id', 'title', 'url', 'open', 'text']) if (typeof f.scenario[k] === 'string' && f.scenario[k].trim()) sc[k] = f.scenario[k].trim(); if (Object.keys(sc).length) cfg.scenarios.byBuilding[id] = sc; else delete cfg.scenarios.byBuilding[id]; }
      if (selectedId === id) ui.showInfo(rec);
      if (hoverId === id) fillTip(id);
      wake();
    }
    window.addEventListener('message', async (e) => {
      if (e.source !== parent || !e.data || typeof e.data.type !== 'string') return;
      const m = e.data;
      if (m.type === 'village:select') { if (m.id !== selectedId) select(m.id && recs[m.id] ? m.id : null, { fromParent: true, fly: m.fly !== false }); }
      else if (m.type === 'village:patch') patchBuilding(m.id, m.fields);
      else if (m.type === 'village:view') post({ type: 'village:view', reqId: m.reqId, view: viewState() });
      else if (m.type === 'village:export') {
        try {
          const buf = m.kind === 'town' ? await exportGLB() : await exportBuildingGLB(m.id);
          post({ type: 'village:exported', reqId: m.reqId, buffer: buf }, [buf]);
        } catch (err) { post({ type: 'village:exported', reqId: m.reqId, error: String((err && err.message) || err) }); }
      }
    });
    const summary = () => ({ ids: Object.keys(recs), stats: Object.fromEntries(Object.keys(recs).map((id) => [id, V.overlayData.buildingStats(id)])), bbox: Object.fromEntries(Object.keys(recs).map((id) => [id, recs[id]._bbox])), models: app.models(), perf: perf() });
    modelsReady.then(() => setTimeout(() => post(Object.assign({ type: 'village:ready' }, summary())), 50));
  }
})();
