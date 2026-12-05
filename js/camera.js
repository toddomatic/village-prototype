/* camera.js — orthographic rig: isometric / top-down, drag-pan, wheel+pinch zoom, 90° rotation, smooth fly-to. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;

  const BASE_H = 190;                         // world units visible vertically at zoom 1
  const ISO_EL = Math.atan(1 / Math.SQRT2);   // classic isometric elevation, 35.264°
  const TOP_EL = (89.9 * Math.PI) / 180;
  const DIST = 700;
  const ISO_AZ = -Math.PI / 4;                 // default isometric azimuth (camera looks from the south-west)
  const ORBIT_SPEED = 0.0055;                 // radians of azimuth per pixel of orbit drag
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  V.CameraRig = class {
    constructor(el, opts) {
      this.el = el; this.opts = opts; this.mode = 'iso';
      this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
      this.s = { x: 0, z: 0, zoom: 1, az: ISO_AZ, el: ISO_EL };
      this.isoAz = ISO_AZ;                      // last isometric azimuth, restored when leaving top-down
      this.t = Object.assign({}, this.s);
      this.bounds = opts.bounds;
      this.pointers = new Map(); this.dragged = false; this.down = null; this.orbiting = false;
      this.aspect = 1; this.height = 1;
      this.resize();
      this.home(true);
      this.bind();
    }
    get quarter() { return ((Math.round((this.t.az + Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4; }
    resize() {
      const r = this.el.getBoundingClientRect(); this.width = r.width || 1; this.height = r.height || 1; this.aspect = this.width / this.height;
      this.minZoom = this.fitZoom('iso') * 0.75; this.maxZoom = this.fitZoom('iso') * 14;
      this.apply();
    }
    insets() { const i = this.opts.insets ? this.opts.insets() : {}; return { left: i.left || 0, top: i.top || 0, right: i.right || 0, bottom: i.bottom || 0 }; }
    fitZoom(mode, az) {
      const b = this.bounds, i = this.insets();
      let W = b.maxX - b.minX + 20, D = b.maxZ - b.minZ + 20;
      const fw = Math.max(0.3, (this.width - i.left - i.right) / this.width), fh = Math.max(0.3, (this.height - i.top - i.bottom) / this.height);
      let needW, needH;
      if (mode === 'top') {
        const k = Math.round((az ?? this.t.az) / (Math.PI / 2)); if (Math.abs(k) % 2 === 1) { const tmp = W; W = D; D = tmp; }
        needW = W; needH = D;
      } else { needW = (W + D) / Math.SQRT2 * 0.94; needH = (W + D) / Math.SQRT2 * Math.sin(ISO_EL) * 0.94 + 56 * Math.cos(ISO_EL); }
      return Math.min((BASE_H * this.aspect * fw) / needW, (BASE_H * fh) / needH);
    }
    /** screen-space offset (px) of the centre of the free area (not under the sidebar / top bar) */
    freeCenter() { const i = this.insets(); return [(i.left - i.right) / 2, (i.top - i.bottom) / 2]; }
    home(instant) {
      this.t.az = this.mode === 'top' ? this.nearestTurn(this.s.az, 0) : this.nearestTurn(this.s.az, ISO_AZ);
      this.t.zoom = this.fitZoom(this.mode);
      this.flyTo(0, 0, this.t.zoom, this.freeCenter());
      if (instant) Object.assign(this.s, this.t);
      this.opts.wake();
    }
    /** `az` expressed as the equivalent angle (± whole turns) closest to the current azimuth, so easing never spins the long way round. */
    nearestTurn(from, az) { return az + Math.round((from - az) / TAU) * TAU; }
    setMode(mode) {
      if (mode === this.mode) return;
      const prevFit = this.fitZoom(this.mode), keep = this.freePoint();
      // top-down is always north-up (pan + zoom only); the free isometric azimuth is remembered and restored on the way back
      if (mode === 'top') { this.isoAz = this.t.az; this.t.az = this.nearestTurn(this.s.az, 0); }
      else this.t.az = this.nearestTurn(this.s.az, this.isoAz);
      this.mode = mode; this.t.el = mode === 'iso' ? ISO_EL : TOP_EL;
      this.t.zoom = clamp(this.t.zoom / prevFit * this.fitZoom(mode, this.t.az), this.minZoom, this.maxZoom);
      this.flyTo(keep[0], keep[1], this.t.zoom, this.freeCenter());
      this.opts.wake(); this.opts.onMode && this.opts.onMode(mode);
    }
    toggleMode() { this.setMode(this.mode === 'iso' ? 'top' : 'iso'); }
    /** Snap-rotate preset: ease to the next 45°-diagonal isometric view in `dir` (±1). Isometric only. */
    rotate(dir) {
      if (this.mode !== 'iso') return;
      const keep = this.freePoint(), q = Math.PI / 2, u = (this.t.az - ISO_AZ) / q, k = dir > 0 ? Math.floor(u + 1e-3) + 1 : Math.ceil(u - 1e-3) - 1;
      this.t.az = ISO_AZ + k * q; this.isoAz = this.t.az;
      this.flyTo(keep[0], keep[1], this.t.zoom, this.freeCenter());
      this.opts.wake();
    }
    /** Continuous orbit around the vertical axis (isometric only): the elevation stays at the isometric angle. */
    orbit(dAz) {
      if (this.mode !== 'iso' || !dAz) return;
      const s = this.s, c = this.freeCenter(), nx = c[0] / (this.width / 2), ny = -c[1] / (this.height / 2);
      const o0 = this.offsetAt(s, nx, ny), px = s.x + o0[0], pz = s.z + o0[1];     // ground point under the free-area centre
      s.az += dAz; this.t.az = s.az; this.isoAz = s.az; this.t.zoom = s.zoom;      // cancels any snap/fly in progress
      const o1 = this.offsetAt(s, nx, ny); s.x = px - o1[0]; s.z = pz - o1[1];
      this.clampTarget(s); this.t.x = s.x; this.t.z = s.z; this.apply(); this.opts.wake();
    }
    /** Reset only the azimuth to the default isometric view (compass click). */
    resetAzimuth() {
      if (this.mode !== 'iso') return;
      const keep = this.freePoint(); this.t.az = this.nearestTurn(this.s.az, ISO_AZ); this.isoAz = this.t.az;
      this.flyTo(keep[0], keep[1], this.t.zoom, this.freeCenter()); this.opts.wake();
    }
    /** ground point currently at the centre of the free (un-covered) screen area, from the target state */
    freePoint() {
      const c = this.freeCenter(), o = this.offsetAt(this.t, c[0] / (this.width / 2), -c[1] / (this.height / 2));
      return [this.t.x + o[0], this.t.z + o[1]];
    }
    vecs(st) { return { right: [Math.cos(st.az), -Math.sin(st.az)], fwd: [-Math.sin(st.az), -Math.cos(st.az)] }; }
    clampTarget(st) { st.x = clamp(st.x, this.bounds.minX, this.bounds.maxX); st.z = clamp(st.z, this.bounds.minZ, this.bounds.maxZ); }
    unitsPerPx(st) { return BASE_H / st.zoom / this.height; }
    panPx(dx, dy) {
      const { right, fwd } = this.vecs(this.t); const upp = this.unitsPerPx(this.t); const se = Math.sin(this.t.el);
      const ax = (-right[0] * dx + (fwd[0] * dy) / se) * upp, az = (-right[1] * dx + (fwd[1] * dy) / se) * upp;
      this.t.x += ax; this.t.z += az; this.s.x += ax; this.s.z += az;
      this.clampTarget(this.t); this.clampTarget(this.s); this.opts.wake();
    }
    offsetAt(st, nx, ny) {
      const { right, fwd } = this.vecs(st); const hh = BASE_H / st.zoom / 2, hw = hh * this.aspect, se = Math.sin(st.el);
      return [right[0] * nx * hw + (fwd[0] * ny * hh) / se, right[1] * nx * hw + (fwd[1] * ny * hh) / se];
    }
    zoomAt(factor, cx, cy) {
      const r = this.el.getBoundingClientRect();
      const nx = ((cx - r.left) / r.width) * 2 - 1, ny = -(((cy - r.top) / r.height) * 2 - 1);
      const nz = clamp(this.t.zoom * factor, this.minZoom, this.maxZoom);
      const o0 = this.offsetAt(this.t, nx, ny); this.t.zoom = nz; const o1 = this.offsetAt(this.t, nx, ny);
      this.t.x += o0[0] - o1[0]; this.t.z += o0[1] - o1[1]; this.clampTarget(this.t); this.opts.wake();
    }
    /** Move the target so ground point (x,z) appears at screen offset [ox,oy] px from canvas centre; `lift` raises the
     *  aim point for tall buildings (iso only). */
    flyTo(x, z, zoom, off, lift) {
      this.t.zoom = clamp(zoom, this.minZoom, this.maxZoom);
      const { right, fwd } = this.vecs(this.t); const upp = this.unitsPerPx(this.t); const se = Math.sin(this.t.el);
      const ox = off ? off[0] : 0, oy = off ? off[1] : 0, lf = lift || 0;
      this.t.x = x - right[0] * ox * upp + fwd[0] * (oy * upp / se + lf);
      this.t.z = z - right[1] * ox * upp + fwd[1] * (oy * upp / se + lf);
      this.clampTarget(this.t); this.opts.wake();
    }
    /** zoom level that frames a bounding box (min/max arrays [x,y,z]) in the current mode */
    zoomForBox(bb) {
      const w = bb.max[0] - bb.min[0], d = bb.max[2] - bb.min[2], h = bb.max[1];
      const i = this.insets(), fw = (this.width - i.left - i.right) / this.width, fh = (this.height - i.top - i.bottom) / this.height;
      const ea = this.aspect * fw / fh;
      const viewH = (this.mode === 'top' ? Math.max(w / ea, d) * 1.6 + 22 : Math.max(((w + d) * 0.72 * Math.sin(ISO_EL) + h * Math.cos(ISO_EL)) * 1.2 + 22, (w + d) * 0.72 * 1.35 / ea)) / fh;
      return BASE_H / viewH;
    }
    update(dt) {
      // reduceMotion (Calm / prefers-reduced-motion): no easing, every move lands at once
      const k = this.reduceMotion ? 1 : 1 - Math.exp(-dt * 8.5); let moving = false;
      for (const key of ['x', 'z', 'zoom', 'az', 'el']) {
        const diff = this.t[key] - this.s[key]; const eps = key === 'zoom' ? 0.0005 : key === 'az' || key === 'el' ? 0.0004 : 0.01;
        if (Math.abs(diff) > eps) { this.s[key] += diff * k; moving = true; } else this.s[key] = this.t[key];
      }
      this.apply(); return moving;
    }
    apply() {
      const s = this.s, c = this.camera;
      const hh = BASE_H / s.zoom / 2, hw = hh * this.aspect;
      c.left = -hw; c.right = hw; c.top = hh; c.bottom = -hh; c.updateProjectionMatrix();
      const ce = Math.cos(s.el);
      c.position.set(s.x + Math.sin(s.az) * ce * DIST, Math.sin(s.el) * DIST, s.z + Math.cos(s.az) * ce * DIST);
      c.lookAt(s.x, 0, s.z); c.updateMatrixWorld(true);
    }
    /** Optional lock: two-finger twist never orbits (pinch still zooms). Remembered in localStorage. */
    setOrbitLock(on) {
      this.orbitLocked = !!on;
      try { localStorage.setItem('village.orbitLock', this.orbitLocked ? '1' : '0'); } catch (e) { /* ignore */ }
      if (this.opts.onOrbitLock) this.opts.onOrbitLock(this.orbitLocked);
    }
    bind() {
      const el = this.el;
      el.style.touchAction = 'none';
      try { this.orbitLocked = localStorage.getItem('village.orbitLock') === '1'; } catch (e) { this.orbitLocked = false; }
      this.lastTap = { t: 0, x: 0, y: 0 };
      const TWIST_LOCK = 15 * Math.PI / 180; // ~15° of rotation before a twist can win
      const PINCH_PX = 18, PINCH_RATIO = 0.08; // distance change that locks the gesture as a pinch-zoom
      const wrap = (da) => { if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU; return da; };
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size === 1) {
          this.dragged = false; this.down = { x: e.clientX, y: e.clientY, button: e.button };
          // right / middle drag, or Shift + left drag, orbits (isometric only); plain left / one-finger drag pans
          this.orbiting = this.mode === 'iso' && (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey));
        } else {
          this.dragged = true; this.orbiting = false;
          const ps = this.pinchState(); this.pinch0 = ps; this.pinch = Object.assign({}, ps, { gesture: null }); this.pinchGesture = null;
        }
        this.t.x = this.s.x; this.t.z = this.s.z;
      });
      el.addEventListener('pointermove', (e) => {
        const p = this.pointers.get(e.pointerId);
        if (!p) { this.opts.onHover && this.opts.onHover(e.clientX, e.clientY); return; }
        if (this.pointers.size === 1) {
          const dx = e.clientX - p.x, dy = e.clientY - p.y;
          if (!this.dragged && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) { this.dragged = true; el.classList.add(this.orbiting ? 'orbiting' : 'grabbing'); this.opts.onHover && this.opts.onHover(-1, -1); }
          if (this.dragged) {
            if (this.orbiting) this.orbit(-dx * ORBIT_SPEED);
            else { this.t.zoom = this.s.zoom; this.panPx(dx, dy); }
          }
          p.x = e.clientX; p.y = e.clientY;
        } else if (this.pointers.size === 2) {
          p.x = e.clientX; p.y = e.clientY;
          const ps = this.pinchState(), start = this.pinch0 || this.pinch;
          if (this.pinch && this.pinch.d > 0 && start) {
            let g = this.pinch.gesture;
            if (!g) {
              const da = Math.abs(wrap(ps.a - start.a)), dDist = Math.abs(ps.d - start.d), dRatio = start.d ? Math.abs(ps.d / start.d - 1) : 0;
              // Dominant gesture, then lock it for the rest of this two-finger stroke.
              // Pinch is the default (zoom at the midpoint). Orbit only wins in isometric when the twist
              // clears ~15° *and* the pinch distance has barely changed — and never when orbit-lock is on.
              if (this.mode === 'iso' && !this.orbitLocked && da > TWIST_LOCK && dRatio < 0.12 && dDist < Math.max(PINCH_PX * 2, start.d * 0.12)) g = 'orbit';
              else if (dDist > PINCH_PX || dRatio > PINCH_RATIO) g = 'pinch';
              this.pinch.gesture = g; this.pinchGesture = g;
            }
            if (g === 'orbit') { this.orbit(wrap(ps.a - this.pinch.a)); }
            else {
              // pinch, or not yet locked: zoom about the midpoint and pan with it. Never orbit here.
              this.panPx(ps.cx - this.pinch.cx, ps.cy - this.pinch.cy);
              this.zoomAt(ps.d / this.pinch.d, ps.cx, ps.cy);
            }
          }
          this.pinch = Object.assign({}, ps, { gesture: this.pinch && this.pinch.gesture });
        }
      });
      const up = (e) => {
        const had = this.pointers.has(e.pointerId); this.pointers.delete(e.pointerId);
        if (!had) return;
        if (this.pointers.size === 0) {
          el.classList.remove('grabbing', 'orbiting'); this.orbiting = false; this.pinch = this.pinch0 = null; this.pinchGesture = null;
          if (!this.dragged && e.type === 'pointerup' && this.down && this.down.button === 0) {
            const now = performance.now(), x = e.clientX, y = e.clientY;
            if (now - this.lastTap.t < 500 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 36) {
              this.zoomAt(1.7, x, y); this.lastTap.t = 0; // double-tap zooms in; skip a second click
            } else {
              this.lastTap = { t: now, x, y };
              this.opts.onClick && this.opts.onClick(x, y);
            }
          }
          this.down = null;
        } else if (this.pointers.size === 1) { this.pinch = this.pinch0 = null; this.pinchGesture = null; const rest = [...this.pointers.values()][0]; this.down = { x: rest.x, y: rest.y, button: 0 }; this.dragged = true; }
      };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
        const dy = e.deltaY * unit;
        this.zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0016)), e.clientX, e.clientY);
      }, { passive: false });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    pinchState() {
      const [a, b] = [...this.pointers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, a: Math.atan2(b.y - a.y, b.x - a.x) };
    }
  };
  V.ISO_EL = ISO_EL; V.ISO_AZ = ISO_AZ; V.BASE_H = BASE_H;
})();
