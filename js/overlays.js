/* overlays.js — SimCity-style data layers: geometry, shaders, legend, layer panel and base-town dimming.
 *
 * All layer data comes from js/overlay-data.js (simulated, deterministic). Every layer is built lazily the first time it is
 * switched on and then only toggled with `.visible`, so layers cost nothing at start-up and nothing while off:
 *   - ribbons (roads, pipes, power lines) are merged into one mesh per look (core + soft halo),
 *   - repeated props (poles, valves, manholes, hydrants, population bars) are InstancedMeshes,
 *   - heat maps / zoning are a single canvas texture on one ground plane,
 *   - roof tiles, beams and pads are one vertex-coloured mesh per layer.
 * Only the traffic layer animates; `tick()` reports `true` (keep rendering) only while it is on or the dim is easing,
 * so the render-on-demand loop still sleeps otherwise.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const D = V.overlayData, L = V.layout, TH = D.theme || { layers: {}, names: {}, fields: {}, labels: {}, stats: {}, card: [] };
  const nameOf = (id, fallback) => TH.names[id] || fallback;
  const unitOf = (id) => ((TH.layers[id] || {}).unit) || '';
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  function rampColor(stops, t, out) {
    out = out || new T.Color(); t = clamp(t, 0, 1) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(t)); const a = new T.Color(stops[i]), b = new T.Color(stops[i + 1]);
    return out.copy(a).lerp(b, t - i);
  }
  const css = (hex, a) => { const c = new T.Color(hex); return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`; };
  const hexCss = (c) => '#' + c.getHexString();

  // ================================================================= shaders ==
  const RIB_VERT = `
    attribute float aS; attribute float aU; attribute float aL; attribute float aD; attribute float aDash; attribute vec3 aC;
    varying float vS; varying float vU; varying float vL; varying float vD; varying float vDash; varying vec3 vC;
    void main(){ vS = aS; vU = aU; vL = aL; vD = aD; vDash = aDash; vC = aC; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const RIB_FRAG = `
    uniform vec3 uColor; uniform float uAlpha; uniform float uCore;
    varying float vS; varying float vU; varying float vL; varying float vD; varying float vDash; varying vec3 vC;
    void main(){
      float a = 1.0 - smoothstep(uCore, 1.0, abs(vU));
      if (vDash > 0.0) a *= step(0.42, fract(vS / vDash));
      gl_FragColor = vec4(uColor * vC, a * uAlpha);
      #include <colorspace_fragment>
    }`;
  const TRAF_FRAG = `
    uniform float uTime; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
    varying float vS; varying float vU; varying float vL; varying float vD; varying float vDash; varying vec3 vC;
    vec3 ramp(float l){ l = clamp(l, 0.0, 1.0) * 3.0; if (l < 1.0) return mix(uC0, uC1, l); if (l < 2.0) return mix(uC1, uC2, l - 1.0); return mix(uC2, uC3, l - 2.0); }
    float streak(float e, float row, float pos, float spacing, float phase){
      float d = fract((pos + phase) / spacing);
      return pow(d, 5.0) * (1.0 - smoothstep(0.045, 0.12, abs(e - row)));
    }
    void main(){
      float e = abs(vU);
      float dir = abs(vD) > 0.5 ? vD : (vU > 0.0 ? 1.0 : -1.0);
      float speed = mix(12.0, 2.2, vL * vL);
      float spacing = mix(20.0, 6.0, vL);
      float pos = vS * dir - uTime * speed;
      float s = max(streak(e, 0.34, pos, spacing, 0.0), streak(e, 0.68, pos, spacing * 1.15, spacing * 0.43));
      float band = (1.0 - smoothstep(0.12, 0.30, abs(e - 0.52))) * (0.13 + 0.2 * vL) + (1.0 - smoothstep(0.84, 0.98, e)) * 0.0;
      vec3 base = ramp(vL);
      vec3 col = mix(base, vec3(1.0), s * 0.6);
      gl_FragColor = vec4(col, clamp(band + s * 0.95, 0.0, 1.0));
      #include <colorspace_fragment>
    }`;
  const GLOW_VERT = `attribute vec3 aC; attribute float aA; varying vec3 vC; varying float vA; void main(){ vC = aC; vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const GLOW_FRAG = `varying vec3 vC; varying float vA; void main(){ gl_FragColor = vec4(vC, vA);\n#include <colorspace_fragment>\n}`;
  const HOT_VERT = `attribute vec2 aUv; attribute float aL; varying vec2 vUv; varying float vL; void main(){ vUv = aUv; vL = aL; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const HOT_FRAG = `
    uniform float uTime; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; varying vec2 vUv; varying float vL;
    vec3 ramp(float l){ l = clamp(l, 0.0, 1.0) * 3.0; if (l < 1.0) return mix(uC0, uC1, l); if (l < 2.0) return mix(uC1, uC2, l - 1.0); return mix(uC2, uC3, l - 2.0); }
    void main(){
      float r = length(vUv);
      float glow = pow(1.0 - smoothstep(0.0, 1.0, r), 2.0) * (0.16 + 0.45 * vL);
      float ph = fract(uTime * (0.35 + 0.35 * vL) + vL * 3.7);
      float ring = exp(-pow((r - ph) * 9.0, 2.0)) * (1.0 - ph) * (0.35 + 0.65 * vL);
      gl_FragColor = vec4(ramp(vL), clamp(glow + ring, 0.0, 1.0) * step(r, 1.0));
      #include <colorspace_fragment>
    }`;
  const GRID_FRAG = `
    varying vec3 vW; uniform vec3 uColor; uniform float uAlpha;
    void main(){
      vec2 g = abs(fract(vW.xz / 8.0 - 0.5) - 0.5) / fwidth(vW.xz / 8.0);
      float line = 1.0 - min(min(g.x, g.y), 1.0);
      vec2 g2 = abs(fract(vW.xz / 40.0 - 0.5) - 0.5) / fwidth(vW.xz / 40.0);
      float major = 1.0 - min(min(g2.x, g2.y), 1.0);
      gl_FragColor = vec4(uColor, (line * 0.35 + major * 0.55) * uAlpha);
      #include <colorspace_fragment>
    }`;

  function ribbonMat(o) {
    return new T.ShaderMaterial({
      uniforms: { uColor: { value: new T.Color(o.color || '#ffffff') }, uAlpha: { value: o.alpha == null ? 1 : o.alpha }, uCore: { value: o.core == null ? 0.55 : o.core } },
      vertexShader: RIB_VERT, fragmentShader: RIB_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
      blending: o.additive ? T.AdditiveBlending : T.NormalBlending,
    });
  }
  const trafficStops = () => D.RAMPS.traffic.map((h) => ({ value: new T.Color(h) }));
  function trafficUniforms(time) { const s = trafficStops(); return { uTime: time, uC0: s[0], uC1: s[1], uC2: s[2], uC3: s[3] }; }
  const glowMat = (additive) => new T.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, blending: additive ? T.AdditiveBlending : T.NormalBlending });

  // ============================================================ geometry helpers ==
  /** Flat ribbons along polylines. item = { pts:[[x,z,(y)]], y, width, load[], l, dir, dash, color:Color, closed } */
  function ribbonGeo(items) {
    const pos = [], aS = [], aU = [], aL = [], aD = [], aDash = [], aC = [], idx = []; let base = 0;
    for (const it of items) {
      const p = it.pts, n = p.length; if (n < 2) continue;
      const hw = it.width / 2, col = it.color || new T.Color(1, 1, 1); let s = 0;
      const segN = (a, b) => { const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
      for (let i = 0; i < n; i++) {
        if (i > 0) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        const prev = i > 0 ? segN(i - 1, i) : it.closed ? segN(n - 2, n - 1) : null, next = i < n - 1 ? segN(i, i + 1) : it.closed ? segN(0, 1) : null;
        let nx, nz, m = 1;
        if (prev && next) { nx = prev[0] + next[0]; nz = prev[1] + next[1]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; m = 1 / Math.max(0.45, nx * prev[0] + nz * prev[1]); }
        else { [nx, nz] = prev || next; }
        const y = p[i][2] != null ? p[i][2] : it.y;
        for (const u of [1, -1]) {
          pos.push(p[i][0] + nx * hw * m * u, y, p[i][1] + nz * hw * m * u);
          aS.push(s); aU.push(u); aL.push(it.load ? it.load[i] : it.l || 0); aD.push(it.dir || 0); aDash.push(it.dash || 0); aC.push(col.r, col.g, col.b);
        }
      }
      for (let i = 0; i < n - 1; i++) { const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
      base += n * 2;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('aS', new T.Float32BufferAttribute(aS, 1)); g.setAttribute('aU', new T.Float32BufferAttribute(aU, 1));
    g.setAttribute('aL', new T.Float32BufferAttribute(aL, 1)); g.setAttribute('aD', new T.Float32BufferAttribute(aD, 1));
    g.setAttribute('aDash', new T.Float32BufferAttribute(aDash, 1)); g.setAttribute('aC', new T.Float32BufferAttribute(aC, 3));
    g.setIndex(idx); g.computeBoundingSphere(); return g;
  }

  /** Accumulates flat/solid shapes with per-vertex colour + alpha for the glow material. */
  class Glow {
    constructor() { this.p = []; this.c = []; this.a = []; }
    v(x, y, z, col, a) { this.p.push(x, y, z); this.c.push(col.r, col.g, col.b); this.a.push(a); }
    tri(A, B, C, col, a) { this.v(A[0], A[1], A[2], col, a); this.v(B[0], B[1], B[2], col, a); this.v(C[0], C[1], C[2], col, a); }
    quad(A, B, C, Dd, col, a) { this.tri(A, B, C, col, a); this.tri(A, C, Dd, col, a); }
    rect(cx, cz, w, d, y, col, a) { const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2; this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col, a); }
    outline(cx, cz, w, d, y, t, col, a) { this.rect(cx, cz - d / 2 + t / 2, w, t, y, col, a); this.rect(cx, cz + d / 2 - t / 2, w, t, y, col, a); this.rect(cx - w / 2 + t / 2, cz, t, d - 2 * t, y, col, a); this.rect(cx + w / 2 - t / 2, cz, t, d - 2 * t, y, col, a); }
    box(cx, y0, cz, w, h, d, col, a) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
      this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col, a);
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, a * 0.85); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, a * 0.85);
      this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, a * 0.7); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, a * 0.7);
    }
    /** vertical light beam: opaque at the base, fading to 0 at the top */
    beam(cx, cz, r, y0, h, col, a0) {
      const n = 10; for (let i = 0; i < n; i++) {
        const t0 = i / n * Math.PI * 2, t1 = (i + 1) / n * Math.PI * 2, A = [cx + Math.cos(t0) * r, y0, cz + Math.sin(t0) * r], B = [cx + Math.cos(t1) * r, y0, cz + Math.sin(t1) * r];
        this.v(...A, col, a0); this.v(...B, col, a0); this.v(B[0], y0 + h, B[2], col, 0);
        this.v(...A, col, a0); this.v(B[0], y0 + h, B[2], col, 0); this.v(A[0], y0 + h, A[2], col, 0);
      }
    }
    diamond(cx, cy, cz, r, col, a) {
      const top = [cx, cy + r * 1.5, cz], bot = [cx, cy - r * 1.5, cz], ring = [[cx + r, cy, cz], [cx, cy, cz + r], [cx - r, cy, cz], [cx, cy, cz - r]];
      for (let i = 0; i < 4; i++) { const A = ring[i], B = ring[(i + 1) % 4]; this.tri(top, A, B, col, a); this.tri(bot, B, A, col, a * 0.8); }
    }
    mesh(additive) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('aC', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('aA', new T.Float32BufferAttribute(this.a, 1));
      g.computeBoundingSphere(); return new T.Mesh(g, glowMat(additive));
    }
  }

  // ==================================================================== factory ==
  V.createOverlays = function (opts) {
    const { scene, rig, recs, wake, flyTo } = opts;
    const root = new T.Group(); root.name = 'overlays'; root.userData.noExport = true; scene.add(root);
    const layers = {}, labelEls = [], hotUniforms = trafficUniforms({ value: 0 }), timeU = hotUniforms.uTime;
    let data = null, panelOpen = false, dimNow = 0, dimTarget = 0, lastT = 0, animating = false;
    const dimU = { uDim: { value: 0 }, uTint: { value: new T.Vector3(0.66, 0.7, 0.82) } };
    const tintTarget = new T.Vector3(0.66, 0.7, 0.82);
    const cfgOf = (id) => D.LAYERS.find((l) => l.id === id);
    const getData = () => data || (data = D.simulate());
    const boundsPlane = () => { const B = L.BOUNDS, pad = 8; return { minX: B.minX - pad, maxX: B.maxX + pad, minZ: B.minZ - pad, maxZ: B.maxZ + pad }; };

    // ---- base-town dimming: patch every base material once (before first compile) ----------------------------
    function patch(obj) {
      obj.traverse((o) => {
        if (!o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.userData._dim || m.isShaderMaterial) continue; m.userData._dim = true;
          const prev = m.onBeforeCompile;
          m.onBeforeCompile = function (sh, r) {
            if (prev) prev.call(this, sh, r);
            if (opts.extraShader) opts.extraShader(sh);
            sh.uniforms.uDim = dimU.uDim; sh.uniforms.uTint = dimU.uTint;
            sh.fragmentShader = 'uniform float uDim; uniform vec3 uTint;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
              '#include <dithering_fragment>\n  { float g = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(g) * uTint, uDim); }');
          };
          m.customProgramCacheKey = () => 'villageDim+env';
        }
      });
    }

    // ---- label chips (facilities, hot spots) -------------------------------------------------------------------
    const labelHost = document.createElement('div'); labelHost.id = 'ovl-labels'; document.body.appendChild(labelHost);
    function addLabel(layer, text, x, y, z, color) {
      const el = document.createElement('div'); el.className = 'lbl ovl'; el.textContent = text; el.style.setProperty('--c', color); labelHost.appendChild(el);
      labelEls.push({ layer, el, x, y, z });
    }
    const _v = new T.Vector3();
    function updateLabels(camera, w, h) {
      for (const l of labelEls) {
        if (!layers[l.layer] || !layers[l.layer].on) { l.el.style.display = 'none'; continue; }
        _v.set(l.x, l.y, l.z).project(camera);
        const x = (_v.x * 0.5 + 0.5) * w, y = (-_v.y * 0.5 + 0.5) * h, vis = x > -40 && x < w + 40 && y > 60 && y < h + 20;
        l.el.style.display = vis ? 'block' : 'none'; if (vis) l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
      }
    }

    // ---- shared builders ---------------------------------------------------------------------------------------------
    function instanced(geo, color, n, name) { const m = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ color, toneMapped: false }), Math.max(1, n)); m.name = name; m.frustumCulled = false; m.count = n; return m; }
    function place(mesh, list, fn) { const d = new T.Object3D(); list.forEach((it, i) => { fn(d, it, i); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); }); mesh.instanceMatrix.needsUpdate = true; }
    function facilityMarkers(layer, list, color, hex) {
      const g = new Glow(), col = new T.Color(color);
      for (const f of list) {
        if (!f.tower) { g.rect(f.x, f.z, f.w, f.d, 0.62, col, 0.28); g.outline(f.x, f.z, f.w, f.d, 0.64, 0.7, col, 0.95); g.box(f.x - f.w * 0.22, 0.6, f.z, f.w * 0.25, 2.4, f.d * 0.5, col, 0.8); g.box(f.x + f.w * 0.2, 0.6, f.z - f.d * 0.1, f.w * 0.22, 1.6, f.d * 0.4, col, 0.7); }
        g.beam(f.x, f.z, f.tower ? 1.4 : 1.1, 0.7, 22, col, 0.5); g.diamond(f.x, f.tower ? 36 : 25.5, f.z, 1.1, col, 0.95);
        addLabel(layer, nameOf(f.id === 'sub' ? 'substation' : f.id, f.label), f.x, f.tower ? 39 : 29, f.z, hex);
      }
      const m = g.mesh(true); m.renderOrder = 24; return m;
    }

    // ================================================================= layer builders ==
    const builders = {};

    builders.power = (grp) => {
      const d = getData().power, col = new T.Color('#facc15'), pale = new T.Color('#fde68a');
      const core = [], halo = [];
      for (const ln of d.lines) {
        const trunk = ln.kind === 'trunk', drop = ln.kind === 'drop';
        core.push({ pts: ln.pts, y: 7, width: trunk ? 0.95 : drop ? 0.26 : 0.55, color: trunk ? col : pale, dash: drop ? 1.6 : 0 });
        if (!drop) halo.push({ pts: ln.pts, y: 7, width: trunk ? 3.4 : 2.0, color: col });
      }
      const hm = new T.Mesh(ribbonGeo(halo), ribbonMat({ color: '#facc15', alpha: 0.2, core: 0.0, additive: true })); hm.renderOrder = 21;
      const cm = new T.Mesh(ribbonGeo(core), ribbonMat({ color: '#ffffff', alpha: 0.95, core: 0.7 })); cm.renderOrder = 22;
      const pm = instanced(new T.BoxGeometry(0.34, 7.4, 0.34).translate(0, 3.7, 0), '#fde68a', d.poles.length, 'power-poles');
      place(pm, d.poles, (o, p) => { o.position.set(p.x, 0.1, p.z); o.rotation.set(0, 0, 0); o.scale.set(1, p.trunk ? 1.2 : 1, 1); });
      const am = instanced(new T.BoxGeometry(2.1, 0.2, 0.2), '#facc15', d.poles.length, 'power-arms');
      place(am, d.poles, (o, p) => { o.position.set(p.x, p.trunk ? 8.6 : 7.1, p.z); o.rotation.set(0, p.rot || 0, 0); o.scale.set(p.trunk ? 1.4 : 1, 1, 1); });
      const lc = cfgOf('power'), cov = lc && lc.legend && lc.legend.ramp;
      if (cov) { const S = stats(); grp.add(weightedAverageField((s) => s.signal, D.RAMPS.signal, 30, 100, 0.6, 0.5)); addLabel('power', 'Weakest signal: ' + S.reduce((a, b) => (b.signal < a.signal ? b : a)).rec.name, S.reduce((a, b) => (b.signal < a.signal ? b : a)).cx, 6, S.reduce((a, b) => (b.signal < a.signal ? b : a)).cz, '#a5f3fc'); }
      grp.add(hm, cm, pm, am, facilityMarkers('power', [{ id: 'sub', label: 'Substation', ...d.substation }], '#facc15', '#facc15'));
    };

    function pipeLayer(grp, id, net, hex, paleHex, dashMain) {
      const status = id === 'water' && !!(cfgOf('water') || {}).status;
      if (status) { hex = D.STATUS.ok; paleHex = D.STATUS.okPale; }
      const col = new T.Color(hex), pale = new T.Color(paleHex), core = [], halo = [];
      const yMain = id === 'water' ? 0.58 : 0.52;
      for (const m of net.mains) {
        const svc = m.kind === 'service', arter = m.cls === 'arterial';
        core.push({ pts: m.pts, y: yMain, width: svc ? 0.36 : arter ? 1.15 : 0.85, color: svc ? pale : col, dash: svc ? 2.4 : dashMain ? 3.2 : 0 });
        if (!svc) halo.push({ pts: m.pts, y: yMain - 0.02, width: arter ? 3.6 : 2.6, color: col });
      }
      const hm = new T.Mesh(ribbonGeo(halo), ribbonMat({ color: hex, alpha: 0.2, core: 0, additive: true })); hm.renderOrder = 21;
      const cm = new T.Mesh(ribbonGeo(core), ribbonMat({ color: '#ffffff', alpha: 0.95, core: 0.7 })); cm.renderOrder = 22;
      const nodes = instanced(new T.CylinderGeometry(0.95, 0.95, 0.5, 14), id === 'water' ? '#a5f3fc' : '#ddd6fe', net.nodes.length, id + '-nodes');
      place(nodes, net.nodes, (o, p) => { o.position.set(p[0], yMain + 0.1, p[1]); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); });
      grp.add(hm, cm, nodes);
      if (status) {   // outages: red ribbons and red nodes on top of the green backbone (status colours are the only green and red in the app)
        const net2 = getData().network, red = new T.Color(D.STATUS.down), redPale = new T.Color(D.STATUS.downPale);
        const oc = net2.outages.map((o) => ({ pts: o.pts, y: yMain + 0.08, width: 1.5, color: redPale })), oh = net2.outages.map((o) => ({ pts: o.pts, y: yMain + 0.06, width: 5.2, color: red }));
        const ohm = new T.Mesh(ribbonGeo(oh), ribbonMat({ color: D.STATUS.down, alpha: 0.32, core: 0, additive: true })); ohm.renderOrder = 23;
        const ocm = new T.Mesh(ribbonGeo(oc), ribbonMat({ color: '#ffffff', alpha: 0.98, core: 0.7 })); ocm.renderOrder = 24;
        grp.add(ohm, ocm);
        if (net2.downNodes.length) { const dn = instanced(new T.CylinderGeometry(1.25, 1.25, 0.6, 14), D.STATUS.down, net2.downNodes.length, 'network-down-nodes'); place(dn, net2.downNodes, (o, p) => { o.position.set(p[0], yMain + 0.25, p[1]); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); }); grp.add(dn); }
        net2.outages.forEach((o) => addLabel('water', nameOf('outage', 'Outage') + ' · ' + o.name, o.x, 5, o.z, D.STATUS.downPale));
        grp.add(facilityMarkers(id, net.facilities, hex, hex));
        return;
      }
      if (net.hydrants.length) { const h = instanced(new T.CylinderGeometry(0.42, 0.55, 1.5, 10).translate(0, 0.75, 0), '#ffffff', net.hydrants.length, 'hydrants'); place(h, net.hydrants, (o, p) => { o.position.set(p[0], 0.2, p[1]); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); }); grp.add(h); }
      grp.add(facilityMarkers(id, net.facilities, hex, hex));
    }
    builders.water = (grp) => pipeLayer(grp, 'water', getData().water, '#22d3ee', '#a5f3fc', false);
    builders.sewer = (grp) => pipeLayer(grp, 'sewer', getData().sewer, '#a78bfa', '#ddd6fe', true);

    // ---- raster fields (heat maps / zoning) as one canvas texture on a ground plane ------------------------------
    function fieldPlane(y, fill, filter) {
      const P = boundsPlane(), res = filter === 'nearest' ? 1 : 1.6, w = Math.ceil((P.maxX - P.minX) * res), h = Math.ceil((P.maxZ - P.minZ) * res);
      const cvs = document.createElement('canvas'); cvs.width = w; cvs.height = h; const ctx = cvs.getContext('2d'), img = ctx.createImageData(w, h);
      fill(img.data, w, h, (px) => P.minX + (px + 0.5) / res, (pz) => P.minZ + (pz + 0.5) / res, res);
      ctx.putImageData(img, 0, 0);
      const tex = new T.CanvasTexture(cvs); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
      tex.magFilter = filter === 'nearest' ? T.NearestFilter : T.LinearFilter; tex.minFilter = filter === 'nearest' ? T.LinearFilter : T.LinearMipmapLinearFilter; tex.generateMipmaps = filter !== 'nearest';
      const m = new T.Mesh(new T.PlaneGeometry(P.maxX - P.minX, P.maxZ - P.minZ), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2; m.position.set((P.minX + P.maxX) / 2, y, (P.minZ + P.maxZ) / 2); m.renderOrder = 18; return m;
    }
    const stats = () => Object.values(getData().buildings);
    const putPx = (px, i, c, a) => { px[i] = Math.round(c.r * 255); px[i + 1] = Math.round(c.g * 255); px[i + 2] = Math.round(c.b * 255); px[i + 3] = Math.round(clamp(a, 0, 1) * 255); };
    // sRGB-encode helper: ramp colours are linear inside THREE.Color, canvas pixels must be sRGB
    const srgb = (c) => { const o = c.clone(); o.convertLinearToSRGB(); return o; };

    function weightedAverageField(valueOf, ramp, lo, hi, alphaMax, y) {
      const S = stats();
      return fieldPlane(y, (px, w, h, X, Z) => {
        const sigma = 24, inv = 1 / (2 * sigma * sigma), c = new T.Color();
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const x = X(i), z = Z(j); let sw = 0, sv = 0;
          for (const s of S) { const d2 = (x - s.cx) ** 2 + (z - s.cz) ** 2; if (d2 > 9000) continue; const k = Math.exp(-d2 * inv); sw += k; sv += k * valueOf(s); }
          if (sw < 0.01) continue;
          const t = clamp((sv / sw - lo) / (hi - lo), 0, 1);
          putPx(px, (j * w + i) * 4, srgb(rampColor(ramp, t, c)), alphaMax * smooth(0.02, 0.35, sw));
        }
      });
    }

    function roofLayer(grp, id, colorOf, filter) {
      const g = new Glow(), c = new T.Color(); let n = 0;
      for (const s of stats()) {
        if (filter && !filter(s)) continue;
        const r = s.rec, rr = L.rectOf(r), top = r._bbox.max[1] + 0.35; colorOf(s, c);
        g.rect(s.cx, s.cz, rr.maxX - rr.minX - 0.8, rr.maxZ - rr.minZ - 0.8, top, c, 0.5); g.outline(s.cx, s.cz, rr.maxX - rr.minX - 0.4, rr.maxZ - rr.minZ - 0.4, top + 0.02, 0.45, c, 1); n++;
      }
      const m = g.mesh(false); m.renderOrder = 23; grp.add(m);
    }

    /** counts per building as a smooth heat map + roof tiles + bars (customer density, support tickets) */
    function heatBars(grp, id, key, ramp, noun, hex) {
      const S = stats(), vals = S.map((s) => s[key]).filter((v) => v > 0).sort((a, b) => a - b), max = vals[vals.length - 1] || 1;
      grp.add(weightedDensity(S, ramp, key));
      const res = S.filter((s) => s[key] > 0), c = new T.Color();
      roofLayer(grp, id, (s, col) => rampColor(ramp, Math.sqrt(s[key] / max), col), (s) => s[key] > 0);
      const bars = instanced(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), '#ffffff', res.length, id + '-bars');
      place(bars, res, (o, s, i) => { const hgt = 2.5 + 26 * Math.sqrt(s[key] / max); o.position.set(s.cx, s.rec._bbox.max[1] + 0.4, s.cz); o.rotation.set(0, 0, 0); o.scale.set(1.5, hgt, 1.5); bars.setColorAt(i, rampColor(ramp, Math.sqrt(s[key] / max), c)); });
      bars.instanceColor.needsUpdate = true; bars.renderOrder = 25; grp.add(bars);
      for (const s of res.slice().sort((a, b) => b[key] - a[key]).slice(0, 3)) addLabel(id, s[key] + ' ' + noun, s.cx, s.rec._bbox.max[1] + 30, s.cz, hex);
    }
    builders.population = (grp) => heatBars(grp, 'population', 'residents', D.RAMPS.density, unitOf('population') || 'residents', '#d946ef');
    builders.tickets = (grp) => heatBars(grp, 'tickets', 'tickets', D.RAMPS.tickets, 'open ' + (unitOf('tickets') || 'tickets'), '#fb923c');
    builders.leads = (grp) => {
      const S = stats().filter((s) => s.leads > 0), max = Math.max(1, ...S.map((s) => s.leads)), ramp = D.RAMPS.leads, g = new Glow(), c = new T.Color();
      for (const s of S) {
        const t = Math.sqrt(s.leads / max), h = 5 + 26 * t, rr = L.rectOf(s.rec), top = s.rec._bbox.max[1] + 0.4; rampColor(ramp, 0.25 + 0.75 * t, c);
        g.rect(s.cx, s.cz, rr.maxX - rr.minX - 0.8, rr.maxZ - rr.minZ - 0.8, top, c, 0.34); g.outline(s.cx, s.cz, rr.maxX - rr.minX - 0.4, rr.maxZ - rr.minZ - 0.4, top + 0.02, 0.4, c, 0.95);
        g.beam(s.cx, s.cz, 1.0 + 0.8 * t, top, h, c, 0.7); g.diamond(s.cx, top + h + 2.2, s.cz, 0.9 + 0.7 * t, c, 0.98);
      }
      const m = g.mesh(true); m.renderOrder = 24; grp.add(m);
      for (const s of S.slice().sort((a, b) => b.leads - a.leads).slice(0, 3)) addLabel('leads', s.leads + ' open ' + (unitOf('leads') || 'leads'), s.cx, s.rec._bbox.max[1] + 40, s.cz, '#22d3ee');
    };
    builders.churn = (grp) => {
      const S = stats(), vs = S.map((s) => s.churn), lo = Math.min(...vs), hi = Math.max(...vs, lo + 1), ramp = D.RAMPS.churn;
      grp.add(weightedAverageField((s) => s.churn, ramp, lo, hi, 0.7, 0.5));
      roofLayer(grp, 'churn', (s, col) => rampColor(ramp, (s.churn - lo) / (hi - lo), col));
      for (const s of S.slice().sort((a, b) => b.churn - a.churn).slice(0, 3)) addLabel('churn', s.churn + '% · ' + s.rec.name, s.cx, s.rec._bbox.max[1] + 12, s.cz, '#d946ef');
    };
    function weightedDensity(S, ramp, key) {
      key = key || 'residents';
      const src = S.filter((s) => s[key] > 0);
      return fieldPlane(0.46, (px, w, h, X, Z) => {
        const acc = new Float32Array(w * h), res = w / (boundsPlane().maxX - boundsPlane().minX), P = boundsPlane();
        for (const s of src) {
          const sig = 6 + Math.sqrt(s.rec.w * s.rec.d) * 0.55, rad = sig * 2.8, inv = 1 / (2 * sig * sig), amp = s[key] / (sig * sig);
          const i0 = Math.max(0, Math.floor((s.cx - rad - P.minX) * res)), i1 = Math.min(w - 1, Math.ceil((s.cx + rad - P.minX) * res));
          const j0 = Math.max(0, Math.floor((s.cz - rad - P.minZ) * res)), j1 = Math.min(h - 1, Math.ceil((s.cz + rad - P.minZ) * res));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) acc[j * w + i] += amp * Math.exp(-((X(i) - s.cx) ** 2 + (Z(j) - s.cz) ** 2) * inv);
        }
        const sorted = Float32Array.from(acc).sort(); const p98 = sorted[Math.floor(sorted.length * 0.985)] || 1, c = new T.Color();
        for (let k = 0; k < acc.length; k++) { const t = clamp(acc[k] / p98, 0, 1); if (t < 0.02) continue; putPx(px, k * 4, srgb(rampColor(ramp, Math.pow(t, 0.7), c)), 0.82 * smooth(0.02, 0.3, t)); }
      });
    }

    builders.value = (grp) => {
      const S = stats(), vs = S.map((s) => s.value), lo = Math.min(...vs), hi = Math.max(...vs), ramp = D.RAMPS.value;
      grp.add(weightedAverageField((s) => s.value, ramp, lo, hi, 0.72, 0.44));
      roofLayer(grp, 'value', (s, col) => rampColor(ramp, (s.value - lo) / (hi - lo), col));
    };
    builders.happiness = (grp) => {
      const S = stats(), vs = S.map((s) => s.happiness), lo = Math.min(...vs), hi = Math.max(...vs), ramp = D.RAMPS.happiness;
      grp.add(weightedAverageField((s) => s.happiness, ramp, lo, hi, 0.68, 0.48));
      roofLayer(grp, 'happiness', (s, col) => rampColor(ramp, (s.happiness - lo) / (hi - lo), col));
    };
    builders.zoning = (grp) => {
      const S = stats(), Z = D.ZONES;
      const plane = fieldPlane(0.4, (px, w, h, X, Zf) => {
        const rects = S.map((s) => ({ s, r: L.rectOf(s.rec) })), c = new T.Color();
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const x = X(i), z = Zf(j); let best = null, bd = 16;
          for (const q of rects) { const dx = Math.max(q.r.minX - x, 0, x - q.r.maxX), dz = Math.max(q.r.minZ - z, 0, z - q.r.maxZ), d = Math.hypot(dx, dz); if (d < bd) { bd = d; best = q; } }
          if (!best) continue;
          if (bd > 0 && L.roadClearance(x, z) < 0.6) continue;
          const edge = bd === 0 ? 1 : 0.55 * (1 - bd / 16) + 0.12; c.set(Z[best.s.zone].color);
          putPx(px, (j * w + i) * 4, srgb(c), 0.62 * edge);
        }
      }, 'nearest');
      grp.add(plane);
      roofLayer(grp, 'zoning', (s, col) => col.set(Z[s.zone].color));
    };

    builders.traffic = (grp) => {
      const d = getData(), items = d.roads.map((r) => ({ pts: r.pts, y: 0.72, width: r.width - 1.1, load: r.load, dir: r.ring ? -1 : 0, closed: r.closed }));
      const rm = new T.Mesh(ribbonGeo(items), new T.ShaderMaterial({ uniforms: { uTime: timeU, uC0: hotUniforms.uC0, uC1: hotUniforms.uC1, uC2: hotUniforms.uC2, uC3: hotUniforms.uC3 },
        vertexShader: RIB_VERT, fragmentShader: TRAF_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, blending: T.AdditiveBlending }));
      rm.renderOrder = 22; grp.add(rm);
      // pulsing hot-spot discs
      const pos = [], uv = [], ld = [];
      for (const h of d.hotspots) {
        const r = h.r * 1.9 + 6;
        [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => { pos.push(h.x + a * r, 0.9, h.z + b * r); uv.push(a, b); ld.push(h.load); });
      }
      const hg = new T.BufferGeometry(); hg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); hg.setAttribute('aUv', new T.Float32BufferAttribute(uv, 2)); hg.setAttribute('aL', new T.Float32BufferAttribute(ld, 1)); hg.computeBoundingSphere();
      const hm = new T.Mesh(hg, new T.ShaderMaterial({ uniforms: { uTime: timeU, uC0: hotUniforms.uC0, uC1: hotUniforms.uC1, uC2: hotUniforms.uC2, uC3: hotUniforms.uC3 }, vertexShader: HOT_VERT, fragmentShader: HOT_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, blending: T.AdditiveBlending }));
      hm.renderOrder = 21; grp.add(hm);
      d.hotspots.slice(0, 3).forEach((h, i) => addLabel('traffic', `#${i + 1} ${h.name} · ${Math.round(h.load * 100)}%${unitOf('traffic') ? ' ' + unitOf('traffic') : ''}`, h.x, 4, h.z, rampColor(D.RAMPS.traffic, h.load).getStyle()));
    };

    // ---- x-ray ground grid, shown while any underground layer is on ----------------------------------------------------
    let xray = null;
    function ensureXray() {
      if (xray) return xray; const P = boundsPlane();
      xray = new T.Mesh(new T.PlaneGeometry(P.maxX - P.minX, P.maxZ - P.minZ).rotateX(-Math.PI / 2),
        new T.ShaderMaterial({ uniforms: { uColor: { value: new T.Color('#67e8f9') }, uAlpha: { value: 0.35 } },
          vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: GRID_FRAG,
          transparent: true, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending }));
      xray.position.set((P.minX + P.maxX) / 2, 0.34, (P.minZ + P.maxZ) / 2); xray.renderOrder = 17; xray.visible = false; root.add(xray); return xray;
    }

    // ================================================================================ state ==
    function ensure(id) {
      if (layers[id]) return layers[id];
      const grp = new T.Group(); grp.name = 'layer-' + id; grp.visible = false; root.add(grp);
      layers[id] = { id, cfg: cfgOf(id), group: grp, on: false, built: false };
      return layers[id];
    }
    function updateDimTargets() {
      const act = D.LAYERS.filter((l) => layers[l.id] && layers[l.id].on), under = act.some((l) => l.underground);
      dimTarget = act.length ? (under ? 0.84 : 0.66) : 0;
      tintTarget.set(...(under ? [0.42, 0.62, 0.9] : [0.64, 0.68, 0.84]));
      if (xray || under) ensureXray().visible = under;
      wake(); renderLegend(); syncUI();
      if (opts.onChange) opts.onChange(act.map((l) => l.id));
    }
    function set(id, on) {
      const lay = ensure(id); on = !!on; if (lay.on === on) return;
      if (on && !lay.built) { builders[id](lay.group); lay.built = true; }
      lay.on = on; lay.group.visible = on; updateDimTargets();
    }
    const toggle = (id) => set(id, !(layers[id] && layers[id].on));
    const isOn = (id) => !!(layers[id] && layers[id].on);
    const active = () => D.LAYERS.filter((l) => isOn(l.id)).map((l) => l.id);
    function clear() { D.LAYERS.forEach((l) => { if (isOn(l.id)) { const lay = layers[l.id]; lay.on = false; lay.group.visible = false; } }); updateDimTargets(); }

    /** Returns true while frames must keep coming (traffic animation or dim easing). */
    function tick(tMs) {
      const dt = lastT ? Math.min(0.1, (tMs - lastT) / 1000) : 0.016; lastT = tMs;
      const diff = dimTarget - dimNow; let easing = false;
      if (Math.abs(diff) > 0.004) { dimNow += diff * (1 - Math.exp(-dt * 11)); easing = true; } else dimNow = dimTarget;
      dimU.uDim.value = dimNow; dimU.uTint.value.lerp(tintTarget, 1 - Math.exp(-dt * 9));
      const traffic = isOn('traffic'); if (traffic) timeU.value = tMs / 1000;
      animating = traffic || easing || dimU.uTint.value.distanceTo(tintTarget) > 0.004;
      if (!animating) lastT = 0;
      return animating;
    }

    // ================================================================================== UI ==
    const panel = $('layers'), legend = $('legend'), btn = $('btn-layers');
    const rows = {};
    function buildPanel() {
      panel.innerHTML = '';
      const handle = document.createElement('div'); handle.className = 'sheet-handle'; handle.setAttribute('aria-hidden', 'true'); panel.appendChild(handle);
      const head = document.createElement('div'); head.className = 'ph';
      head.innerHTML = '<h2>Data layers</h2><span>Simulated · stack as many as you like</span>';
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Close'); x.onclick = () => setPanel(false); head.appendChild(x); panel.appendChild(head);
      for (const g of D.GROUPS) {
        const items = D.LAYERS.filter((l) => l.group === g.id); if (!items.length) continue;
        const h = document.createElement('h3'); h.textContent = g.label; panel.appendChild(h);
        for (const l of items) {
          const b = document.createElement('button'); b.className = 'lrow'; b.style.setProperty('--c', l.color); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false'); b.dataset.layer = l.id;
          b.innerHTML = `<i></i><span><b>${l.label}</b><small>${l.desc}</small></span><kbd>${l.key}</kbd>`;
          b.onclick = () => toggle(l.id); panel.appendChild(b); rows[l.id] = b;
        }
      }
      const foot = document.createElement('div'); foot.className = 'pf';
      const clr = document.createElement('button'); clr.className = 'ghost'; clr.textContent = 'Clear all'; clr.onclick = () => clear();
      foot.append(clr); const hint = document.createElement('small'); hint.textContent = 'Press a row’s key to toggle · G opens this panel'; foot.append(hint); panel.appendChild(foot);
    }
    function syncUI() {
      D.LAYERS.forEach((l) => { const r = rows[l.id]; if (r) { r.classList.toggle('on', isOn(l.id)); r.setAttribute('aria-checked', String(isOn(l.id))); } });
      const n = active().length; btn.classList.toggle('on', n > 0 || panelOpen); btn.setAttribute('aria-pressed', String(n > 0));
      const badge = btn.querySelector('em'); if (badge) { badge.textContent = n ? n : ''; badge.hidden = !n; }
    }
    function setPanel(open) { panelOpen = !!open; panel.hidden = !panelOpen; if (panelOpen && $('help')) $('help').hidden = true; if (panelOpen) document.body.classList.remove('more-open'); syncUI(); if (window.Village && Village.syncScrim) Village.syncScrim(); }
    function renderLegend() {
      const act = D.LAYERS.filter((l) => isOn(l.id)); legend.hidden = !act.length; legend.innerHTML = ''; if (!act.length) return;
      for (const l of act) {
        const sec = document.createElement('section'); sec.style.setProperty('--c', l.color);
        const t = document.createElement('h4'); t.innerHTML = `<i></i>${l.label}`; sec.appendChild(t);
        const lg = l.legend;
        if (lg.type === 'ramp') {
          const bar = document.createElement('div'); bar.className = 'ramp'; bar.style.background = `linear-gradient(90deg, ${lg.stops.join(',')})`; sec.appendChild(bar);
          const lab = document.createElement('div'); lab.className = 'rl'; lab.innerHTML = `<span>${lg.low}</span><span>${lg.high}</span>`; sec.appendChild(lab);
          if (lg.note) { const n = document.createElement('small'); n.textContent = lg.note; sec.appendChild(n); }
        } else {
          const ul = document.createElement('ul');
          for (const it of lg.items) { const li = document.createElement('li'); const sw = document.createElement('i'); sw.className = it.dot ? 'dot' : 'ln'; sw.style.setProperty('--k', it.color); if (it.w) sw.style.setProperty('--w', it.w + 'px'); if (it.dash) sw.classList.add('dash'); li.appendChild(sw); li.appendChild(document.createTextNode(it.label)); ul.appendChild(li); }
          sec.appendChild(ul);
          if (lg.ramp) {
            const bar = document.createElement('div'); bar.className = 'ramp'; bar.style.background = `linear-gradient(90deg, ${lg.ramp.stops.join(',')})`; sec.appendChild(bar);
            const lab = document.createElement('div'); lab.className = 'rl'; lab.innerHTML = `<span>${lg.ramp.low}</span><span>${lg.ramp.high}</span>`; sec.appendChild(lab);
          }
          if (lg.note) { const n = document.createElement('small'); n.textContent = lg.note; sec.appendChild(n); }
        }
        if (l.id === 'water' && l.status) {
          const nw = getData().network, n = document.createElement('small'); n.className = 'netsum'; n.textContent = `${nw.healthy} of ${nw.links} backbone links healthy · ${nw.outages.length} outage${nw.outages.length === 1 ? '' : 's'}`; sec.appendChild(n);
          const ul = document.createElement('ul'); ul.className = 'hot out'; nw.outages.forEach((o, i) => { const li = document.createElement('li'); const b = document.createElement('button'); b.innerHTML = `<b>${i + 1}</b>${o.name}<em>down</em>`; b.onclick = () => flyTo(o.x, o.z); li.appendChild(b); ul.appendChild(li); }); sec.appendChild(ul);
        }
        if (l.id === 'traffic') {
          const ul = document.createElement('ul'); ul.className = 'hot'; getData().hotspots.slice(0, 3).forEach((h, i) => { const li = document.createElement('li'); const b = document.createElement('button'); b.innerHTML = `<b>${i + 1}</b>${h.name}<em>${Math.round(h.load * 100)}%</em>`; b.onclick = () => flyTo(h.x, h.z); li.appendChild(b); ul.appendChild(li); }); sec.appendChild(ul);
        }
        legend.appendChild(sec);
      }
    }
    buildPanel(); syncUI();
    btn.onclick = () => setPanel(!panelOpen);
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'g') { setPanel(!panelOpen); e.preventDefault(); return; }
      const l = D.LAYERS.find((x) => x.key === k); if (l) { toggle(l.id); e.preventDefault(); }
      else if (k === 'escape' && panelOpen) setPanel(false);
    });
    document.addEventListener('pointerdown', (e) => { if (panelOpen && !panel.contains(e.target) && !btn.contains(e.target) && e.target.id === 'view') setPanel(false); });

    // ------------------------------------------------------------- per-building stat sheet for the info panel
    function statRows(id) {
      const s = getData().buildings[id]; if (!s) return [];
      const S = stats(), tmax = Math.max(1, ...S.map((x) => x.tickets || 0));
      const rampOf = (name, t) => hexCss(rampColor(D.RAMPS[name], clamp(t, 0, 1)));
      const F = TH.fields, pct = (v) => Math.round(v) + '%';
      const bw = (m) => (m >= 1000 ? (m / 1000) + ' Gbps' : m + ' Mbps');
      const ROWS = {
        // sales & support card
        customers: () => ({ label: F.residents || 'Customers served', value: String(s.residents || s.daytime), t: Math.sqrt((s.residents || s.daytime) / 140), color: rampOf('density', Math.sqrt((s.residents || s.daytime) / 140)) }),
        account: () => ({ label: ((TH.layers.value || {}).label) || 'Account value', value: '$' + s.acct + 'k / mo', t: s.value / 100, color: rampOf('value', s.value / 100) }),
        csat: () => ({ label: 'CSAT', value: pct(s.happiness), t: s.happiness / 100, color: rampOf('happiness', s.happiness / 100) }),
        tickets: () => ({ label: F.tickets || 'Open tickets', value: String(s.tickets), t: s.tickets / tmax, color: rampOf('tickets', s.tickets / tmax) }),
        delivery: () => ({ label: 'Delivery status', value: s.delivery === 'late' ? 'Running late · ' + pct(s.late) : s.delivery === 'watch' ? 'Watch · ' + pct(s.late) + ' late' : 'On time', t: s.late / 100, color: s.delivery === 'late' ? D.STATUS.down : s.delivery === 'watch' ? '#facc15' : D.STATUS.ok }),
        plan: () => ({ label: 'Service plan', value: s.plan + ' · ' + bw(s.bandwidth), t: Math.min(1, s.bandwidth / 2000), color: rampOf('signal', Math.min(1, s.bandwidth / 2000)) }),
        signal: () => ({ label: F.signal ? F.signal.replace(/ \(.*\)/, '') : 'Signal strength', value: pct(s.signal), t: s.signal / 100, color: rampOf('signal', s.signal / 100) }),
        churn: () => ({ label: 'Churn risk', value: pct(s.churn), t: s.churn / 100, color: rampOf('churn', s.churn / 100) }),
        leads: () => ({ label: F.leads || 'Open leads', value: String(s.leads), t: Math.min(1, s.leads / 8), color: rampOf('leads', Math.min(1, s.leads / 8)) }),
        // classic town card
        residents: () => ({ label: s.rec.type === 'residential' || s.residents ? (F.residents || 'Residents') : 'Daytime visitors', value: String(s.residents || s.daytime), t: Math.sqrt((s.residents || s.daytime) / 140), color: rampOf('density', Math.sqrt((s.residents || s.daytime) / 140)) }),
        value: () => ({ label: F.value || 'Property value', value: s.value + ' / 100', t: s.value / 100, color: rampOf('value', s.value / 100) }),
        happiness: () => ({ label: F.happiness || 'Happiness', value: s.happiness + ' / 100', t: s.happiness / 100, color: rampOf('happiness', s.happiness / 100) }),
        utilities: () => ({ label: 'Power · water', value: s.powerKw + ' kW · ' + s.waterM3 + ' m³/d', t: Math.min(1, s.powerKw / 300), color: '#facc15' }),
        traffic: () => ({ label: 'Street traffic', value: Math.round(s.traffic * 100) + '%', t: s.traffic, color: hexCss(rampColor(D.RAMPS.traffic, s.traffic)) }),
      };
      return (TH.card && TH.card.length ? TH.card : ['residents', 'value', 'happiness', 'utilities', 'traffic']).filter((k) => ROWS[k]).map((k) => ROWS[k]());
    }

    function refresh() { D.reset(); data = null; for (const id in layers) { const l = layers[id]; root.remove(l.group); l.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); delete layers[id]; } labelEls.splice(0).forEach((l) => l.el.remove()); D.LAYERS.forEach((l) => ensure(l.id)); updateDimTargets(); }
    D.LAYERS.forEach((l) => ensure(l.id));
    return { toggle, set, isOn, active, clear, tick, patch, updateLabels, statRows, setPanel, panelOpen: () => panelOpen, refresh, getData, dim: () => dimNow, root, layers };
  };
})();
