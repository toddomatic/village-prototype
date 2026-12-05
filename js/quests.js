/* quests.js — simple quests (config-driven, see town-config.js) with a glowing waypoint beam and an animated road path
 * from the road node nearest the middle of the current view to the target (recomputed once the camera settles). Quests complete themselves when the thing they ask for happens.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  V.createQuests = function ({ scene, recs, progress, env, overlays, cfg, wake, notify }) {
    cfg = cfg || V.townConfig.data;
    const D = V.overlayData, L = V.layout;
    // a visit quest whose building is Coming soon or an empty lot can never finish, so it is skipped (it would block the chain)
    const QC = cfg.quests.filter((q) => q.type !== 'visit' || (recs[q.target] && recs[q.target].status !== 'soon'));
    const root = new T.Group(); root.name = 'quest-waypoint'; root.userData.noExport = true; root.visible = false; scene.add(root);
    const uTime = { value: 0 }, uOn = { value: 1 };
    const listeners = [];
    let activeId = null, showPath = true;
    const MIN_LEG = 24;            // metres: a route shorter than this gets a longer approach so there is always something to follow
    const SETTLE_MS = 400;         // camera must be still this long before the start is re-checked
    let startNode = -1, viewT = 0, viewKey = '', recomputes = 0, lastInfo = null;

    // ---- road graph (from the simulated road polylines) ------------------------------------------------------------------
    const data = D.simulate();
    const nodes = [], adj = [];
    const rid = [];
    data.roads.forEach((r, ri) => { r.pts.forEach((p, i) => { nodes.push({ x: p[0], z: p[1], road: ri }); }); });
    let base = 0; const grid = new Map(), gk = (x, z) => Math.round(x / 6) + ',' + Math.round(z / 6);
    nodes.forEach((n, i) => { adj[i] = []; const k = gk(n.x, n.z); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
    const link = (a, b) => { const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); adj[a].push([b, d]); adj[b].push([a, d]); };
    data.roads.forEach((r) => { for (let i = 0; i < r.pts.length - 1; i++) link(base + i, base + i + 1); if (r.closed) link(base + r.pts.length - 1, base); base += r.pts.length; });
    nodes.forEach((n, i) => { // junctions: link nodes of different roads that sit within a few metres of each other
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const c = grid.get((Math.round(n.x / 6) + dx) + ',' + (Math.round(n.z / 6) + dz)); if (!c) continue; for (const j of c) if (j > i && nodes[j].road !== n.road && Math.hypot(nodes[j].x - n.x, nodes[j].z - n.z) < 5.2) link(i, j); }
    });
    const nearest = (x, z) => { let b = 0, bd = 1e9; nodes.forEach((n, i) => { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
    function route(a, b) {
      const dist = new Float32Array(nodes.length).fill(1e9), prev = new Int32Array(nodes.length).fill(-1), done = new Uint8Array(nodes.length); dist[a] = 0;
      for (let it = 0; it < nodes.length; it++) {
        let u = -1, best = 1e9; for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
        if (u < 0 || u === b) break; done[u] = 1;
        for (const [v, w] of adj[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
      }
      const path = []; for (let c = b; c >= 0; c = prev[c]) path.push(c); return path.reverse().map((i) => [nodes[i].x, nodes[i].z]);
    }

    // ---- visuals: dashed ribbon + beam ---------------------------------------------------------------------------------------
    const ribbonMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime, uOn },
      vertexShader: 'attribute float aS; varying float vS; varying float vV; void main(){ vS = aS; vV = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying float vS; varying float vV;
        void main(){ float d = fract((vS - uTime * 7.0) / 5.5); float dash = smoothstep(0.0, 0.08, d) * (1.0 - smoothstep(0.52, 0.6, d)); float edge = 1.0 - smoothstep(0.55, 1.0, abs(vV * 2.0 - 1.0));
          float a = dash * edge * 0.95 + 0.14 * edge; gl_FragColor = vec4(vec3(0.95, 0.35, 1.0) * (0.7 + 0.5 * dash), a);\n#include <colorspace_fragment>\n}`,
    });
    const ribbon = new T.Mesh(new T.BufferGeometry(), ribbonMat); ribbon.frustumCulled = false; ribbon.renderOrder = 16; root.add(ribbon);
    const beamMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { uTime },
      vertexShader: 'varying float vH; void main(){ vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uTime; varying float vH; void main(){ float a = pow(1.0 - vH, 1.6) * (0.55 + 0.25 * sin(uTime * 3.0)); gl_FragColor = vec4(vec3(0.95, 0.3, 1.0) * a, a);\n#include <colorspace_fragment>\n}',
    });
    const beam = new T.Mesh(new T.CylinderGeometry(1.5, 2.2, 46, 24, 1, true), beamMat); beam.frustumCulled = false; beam.renderOrder = 17; root.add(beam);
    const ringGeo = new T.RingGeometry(0.9, 1, 48); ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uTime; varying vec2 vP; void main(){ float k = fract(uTime * 0.6); float a = (1.0 - k) * 0.9; gl_FragColor = vec4(vec3(0.95, 0.3, 1.0) * a, a);\n#include <colorspace_fragment>\n}',
    });
    const ring = new T.Mesh(ringGeo, ringMat); ring.frustumCulled = false; ring.renderOrder = 17; root.add(ring);

    function buildRibbon(path) {
      const pos = [], uv = [], aS = [], idx = []; let s = 0; const half = 0.85, n = path.length;
      for (let i = 0; i < n; i++) {
        const p = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
        let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        if (i > 0) s += Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]);
        const nx = -tz, nz = tx; pos.push(p[0] + nx * half, 0.55, p[1] + nz * half, p[0] - nx * half, 0.55, p[1] - nz * half); uv.push(0, 0, 0, 1); aS.push(s, s);
        if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('aS', new T.Float32BufferAttribute(aS, 1)); g.setIndex(idx);
      ribbon.geometry.dispose(); ribbon.geometry = g; return s;
    }

    // ---- logic -----------------------------------------------------------------------------------------------------------------
    const done = (id) => !!progress.store().quests[id];
    const catCount = (c) => Object.keys(recs).filter((id) => recs[id].type === c && progress.isVisited(id)).length; // isVisited is only ever true for Active buildings
    function satisfied(q) {
      const es = env.state();
      switch (q.type) {
        case 'visit': return progress.isVisited(q.target);
        case 'visitCount': return progress.count() >= q.count;
        case 'visitCategory': return catCount(q.category) >= q.count;
        case 'layer': return overlays.isOn(q.layer);
        case 'night': return es.night > 0.6;
        case 'weather': return es.weather === q.weather && es.rain + es.snowfall + es.fog > 0.2;
        default: return false;
      }
    }
    function complete(q, silent) {
      if (done(q.id)) return; progress.store().quests[q.id] = { ts: Date.now(), xp: q.xp || 0 };
      progress.changed();
      if (!silent) { try { const H = window.VillageHooks; if (H && H.onQuest) H.onQuest({ id: q.id, title: q.title, xp: q.xp }); window.dispatchEvent(new CustomEvent('village:quest', { detail: { id: q.id, title: q.title, xp: q.xp } })); } catch (e) { /* ignore */ } notify && notify(q); }
    }
    function check(silent) {
      let any = false;
      for (const q of QC) if (!done(q.id) && satisfied(q)) { complete(q, silent); any = true; }
      pickActive(); return any;
    }
    function pickActive() {
      const q = QC.find((x) => !done(x.id)); const id = q ? q.id : null;
      if (id !== activeId) { activeId = id; refreshWaypoint(); }
      listeners.forEach((f) => f(state()));
    }
    function targetOf(q) { return q && q.type === 'visit' && recs[q.target] ? recs[q.target] : null; }
    const view = { x: 0, z: 0 };      // centre of what the camera is looking at (rig target, top-down or isometric)
    const polyLen = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
    /** A road node a short drive from `b` (at least `minDist` along the road), so the learner always has a leg to follow. */
    function approachNode(b, minDist) {
      const dist = new Float32Array(nodes.length).fill(1e9), done = new Uint8Array(nodes.length); dist[b] = 0; let best = -1, bestD = 0;
      for (let it = 0; it < nodes.length; it++) {
        let u = -1, bd = 1e9; for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
        if (u < 0) break; done[u] = 1;
        if (dist[u] >= minDist) { // first node far enough; prefer one that is also on a different road than the target's node (a bend, not a dead straight)
          return u;
        }
        if (dist[u] > bestD) { bestD = dist[u]; best = u; }
        for (const [v, w] of adj[u]) if (dist[u] + w < dist[v]) dist[v] = dist[u] + w;
      }
      return best < 0 ? b : best;
    }
    function startFor(b) {
      let a = nearest(view.x, view.z);
      let path = route(a, b);
      if (a === b || polyLen(path) < MIN_LEG) { a = approachNode(b, MIN_LEG + 6); path = route(a, b); }
      return { a, path };
    }
    function refreshWaypoint() {
      const q = QC.find((x) => x.id === activeId), rec = targetOf(q);
      if (!rec) { root.visible = false; startNode = -1; wake(); return; }
      const b = nearest(rec._center[0], rec._center[1]);
      const { a, path } = startFor(b); startNode = a; recomputes++;
      lastInfo = { start: [nodes[a].x, nodes[a].z], node: a, viewNode: nearest(view.x, view.z), target: b, length: polyLen(path), points: path.length, view: [view.x, view.z] };
      const end = path[path.length - 1] || [rec._center[0], rec._center[1]];
      // last leg: from the road to the building's door side
      const bb = rec._bbox, dx = rec._center[0] - end[0], dz = rec._center[1] - end[1], dl = Math.hypot(dx, dz) || 1;
      const hw = (bb.max[0] - bb.min[0]) / 2, hd = (bb.max[2] - bb.min[2]) / 2, tCut = Math.max(0, dl - Math.min(hw / Math.max(1e-3, Math.abs(dx / dl)), hd / Math.max(1e-3, Math.abs(dz / dl))) - 1.2);
      if (path.length === 1) path.push([end[0] + 0.01, end[1]]);
      path.push([end[0] + dx / dl * tCut, end[1] + dz / dl * tCut]);
      buildRibbon(path);
      beam.position.set(rec._center[0], 23 + 0.6, rec._center[1]); const r = Math.max(hw, hd) + 3; ring.position.set(rec._center[0], 0.7, rec._center[1]); ring.scale.set(r, 1, r);
      root.visible = true; ribbon.visible = showPath; wake();
    }
    /** Called every frame with the camera's current target: cheap compare; re-check the start only after it has been still for a moment. */
    let settleT = 0;
    function watchView(x, z, zoom) {
      const k = Math.round(x * 4) + ',' + Math.round(z * 4) + ',' + Math.round(zoom * 400);
      if (k === viewKey) return; viewKey = k; view.x = x; view.z = z;
      clearTimeout(settleT); settleT = setTimeout(settle, SETTLE_MS);
    }
    function settle() {
      const q = QC.find((x) => x.id === activeId), rec = targetOf(q); if (!rec) return;
      // only the road node nearest the view centre matters: if it is unchanged, the route stays exactly as it is
      if (lastInfo && lastInfo.viewNode === nearest(view.x, view.z) && lastInfo.target === nearest(rec._center[0], rec._center[1])) return;
      refreshWaypoint();
    }
    function state() {
      const q = QC.find((x) => x.id === activeId);
      return { active: q || null, target: targetOf(q) ? q.target : null, showPath, done: QC.filter((x) => done(x.id)).length, total: QC.length, list: QC.map((x) => ({ q: x, done: done(x.id), active: x.id === activeId })) };
    }
    // signals from the rest of the app
    progress.onChange((snap, why) => { if (why === 'reset') { activeId = null; lastInfo = null; } check(false); });
    env.onChange(() => check(false));
    function tick(time) { uTime.value = time; return false; }
    check(true);

    return {
      root, tick, state, check, notifyVisit() { /* the route now starts from the view centre, not the last visit */ }, watchView,
      routeInfo: () => lastInfo && Object.assign({ recomputes }, lastInfo), settleNow: settle, nodeCount: () => nodes.length, nearestNode: (x, z) => { const i = nearest(x, z); return [nodes[i].x, nodes[i].z]; },
      setShowPath(on) { showPath = !!on; ribbon.visible = showPath; wake(); listeners.forEach((f) => f(state())); },
      onUpdate(f) { listeners.push(f); }, reset() { activeId = null; lastInfo = null; check(true); },
      targetPoint() { const q = QC.find((x) => x.id === activeId), r = targetOf(q); return r ? r._center : null; },
      animated: () => root.visible,
    };
  };
})();
