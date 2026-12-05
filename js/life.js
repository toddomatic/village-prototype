/* life.js — the town comes alive: cars on the road polylines + roundabout, walkers on the sidewalks, fountain sparkle,
 * streetlamp pools + headlights at night, rain and snow. Everything is instanced / GPU-animated:
 *   cars (2 draw calls) · walkers (1) · headlights (1) · lamp pools (1) · fountain (1) · rain (1) · snow (1)
 * Motion is CPU-simple (a few dozen agents). Nothing renders continuously unless `enabled` — pause it and the town goes
 * back to render-on-demand (0 frames while idle).
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const D = () => V.overlayData;

  V.createLife = function ({ scene, env, cfg, wake }) {
    cfg = cfg || V.townConfig.data;
    const root = new T.Group(); root.name = 'life'; root.userData.noExport = true; scene.add(root);
    const rand = V.rng ? V.rng(4242) : Math.random;
    const data = D().simulate();
    const uTime = { value: 0 };
    let enabled = true, tAcc = 0, lastNow = 0;

    // ---- road sampling ---------------------------------------------------------------------------------------------
    const roads = data.roads.map((r) => ({ r, len: r.s[r.s.length - 1], mean: r.load.reduce((a, b) => a + b, 0) / r.load.length }));
    function sample(rd, s, out) { // point + unit heading along increasing s
      const P = rd.r.pts, S = rd.r.s; let lo = 0, hi = S.length - 1;
      s = rd.r.closed ? ((s % rd.len) + rd.len) % rd.len : clamp(s, 0, rd.len);
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
      const a = P[lo], b = P[hi], l = S[hi] - S[lo] || 1, t = (s - S[lo]) / l, dx = (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1] || 1e-6), dz = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1] || 1e-6);
      out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.dx = dx; out.dz = dz; return out;
    }
    const lerpLoad = (rd, s) => rd.r.load[clamp(Math.round((s / rd.len) * (rd.r.load.length - 1)), 0, rd.r.load.length - 1)];

    // ---- agents ------------------------------------------------------------------------------------------------------
    const lanes = [];
    for (const rd of roads) {
      if (rd.r.ring) lanes.push({ rd, dir: -1, w: rd.len * (0.5 + rd.mean) * 1.2 }); // counter-clockwise (right-hand traffic)
      else { lanes.push({ rd, dir: 1, w: rd.len * (0.2 + rd.mean) }); lanes.push({ rd, dir: -1, w: rd.len * (0.2 + rd.mean) }); }
    }
    const wsum = lanes.reduce((a, l) => a + l.w, 0), NCAR = cfg.life.cars, NWALK = cfg.life.walkers;
    // lane geometry: a lane is a road polyline + a fixed sideways offset. Cars keep right (offset ±23 % of the road width, so
    // opposite directions never share space); walkers use the sidewalk, shifted a little per direction.
    const laneOff = (rd) => rd.r.width * (rd.r.ring ? 0.2 : 0.23), walkOff = (rd) => rd.r.width / 2 + 0.95, WALK_SHIFT = 0.52;
    const _t = {};
    const carSpec = lanes.map((ln) => ({ road: roads.indexOf(ln.rd), len: ln.rd.len, closed: !!ln.rd.r.closed, at(p, out) {
      const sx = ln.dir > 0 ? p : ln.rd.len - p; sample(ln.rd, sx, _t); const lat = ln.dir * laneOff(ln.rd); out.x = _t.x - _t.dz * lat; out.z = _t.z + _t.dx * lat; return out; } }));
    const walkLanes = []; roads.forEach((rd) => { for (const side of [-1, 1]) for (const dir of [1, -1]) walkLanes.push({ rd, side, dir }); });
    const walkSpec = walkLanes.map((ln) => ({ road: roads.indexOf(ln.rd), len: ln.rd.len, closed: !!ln.rd.r.closed, at(p, out) {
      const sx = ln.dir > 0 ? p : ln.rd.len - p; sample(ln.rd, sx, _t); const lat = ln.side * walkOff(ln.rd) + ln.dir * WALK_SHIFT; out.x = _t.x - _t.dz * lat; out.z = _t.z + _t.dx * lat; return out; } }));
    const CAR = { len: 4.3, wid: 1.95 }, WALKER_R = 0.3 * 1.35;
    const carSim = V.createTraffic({ lanes: carSpec, D: 6.6, len: CAR.len, gap: 1.6, accel: 3, brake: 6.5, rand, sample: 0.75 });
    const walkSim = V.createTraffic({ lanes: walkSpec, D: 2.6, len: 2 * WALKER_R + 0.2, gap: 0.2, accel: 1.6, brake: 3.2, rand, sample: 0.4 });
    const cars = [];
    lanes.forEach((ln, li) => {
      const want = Math.max(ln.rd.r.ring ? 5 : 1, Math.round(NCAR * ln.w / wsum)), n = Math.min(want, Math.max(1, Math.floor(ln.rd.len / 11)));
      for (let i = 0; i < n; i++) { const ag = carSim.add(li, 8, null); if (ag) { const c = { ln, ag, rank: 0, color: cars.length, pres: 0, v: 0 }; ag.user = c; cars.push(c); } }
    });
    cars.forEach((c) => { c.rank = rand(); });
    const walkers = [];
    for (let i = 0; i < NWALK; i++) {
      const v = 1.0 + rand() * 0.8; let ag = null, li = -1;
      for (let t = 0; t < 12 && !ag; t++) { li = Math.floor(rand() * walkLanes.length); ag = walkSim.add(li, v, null); }
      if (ag) { const w = { wl: walkLanes[li], ag, v, rank: rand(), ph: rand() * 6.28, pres: 0 }; ag.user = w; walkers.push(w); }
    }
    const carS = (c) => (c.ln.dir > 0 ? c.ag.p : c.ln.rd.len - c.ag.p);        // position along the road polyline
    const walkS = (w) => (w.wl.dir > 0 ? w.ag.p : w.wl.rd.len - w.ag.p);

    const lifeMat = (o) => new T.MeshLambertMaterial(o);
    const palette = ['#e5e7eb', '#f87171', '#60a5fa', '#fbbf24', '#2dd4bf', '#a78bfa', '#f472b6', '#94a3b8', '#fb923c', '#cbd5e1'].map((c) => new T.Color(c));
    const ncarMax = cars.length;
    const body = new T.InstancedMesh(new T.BoxGeometry(4.3, 1.05, 1.95), lifeMat({ color: '#ffffff' }), ncarMax);
    const cabin = new T.InstancedMesh(new T.BoxGeometry(2.3, 0.85, 1.75), lifeMat({ color: '#2a3344' }), ncarMax);
    const tmpC = new T.Color();
    cars.forEach((c, i) => { body.setColorAt(i, tmpC.copy(palette[(i * 7 + Math.floor(c.rank * 10)) % palette.length]).multiplyScalar(0.92)); });
    body.name = 'cars-live'; cabin.name = 'cars-cabin';
    const head = new T.InstancedMesh(new T.CapsuleGeometry(0.3, 0.8, 3, 8), lifeMat({ color: '#ffffff' }), Math.max(1, walkers.length));
    const shirts = ['#d946ef', '#22d3ee', '#facc15', '#ea580c', '#a5b4fc', '#f472b6', '#e2e8f0', '#94a3b8'].map((c) => new T.Color(c));
    walkers.forEach((w, i) => head.setColorAt(i, shirts[i % shirts.length]));
    head.name = 'walkers';
    for (const m of [body, cabin, head]) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.matrixAutoUpdate = true; root.add(m); }

    // headlights: additive cone on the ground ahead of each car
    const hlGeo = new T.PlaneGeometry(1, 1); hlGeo.rotateX(-Math.PI / 2); hlGeo.translate(0.5, 0, 0);
    const hlMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uOn: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uOn; varying vec2 vU; void main(){ float a = (1.0 - vU.x) * (1.0 - abs(vU.y*2.0-1.0)); a = a*a*uOn*0.75; gl_FragColor = vec4(vec3(1.0,0.9,0.6)*a, a);\n#include <colorspace_fragment>\n}',
    });
    const heads = new T.InstancedMesh(hlGeo, hlMat, ncarMax); heads.frustumCulled = false; heads.renderOrder = 22; heads.visible = false; root.add(heads);

    // lamp pools (one instanced additive disc under every streetlight)
    const lamps = (V.scatterData && V.scatterData.lights) || [];
    const poolGeo = new T.PlaneGeometry(1, 1); poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uOn: env.U.uNight },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uOn; varying vec2 vU; void main(){ float d = length(vU*2.0-1.0); float a = pow(max(0.0,1.0-d),1.8)*uOn*0.5; gl_FragColor = vec4(vec3(1.0,0.82,0.45)*a, a);\n#include <colorspace_fragment>\n}',
    });
    const pools = new T.InstancedMesh(poolGeo, poolMat, Math.max(1, lamps.length)); pools.frustumCulled = false; pools.renderOrder = 21; pools.visible = false;
    { const o = new T.Object3D(); lamps.forEach((l, i) => { o.position.set(l.x + l.tx * 1.4, 0.4, l.z + l.tz * 1.4); o.scale.set(15, 1, 15); o.updateMatrix(); pools.setMatrixAt(i, o.matrix); }); pools.count = lamps.length; pools.instanceMatrix.needsUpdate = true; }
    root.add(pools);

    // ---- fountain sparkle -------------------------------------------------------------------------------------------------
    const NSP = 90, spPos = new Float32Array(NSP * 3), spSeed = new Float32Array(NSP * 3);
    for (let i = 0; i < NSP; i++) { spSeed[i * 3] = rand(); spSeed[i * 3 + 1] = rand(); spSeed[i * 3 + 2] = rand(); }
    const spGeo = new T.BufferGeometry(); spGeo.setAttribute('position', new T.BufferAttribute(spPos, 3)); spGeo.setAttribute('aSeed', new T.BufferAttribute(spSeed, 3));
    const pxU = { value: 1 };
    const spMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime, uPx: pxU },
      vertexShader: `attribute vec3 aSeed; uniform float uTime; uniform float uPx; varying float vA;
        void main(){ float ph = fract(aSeed.x + uTime * (0.45 + aSeed.y * 0.3)); float ang = aSeed.z * 6.2831; float r = (0.4 + aSeed.y * 3.9) * (1.0 - (1.0 - ph) * (1.0 - ph)) ;
          float y = 6.5 + 7.0 * (aSeed.y * 0.6 + 0.4) * ph * (1.0 - ph) * 4.0 * 0.5 - (1.0 - 0.0) * ph * ph * 5.4;
          vec3 p = vec3(cos(ang) * r, max(y, 1.3), sin(ang) * r); vA = smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.75, 1.0, ph)) * (0.55 + 0.45 * sin(uTime * 9.0 + aSeed.x * 40.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = 5.0 * uPx; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.1, d) * vA; gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * a, a);\n#include <colorspace_fragment>\n}',
    });
    const spark = new T.Points(spGeo, spMat); spark.frustumCulled = false; spark.renderOrder = 23; root.add(spark);

    // ---- rain + snow (GPU-animated, wrapped around the camera's view) -------------------------------------------------
    const NR = 2200, NS = 1800;
    const mkSeeds = (n) => { const a = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) a[i] = rand(); return a; };
    const wU = { uTime, uCenter: { value: new T.Vector2() }, uSpan: { value: 200 }, uLevel: { value: 0 }, uPx: pxU, uAmb: env.U.uAmb };
    const rainGeo = new T.BufferGeometry(); { const s = mkSeeds(NR), p = new Float32Array(NR * 6), sd = new Float32Array(NR * 6), e = new Float32Array(NR * 2);
      for (let i = 0; i < NR; i++) for (let k = 0; k < 2; k++) { sd.set([s[i * 3], s[i * 3 + 1], s[i * 3 + 2]], (i * 2 + k) * 3); e[i * 2 + k] = k; }
      rainGeo.setAttribute('position', new T.BufferAttribute(p, 3)); rainGeo.setAttribute('aSeed', new T.BufferAttribute(sd, 3)); rainGeo.setAttribute('aEnd', new T.BufferAttribute(e, 1)); }
    const rainMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: Object.assign({}, wU, { uLevel: { value: 0 } }),
      vertexShader: `attribute vec3 aSeed; attribute float aEnd; uniform float uTime, uSpan, uLevel; uniform vec2 uCenter; varying float vA;
        void main(){ float H = 80.0; float y = mod(aSeed.y * H - uTime * (62.0 + aSeed.x * 18.0), H);
          vec3 p = vec3(uCenter.x + (aSeed.x - 0.5) * uSpan, y, uCenter.y + (aSeed.z - 0.5) * uSpan);
          p += vec3(-0.16, 1.0, 0.05) * aEnd * 3.4; vA = step(aSeed.z * 0.97, uLevel) * (0.3 + 0.45 * (1.0 - aEnd));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.72, 0.84, 1.0), vA);\n#include <colorspace_fragment>\n}',
    });
    const rain = new T.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; rain.renderOrder = 30; rain.visible = false; root.add(rain);
    const snowGeo = new T.BufferGeometry(); snowGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(NS * 3), 3)); snowGeo.setAttribute('aSeed', new T.BufferAttribute(mkSeeds(NS), 3));
    const snowMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: Object.assign({}, wU, { uLevel: { value: 0 } }),
      vertexShader: `attribute vec3 aSeed; uniform float uTime, uSpan, uLevel, uPx; uniform vec2 uCenter; varying float vA;
        void main(){ float H = 70.0; float y = mod(aSeed.y * H - uTime * (5.0 + aSeed.x * 4.0), H);
          vec3 p = vec3(uCenter.x + (aSeed.x - 0.5) * uSpan + sin(uTime * 0.7 + aSeed.z * 30.0) * 2.0, y, uCenter.y + (aSeed.z - 0.5) * uSpan + cos(uTime * 0.5 + aSeed.x * 30.0) * 2.0);
          vA = step(aSeed.z * 0.97, uLevel); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = (2.2 + aSeed.y * 2.4) * uPx; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform float uAmb; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.3, d) * vA * 0.9; gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * mix(0.55, 1.0, uAmb), a);\n#include <colorspace_fragment>\n}',
    });
    const snow = new T.Points(snowGeo, snowMat); snow.frustumCulled = false; snow.renderOrder = 30; snow.visible = false; root.add(snow);

    // ---- per-frame --------------------------------------------------------------------------------------------------
    const _o = new T.Object3D(), _s = {}, sm = new T.Matrix4();
    let carFrac = 1, walkFrac = 1, lastActive = 0;
    /** One physics step of the cars and walkers (no drawing). Exposed so tests can fast-forward the town. */
    function simStep(dt) {
      if (!(dt > 0)) return;
      const st = env.state(), slow = 1 - 0.3 * st.rain - 0.35 * st.snowfall;
      for (const c of cars) { const rd = c.ln.rd, load = lerpLoad(rd, carS(c)); c.ag.vFree = Math.max(1.2, (rd.r.ring ? 7 : rd.r.cls === 'arterial' ? 10.5 : 9) * (1 - 0.72 * Math.pow(load, 1.6)) * slow); }
      carSim.step(dt); walkSim.step(dt);
    }
    function place(dt, now) {
      if (enabled) simStep(dt);
      const st = env.state(), act = env.activity(), wk = env.walkers();
      const nC = Math.round(ncarMax * clamp(act, 0, 1)), nW = Math.round(NWALK * clamp(wk, 0, 1));
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i], rd = c.ln.rd, want = c.rank * ncarMax < nC ? 1 : 0;
        c.pres += (want - c.pres) * Math.min(1, dt * 2.2);
        if (c.jump) { c.pres = 0; c.jump = false; }
        // heading-aware sample (travelling in lane.dir); fade in/out near the open ends of a road
        const sS = carS(c); sample(rd, rd.r.closed ? sS : clamp(sS, 0, rd.len), _s);
        const hx = _s.dx * c.ln.dir, hz = _s.dz * c.ln.dir, o = laneOff(rd);
        let sc = clamp(c.pres, 0, 1); if (!rd.r.closed) sc *= Math.min(1, Math.min(sS, rd.len - sS) / 7);
        _o.position.set(_s.x - hz * o, 0.62, _s.z + hx * o); _o.rotation.set(0, -Math.atan2(hz, hx), 0); _o.scale.set(sc, sc, sc); _o.updateMatrix(); body.setMatrixAt(i, _o.matrix);
        _o.position.y = 1.55; _o.translateX(-0.35); _o.updateMatrix(); cabin.setMatrixAt(i, _o.matrix);
        _o.position.set(_s.x - hz * o + hx * 2.1 * sc, 0.34, _s.z + hx * o + hz * 2.1 * sc); _o.scale.set(5.5 * sc, 1, 1.9 * sc); _o.rotation.set(0, -Math.atan2(hz, hx), 0); _o.updateMatrix(); heads.setMatrixAt(i, _o.matrix);
      }
      for (let i = 0; i < walkers.length; i++) {
        const w = walkers[i], rd = w.wl.rd, want = w.rank * NWALK < nW ? 1 : 0; w.pres += (want - w.pres) * Math.min(1, dt * 2);
        if (w.jump) { w.pres = 0; w.jump = false; }
        const sS = walkS(w); sample(rd, rd.r.closed ? sS : clamp(sS, 0, rd.len), _s);
        const o = w.wl.side * walkOff(rd) + w.wl.dir * WALK_SHIFT, px = _s.x - _s.dz * o, pz = _s.z + _s.dx * o;
        let sc = clamp(w.pres, 0, 1) * 1.35; if (!rd.r.closed) sc *= Math.min(1, Math.min(sS, rd.len - sS) / 5);
        const bob = Math.abs(Math.sin(tAcc * 6 * w.v + w.ph)) * 0.18;
        _o.position.set(px, 1.1 + 0.95 * sc * 0.5 + bob * sc, pz); _o.rotation.set(0, 0, 0); _o.scale.set(sc, sc, sc); _o.updateMatrix(); head.setMatrixAt(i, _o.matrix);
      }
      for (const m of [body, cabin, head, heads]) m.instanceMatrix.needsUpdate = true;
    }

    const _lastCam = { x: 0, z: 0, span: 0 };
    function tick(now, dt, rig) {
      if (!lastNow) lastNow = now; lastNow = now;
      const st = env.state();
      if (enabled) { tAcc += dt; uTime.value = tAcc; }
      // headlights + lamp pools only when it is dark
      const dark = st.lamps; hlMat.uniforms.uOn.value = dark; heads.visible = dark > 0.04; pools.visible = dark > 0.04 && lamps.length > 0;
      // weather particles follow the view
      const cam = rig.camera, span = clamp(Math.max(cam.right - cam.left, cam.top - cam.bottom) * 2.1, 90, 520);
      wU.uCenter.value.set(rig.s.x, rig.s.z); wU.uSpan.value = span;
      rain.visible = st.rain > 0.02; snow.visible = st.snowfall > 0.02;
      rainMat.uniforms.uLevel.value = st.rain; snowMat.uniforms.uLevel.value = st.snowfall;
      place(dt, now);
      return enabled;
    }

    return {
      root, tick,
      setEnabled(on) { enabled = !!on; lastNow = 0; wake(); },
      enabled: () => enabled,
      setPixelRatio(r) { pxU.value = r; }, time: () => tAcc,
      counts: () => ({ cars: cars.length, walkers: walkers.length, lamps: lamps.length }),
      simStep,
      /** footprints for the overlap tests: cars as oriented boxes, walkers as circles (all at full size) */
      carBoxes(full) { return cars.map((c, i) => { const rd = c.ln.rd, sS = carS(c); sample(rd, rd.r.closed ? sS : clamp(sS, 0, rd.len), _s); const hx = _s.dx * c.ln.dir, hz = _s.dz * c.ln.dir, o = laneOff(rd); const f = (full ? 1 : clamp(c.pres, 0, 1)) * (rd.r.closed ? 1 : Math.min(1, Math.min(sS, rd.len - sS) / 7)); return { i, x: _s.x - hz * o, z: _s.z + hx * o, hx, hz, hl: CAR.len / 2 * f, hw: CAR.wid / 2 * f, road: rd.r.id, dir: c.ln.dir, v: c.ag.v, shown: f }; }); },
      walkerCircles(full) { return walkers.map((w, i) => { const rd = w.wl.rd, sS = walkS(w); sample(rd, rd.r.closed ? sS : clamp(sS, 0, rd.len), _s); const o = w.wl.side * walkOff(rd) + w.wl.dir * WALK_SHIFT; const f = (full ? 1 : clamp(w.pres, 0, 1)) * (rd.r.closed ? 1 : Math.min(1, Math.min(sS, rd.len - sS) / 5)); return { i, x: _s.x - _s.dz * o, z: _s.z + _s.dx * o, r: WALKER_R * f, shown: f, road: rd.r.id, side: w.wl.side, dir: w.wl.dir, s: +sS.toFixed(1) }; }); },
      traffic: () => ({ cars: carSim.stats(), walkers: walkSim.stats() }),
      /** the sideways offset of every lane from its road's centre line (signed; opposite directions have opposite signs) */
      laneInfo: () => ({ cars: lanes.map((ln) => ({ road: ln.rd.r.id, dir: ln.dir, off: ln.dir * laneOff(ln.rd), width: ln.rd.r.width })), carWidth: CAR.wid, walkers: walkLanes.map((ln) => ({ road: ln.rd.r.id, side: ln.side, dir: ln.dir, off: ln.side * walkOff(ln.rd) + ln.dir * WALK_SHIFT })), walkerR: WALKER_R }),
    };
  };
})();
