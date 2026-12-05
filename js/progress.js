/* progress.js — visited / unvisited buildings, XP and levels, saved to localStorage.
 *
 * Unvisited buildings float a small glowing diamond (their category colour). Click one and it bursts, the diamond is
 * replaced by a soft lit footprint, and the counter ticks up. All of it is two InstancedMeshes (+ a few pooled rings
 * while a burst plays), so it costs ~2 draw calls whatever the number of buildings.
 *
 * Integration hooks (e.g. for SCORM / xAPI / an LMS) — see HANDOFF.md:
 *   window.VillageHooks = { onVisit(detail), onQuest(detail), onProgress(snapshot) }   (all optional)
 *   window event 'village:visit' / 'village:quest'      (CustomEvent, detail = { id, ... })
 *   VillageApp.progress.export() / .import(snapshot) / .reset()
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  V.createProgress = function ({ scene, recs, cfg, wake }) {
    cfg = cfg || V.townConfig.data;
    const P = cfg.progress, L = V.layout;
    // Only Active buildings count (Coming-soon ones are on the map but not part of anyone's progress; empty lots are not in recs at all)
    const ids = Object.keys(recs).filter((id) => recs[id].status !== 'soon'), total = ids.length, counts = (id) => ids.includes(id);
    let store = { v: 1, visited: {}, quests: {} };
    const listeners = [];
    try { const raw = localStorage.getItem(P.storageKey); if (raw) { const o = JSON.parse(raw); if (o && o.v === 1) store = Object.assign(store, o); } } catch (e) { /* storage blocked: progress lasts for this session */ }
    const save = () => { try { localStorage.setItem(P.storageKey, JSON.stringify(store)); } catch (e) { /* ignore */ } };
    const xpOf = (id) => (P.overrides[id] && P.overrides[id].xp) || P.xpPerBuilding;

    // ---- visuals -------------------------------------------------------------------------------------------------------
    const root = new T.Group(); root.name = 'progress'; root.userData.noExport = true; scene.add(root);
    const uTime = { value: 0 };
    const gem = new T.OctahedronGeometry(1.5, 0); gem.scale(1, 1.7, 1);
    const gemMat = new T.ShaderMaterial({
      uniforms: { uTime, uAmb: { value: 1 } },
      vertexShader: `uniform float uTime; varying vec3 vC; varying float vL;
        void main(){ vec3 col = vec3(1.0);\n#ifdef USE_INSTANCING_COLOR\n col = instanceColor;\n#endif
          float ph = float(gl_InstanceID) * 1.7; vec4 p = instanceMatrix * vec4(position, 1.0); float bob = sin(uTime * 1.8 + ph) * 0.55;
          float a = uTime * 0.9 + ph; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); vec4 c = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 rel = (instanceMatrix * vec4(position, 0.0)).xyz; rel.xz = R * rel.xz; p = vec4(c.xyz + rel + vec3(0.0, bob, 0.0), 1.0);
          vC = col; vL = 0.62 + 0.38 * normalize(rel).y; gl_Position = projectionMatrix * modelViewMatrix * p; }`,
      fragmentShader: 'varying vec3 vC; varying float vL; void main(){ gl_FragColor = vec4(vC * (0.55 + 0.75 * vL), 1.0);\n#include <colorspace_fragment>\n}',
    });
    const marks = new T.InstancedMesh(gem, gemMat, total); marks.frustumCulled = false; marks.renderOrder = 15; root.add(marks);
    const padGeo = new T.PlaneGeometry(1, 1); padGeo.rotateX(-Math.PI / 2);
    const padMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime },
      vertexShader: `varying vec2 vU; varying vec3 vC; varying vec2 vS; void main(){ vU = position.xz; vC = vec3(1.0);\n#ifdef USE_INSTANCING_COLOR\n vC = instanceColor;\n#endif
        vS = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime; varying vec2 vU; varying vec3 vC; varying vec2 vS;
        void main(){ vec2 q = abs(vU) * vS; vec2 hs = vS * 0.5; vec2 d = hs - q; float e = min(d.x, d.y); // distance to the rectangle's edge in metres
          float edge = smoothstep(0.9, 0.0, e) , fill = 0.14; float a = max(edge * 0.9, fill) * (0.82 + 0.18 * sin(uTime * 1.3)); a *= step(0.0, e);
          gl_FragColor = vec4(vC * a, a);\n#include <colorspace_fragment>\n}`,
    });
    const pads = new T.InstancedMesh(padGeo, padMat, total); pads.frustumCulled = false; pads.renderOrder = 14; root.add(pads);
    const order = ids.slice();
    const cat = (id) => new T.Color(L.CATEGORIES[recs[id].type].color);
    const _m = new T.Object3D(), bursts = [], ringGeo = new T.RingGeometry(0.82, 1, 48); ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const m = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, opacity: 0 })); m.visible = false; m.renderOrder = 24; root.add(m); bursts.push({ m, t: -1, id: null });
    }
    let flares = []; // gems shrinking away: { idx, t }
    function layoutInstances() {
      let mi = 0, pi = 0;
      for (const id of order) {
        const r = recs[id], vis = !!store.visited[id], c = cat(id);
        if (!vis) {
          _m.position.set(r._center[0], Math.max(4, r._bbox.max[1]) + 3.4, r._center[1]); _m.rotation.set(0, 0, 0); _m.scale.setScalar(1); _m.updateMatrix(); marks.setMatrixAt(mi, _m.matrix); marks.setColorAt(mi, c); mi++;
        } else {
          const sx = r._bbox.max[0] - r._bbox.min[0] + 3, sz = r._bbox.max[2] - r._bbox.min[2] + 3;
          _m.position.set(r._center[0], 0.42, r._center[1]); _m.rotation.set(0, 0, 0); _m.scale.set(sx, 1, sz); _m.updateMatrix(); pads.setMatrixAt(pi, _m.matrix); pads.setColorAt(pi, c); pi++;
        }
      }
      marks.count = mi; pads.count = pi;
      marks.instanceMatrix.needsUpdate = true; pads.instanceMatrix.needsUpdate = true;
      if (marks.instanceColor) marks.instanceColor.needsUpdate = true; if (pads.instanceColor) pads.instanceColor.needsUpdate = true;
      marks.visible = mi > 0; pads.visible = pi > 0;
    }
    layoutInstances();

    // ---- state ----------------------------------------------------------------------------------------------------------
    const count = () => ids.filter((id) => store.visited[id]).length;
    const questXp = () => Object.values(store.quests).reduce((a, q) => a + (q.xp || 0), 0);
    const xp = () => ids.reduce((a, id) => a + (store.visited[id] ? xpOf(id) : 0), 0) + questXp();
    function level() { const x = xp(); let cur = P.levels[0], next = null; for (let i = 0; i < P.levels.length; i++) { if (x >= P.levels[i].xp) { cur = P.levels[i]; next = P.levels[i + 1] || null; } } return { title: cur.title, xp: x, from: cur.xp, to: next ? next.xp : null, index: P.levels.indexOf(cur) }; }
    function snapshot() { return { version: 1, visited: ids.filter((id) => store.visited[id]), total, percent: Math.round(count() / total * 100), xp: xp(), level: level().title, quests: Object.keys(store.quests), complete: count() === total, savedAt: new Date().toISOString() }; }
    function fire(kind, detail) {
      const H = window.VillageHooks;
      try { if (H && H[kind]) H[kind](detail); } catch (e) { console.warn('VillageHooks.' + kind, e); }
      try { if (kind === 'onVisit') window.dispatchEvent(new CustomEvent('village:visit', { detail })); else if (kind === 'onQuest') window.dispatchEvent(new CustomEvent('village:quest', { detail })); } catch (e) { /* ignore */ }
    }
    function changed() { save(); listeners.forEach((f) => f(snapshot())); fire('onProgress', snapshot()); wake(); }

    function visit(id) {
      if (!counts(id) || store.visited[id]) return false;
      store.visited[id] = Date.now();
      const r = recs[id], b = bursts.find((x) => x.t < 0) || bursts[0], c = cat(id);
      b.t = 0; b.id = id; b.m.material.color.copy(c); b.m.position.set(r._center[0], 0.6, r._center[1]); b.m.visible = true; b.maxR = Math.max(r._bbox.max[0] - r._bbox.min[0], r._bbox.max[2] - r._bbox.min[2]) * 0.9 + 6;
      layoutInstances(); fire('onVisit', { id, name: r.name, category: r.type, visited: count(), total, xp: xpOf(id) });
      changed(); return true;
    }
    function reset() { store = { v: 1, visited: {}, quests: {} }; layoutInstances(); changed(); listeners.forEach((f) => f(snapshot(), 'reset')); }
    function importSnap(s) { if (!s || !Array.isArray(s.visited)) return false; store.visited = {}; s.visited.forEach((id) => { if (counts(id)) store.visited[id] = Date.now(); }); layoutInstances(); changed(); return true; }
    /** Restore visits + finished quests (e.g. from SCORM suspend_data) without firing per-visit events. */
    function importStore(o) { if (!o) return; (o.visited || []).forEach((id) => { if (counts(id) && !store.visited[id]) store.visited[id] = Date.now(); }); (o.quests || []).forEach((q) => { if (!store.quests[q]) store.quests[q] = { ts: Date.now(), xp: ((cfg.quests || []).find((x) => x.id === q) || {}).xp || 0 }; }); layoutInstances(); save(); }

    function tick(now, dt, amb) {
      uTime.value = now; gemMat.uniforms.uAmb.value = amb;
      let busy = false;
      for (const b of bursts) {
        if (b.t < 0) continue; b.t += dt; const k = b.t / 1.1; busy = true;
        if (k >= 1) { b.t = -1; b.m.visible = false; continue; }
        const r = 3 + k * b.maxR; b.m.scale.set(r, 1, r); b.m.material.opacity = (1 - k) * (1 - k) * 0.9;
      }
      return busy;
    }
    return {
      root, tick, visit, reset, count, total, xp, level, snapshot, import: importSnap, importStore, export: snapshot, xpOf, ids, counts,
      isVisited: (id) => !!store.visited[id], store: () => store, save, changed,
      onChange(f) { listeners.push(f); },
      animated: () => marks.visible, // markers bob only while the town is animating (see main.js)
      setBobbing(on) { gemMat.uniforms.uTime.value = on ? uTime.value : 0; },
    };
  };
})();
