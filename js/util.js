/* util.js — seeded RNG, flat-geometry mesher, small geometry helpers. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;

  V.rng = function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /** Accumulates flat (+Y facing) triangles at a fixed height into one BufferGeometry. */
  V.Mesher = class {
    constructor() { this.p = []; }
    tri(x0, z0, x1, z1, x2, z2, y) {
      const cross = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      if (cross < 0) this.p.push(x0, y, z0, x2, y, z2, x1, y, z1);
      else this.p.push(x0, y, z0, x1, y, z1, x2, y, z2);
    }
    quad(ax, az, bx, bz, cx, cz, dx, dz, y) { this.tri(ax, az, bx, bz, cx, cz, y); this.tri(ax, az, cx, cz, dx, dz, y); }
    /** rectangle of length len (along dir) and width wid, centred on (x,z) */
    rect(x, z, dirx, dirz, len, wid, y) {
      const nx = -dirz, nz = dirx, hl = len / 2, hw = wid / 2;
      this.quad(x - dirx * hl + nx * hw, z - dirz * hl + nz * hw, x + dirx * hl + nx * hw, z + dirz * hl + nz * hw,
        x + dirx * hl - nx * hw, z + dirz * hl - nz * hw, x - dirx * hl - nx * hw, z - dirz * hl - nz * hw, y);
    }
    segment(ax, az, bx, bz, width, y) {
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
      this.rect((ax + bx) / 2, (az + bz) / 2, dx / l, dz / l, l, width, y);
    }
    disc(x, z, r, y, seg) {
      seg = seg || 28;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        this.tri(x, z, x + Math.cos(a0) * r, z + Math.sin(a0) * r, x + Math.cos(a1) * r, z + Math.sin(a1) * r, y);
      }
    }
    ring(x, z, r0, r1, y, seg) {
      seg = seg || 96;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        this.quad(x + c0 * r0, z + s0 * r0, x + c0 * r1, z + s0 * r1, x + c1 * r1, z + s1 * r1, x + c1 * r0, z + s1 * r0, y);
      }
    }
    build() {
      const g = new T.BufferGeometry();
      const n = this.p.length / 3, normals = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) normals[i * 3 + 1] = 1;
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new T.BufferAttribute(normals, 3));
      return g;
    }
  };

  /** Convex-ish solid built from triangles, normals flipped outward from `centre`. Non-indexed => flat shading. */
  V.solidFromTris = function (tris, centre) {
    const pos = [];
    const c = centre;
    for (const t of tris) {
      const [a, b, d] = t;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const mx = (a[0] + b[0] + d[0]) / 3 - c[0], my = (a[1] + b[1] + d[1]) / 3 - c[1], mz = (a[2] + b[2] + d[2]) / 3 - c[2];
      if (nx * mx + ny * my + nz * mz < 0) pos.push(...a, ...d, ...b); else pos.push(...a, ...b, ...d);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };

  /** Gable prism: ridge runs along local Z; gable ends face +Z / -Z. Base at y=0. */
  V.gableGeo = function (w, d, rise, over) {
    over = over || 0;
    const a = w / 2 + over, b = d / 2 + over;
    const L0 = [-a, 0, -b], L1 = [-a, 0, b], R0 = [a, 0, -b], R1 = [a, 0, b], T0 = [0, rise, -b], T1 = [0, rise, b];
    const tris = [[L0, L1, T1], [L0, T1, T0], [R0, R1, T1], [R0, T1, T0], [L1, R1, T1], [L0, R0, T0], [L0, L1, R1], [L0, R1, R0]];
    return V.solidFromTris(tris, [0, rise / 3, 0]);
  };

  V.hexToRgb = function (hex) { const c = new T.Color(hex); return c; };
  V.luma = function (hex) { const c = new T.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
  V.shade = function (hex, f) { const c = new T.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); };
  V.mix = function (a, b, t) { const c = new T.Color(a).lerp(new T.Color(b), t); return '#' + c.getHexString(); };

  V.pick = function (rand, arr) { return arr[Math.floor(rand() * arr.length)]; };

  /** Narrow phones (portrait ≤600px) and short landscape phones. Desktop layout is unchanged outside this query. */
  V.PHONE_MQ = '(max-width: 600px), (max-height: 500px) and (orientation: landscape)';
  V.phone = function () { return window.matchMedia(V.PHONE_MQ).matches; };
  V.touchy = function () { return (navigator.maxTouchPoints || 0) > 0 || window.matchMedia('(pointer: coarse)').matches || V.phone(); };
  V.watchPhone = function (fn) {
    const mq = window.matchMedia(V.PHONE_MQ);
    const go = () => { document.body.classList.toggle('phone', mq.matches); document.body.classList.toggle('landscape-phone', mq.matches && window.matchMedia('(orientation: landscape)').matches); document.body.classList.toggle('touch', V.touchy()); fn && fn(mq.matches); };
    mq.addEventListener('change', go); window.addEventListener('resize', go); window.addEventListener('orientationchange', go); go();
    return mq;
  };

  V.syncScrim = function () {
    const s = document.getElementById('scrim'); if (!s) return;
    if (!V.phone()) { s.hidden = true; return; }
    const vis = (id) => { const e = document.getElementById(id); return e && !e.hidden; };
    const side = document.getElementById('sidebar');
    s.hidden = !(vis('layers') || vis('sky') || vis('quests') || vis('help') || vis('info') || vis('scenario') || document.body.classList.contains('more-open') || (side && side.classList.contains('open')));
    const app = window.VillageApp; if (app && app.hud && app.hud.placeLane) app.hud.placeLane();
  };
})();
