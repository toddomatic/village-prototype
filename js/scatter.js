/* scatter.js — seeded, instanced trees / cars / streetlights, kept off roads and buildings. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const L = V.layout;

  const SEED = 20260;
  V.SCATTER = { seed: SEED, trees: 0, cars: 0, lights: 0 };

  function blockers() {
    const rects = [];
    for (const b of L.BUILDINGS) { const r = L.rectOf(b); const m = b.style === 'house' ? 5 : 2.2; rects.push({ minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m }); }
    for (const l of L.LOTS) { const r = L.lotRect(l); rects.push({ minX: r.minX - 1.2, maxX: r.maxX + 1.2, minZ: r.minZ - 1.2, maxZ: r.maxZ + 1.2 }); }
    for (const b of L.EMPTY_LOTS || []) { const r = L.rectOf(b); const m = b.style === 'house' ? 5 : 2.2; rects.push({ minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m }); } // keep empty lots tidy
    return rects;
  }
  function blocked(rects, x, z, extra) { for (const r of rects) if (x > r.minX - extra && x < r.maxX + extra && z > r.minZ - extra && z < r.maxZ + extra) return true; return false; }

  function instanced(geo, mat, n, name) {
    const m = new T.InstancedMesh(geo, mat, n); m.name = name; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; return m;
  }

  V.buildScatter = function () {
    const rand = V.rng(SEED);
    const rects = blockers();
    const g = new T.Group(); g.name = 'scatter';
    const B = L.BOUNDS;

    // ---------------- trees ----------------
    const trees = []; // {x,y,z,s,kind,c}
    const tryTree = (x, z, minRoad, y) => {
      if (x < B.minX + 2 || x > B.maxX - 2 || z < B.minZ + 2 || z > B.maxZ - 2) return false;
      if (L.roadClearance(x, z) < minRoad) return false;
      if (blocked(rects, x, z, 0)) return false;
      for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < 4.2 * Math.min(t.s, 1) + 0.8) return false;
      return true;
    };
    // street trees along sidewalks
    for (const r of L.ROADS) {
      if (r.kind !== 'line' || r.id === 'orchard') continue;
      const pts = r._pts, len = V.polylineLength(pts);
      for (let s = 6; s < len - 4; s += 13 + rand() * 6) {
        const p = V.pointAt(pts, s); if (!p) continue;
        for (const side of [-1, 1]) {
          if (rand() < 0.45) continue;
          const off = r.width / 2 + 3.4;
          const x = p.x + -p.dz * off * side, z = p.z + p.dx * off * side;
          if (tryTree(x, z, 2.6, 0)) trees.push({ x, y: 0, z, s: 0.75 + rand() * 0.35, kind: rand() < 0.75 ? 0 : 1, c: rand() });
        }
      }
    }
    // random trees on open ground
    let guard = 0;
    while (trees.length < 215 && guard++ < 9000) {
      const x = B.minX + rand() * (B.maxX - B.minX), z = B.minZ + rand() * (B.maxZ - B.minZ);
      if (tryTree(x, z, 5.5, 0)) trees.push({ x, y: 0, z, s: 0.8 + rand() * 0.8, kind: rand() < 0.6 ? 0 : 1, c: rand() });
    }
    // trees on the hills
    for (const h of V.HILLS) {
      const n = 4 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const a = rand() * 6.283, rr = Math.sqrt(rand()) * h.r * 0.78;
        const x = h.x + Math.cos(a) * rr, z = h.z + Math.sin(a) * rr, y = V.hillHeight(x, z) - 0.2;
        trees.push({ x, y, z, s: 1.0 + rand() * 0.9, kind: rand() < 0.45 ? 0 : 1, c: rand() });
      }
    }
    const round = trees.filter((t) => t.kind === 0), cone = trees.filter((t) => t.kind === 1);
    const trunkMat = new T.MeshStandardMaterial({ color: '#7b5a3e', roughness: 0.95 });
    const leafMat = new T.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    // trunks are open-ended: the caps are hidden by the canopy / ground (saves ~8k triangles)
    const trunks = instanced(new T.CylinderGeometry(0.28, 0.4, 2.2, 7, 1, true), trunkMat, trees.length, 'tree-trunks');
    const blobs = instanced(new T.IcosahedronGeometry(2.2, 1), leafMat, Math.max(1, round.length), 'tree-round');
    const cones1 = instanced(new T.ConeGeometry(2.0, 3.6, 8), leafMat, Math.max(1, cone.length), 'tree-cone-low');
    const cones2 = instanced(new T.ConeGeometry(1.45, 3.2, 8), leafMat, Math.max(1, cone.length), 'tree-cone-high');
    const d = new T.Object3D(), col = new T.Color();
    const greens = ['#6fae52', '#7bb85a', '#5f9e48', '#86c062', '#70b058'], pines = ['#3f8a55', '#4a9660', '#357a4b'];
    let ti = 0;
    trees.forEach((t) => {
      d.position.set(t.x, t.y + 1.1 * t.s, t.z); d.rotation.set(0, 0, 0); d.scale.set(t.s, t.s, t.s); d.updateMatrix(); trunks.setMatrixAt(ti++, d.matrix);
    });
    round.forEach((t, i) => {
      d.position.set(t.x, t.y + 3.7 * t.s, t.z); d.rotation.set(0, t.c * 6, 0); d.scale.set(t.s * (0.9 + t.c * 0.3), t.s * 1.0, t.s * (0.9 + t.c * 0.3)); d.updateMatrix(); blobs.setMatrixAt(i, d.matrix);
      blobs.setColorAt(i, col.set(greens[Math.floor(t.c * greens.length)]));
    });
    cone.forEach((t, i) => {
      d.position.set(t.x, t.y + 3.6 * t.s, t.z); d.rotation.set(0, t.c * 6, 0); d.scale.setScalar(t.s); d.updateMatrix(); cones1.setMatrixAt(i, d.matrix);
      d.position.set(t.x, t.y + 5.6 * t.s, t.z); d.updateMatrix(); cones2.setMatrixAt(i, d.matrix);
      const c = col.set(pines[Math.floor(t.c * pines.length)]); cones1.setColorAt(i, c); cones2.setColorAt(i, c);
    });
    // 3-arg: InstancedMesh with count smaller than allocated when empty
    blobs.count = round.length; cones1.count = cone.length; cones2.count = cone.length;
    [trunks, blobs, cones1, cones2].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; g.add(m); });
    V.SCATTER.trees = trees.length;

    // ---------------- street lights ----------------
    const lights = [];
    for (const r of L.ROADS) {
      if (r.kind === 'ring') {
        for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + 0.39; lights.push({ x: Math.cos(a) * (r.islandR - 1.6), z: Math.sin(a) * (r.islandR - 1.6), tx: Math.cos(a), tz: Math.sin(a) }); }
        continue;
      }
      const pts = r._pts, len = V.polylineLength(pts);
      let flip = 1;
      for (let s = 10; s < len - 6; s += 24) {
        const p = V.pointAt(pts, s); if (!p) continue;
        const off = r.width / 2 + 1.3;
        const x = p.x + -p.dz * off * flip, z = p.z + p.dx * off * flip;
        const tx = p.dz * flip, tz = -p.dx * flip; // unit vector from the pole toward the road centre
        flip = -flip;
        if (L.roadClearance(x, z, r.id) < 1.6 || blocked(rects.map((q) => ({ minX: q.minX + 1.4, maxX: q.maxX - 1.4, minZ: q.minZ + 1.4, maxZ: q.maxZ - 1.4 })), x, z, 0)) continue;
        if (x < B.minX + 2 || x > B.maxX - 2 || z < B.minZ + 2 || z > B.maxZ - 2) continue;
        lights.push({ x, z, tx, tz });
      }
    }
    const poleM = new T.MeshStandardMaterial({ color: '#3b4250', roughness: 0.6, metalness: 0.3 });
    const headM = new T.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffe28a', emissiveIntensity: 0.9, roughness: 0.4 });
    const poles = instanced(new T.CylinderGeometry(0.13, 0.18, 6.2, 8), poleM, lights.length, 'lamp-poles');
    const arms = instanced(new T.BoxGeometry(1.7, 0.14, 0.14), poleM, lights.length, 'lamp-arms');
    const heads = instanced(new T.BoxGeometry(0.95, 0.22, 0.5), headM, lights.length, 'lamp-heads'); heads.castShadow = false;
    lights.forEach((l, i) => {
      d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); d.position.set(l.x, 3.2, l.z); d.updateMatrix(); poles.setMatrixAt(i, d.matrix);
      d.rotation.set(0, -Math.atan2(l.tz, l.tx), 0);
      d.position.set(l.x + l.tx * 0.8, 6.15, l.z + l.tz * 0.8); d.updateMatrix(); arms.setMatrixAt(i, d.matrix);
      d.position.set(l.x + l.tx * 1.5, 6.0, l.z + l.tz * 1.5); d.updateMatrix(); heads.setMatrixAt(i, d.matrix);
    });
    [poles, arms, heads].forEach((m) => { m.instanceMatrix.needsUpdate = true; g.add(m); });
    V.SCATTER.lights = lights.length;

    // ---------------- cars ----------------
    const cars = []; // {x,z,heading,c}
    const palette = ['#e9e4d8', '#2f3a4a', '#b8433a', '#2e6fb7', '#d9a441', '#7a8793', '#f4f4f4', '#1f2937', '#6b8f5e', '#8e5ea2', '#d98a3d'];
    const placed = [];
    const okSpot = (x, z, gap) => { for (const c of placed) if (Math.hypot(c.x - x, c.z - z) < gap) return false; return true; };
    for (const r of L.ROADS) {
      if (r.kind === 'ring') {
        for (let i = 0; i < 5; i++) { const a = rand() * 6.283, rr = r.r + (rand() < 0.5 ? 2.1 : -2.1); const x = Math.cos(a) * rr, z = Math.sin(a) * rr; if (!okSpot(x, z, 7)) continue; const c = { x, z, heading: Math.atan2(Math.sin(a), -Math.cos(a)), c: palette[Math.floor(rand() * palette.length)] }; cars.push(c); placed.push(c); }
        continue;
      }
      const pts = r._pts, len = V.polylineLength(pts);
      for (let s = 14; s < len - 8; s += 14 + rand() * 20) {
        const p = V.pointAt(pts, s); if (!p) continue;
        const side = rand() < 0.5 ? 1 : -1;
        const rx = -p.dz, rz = p.dx;
        const x = p.x + rx * 2.5 * side, z = p.z + rz * 2.5 * side;
        if (L.roadClearance(x, z, r.id) < 3.5) continue;
        if (!okSpot(x, z, 9)) continue;
        const hx = p.dx * side, hz = p.dz * side;
        const c = { x, z, heading: Math.atan2(hx, hz), c: palette[Math.floor(rand() * palette.length)] }; cars.push(c); placed.push(c);
      }
    }
    for (const l of L.LOTS) {
      if (l.kind !== 'parking' && l.kind !== 'carlot') continue;
      const r = L.lotRect(l);
      if (l.kind === 'carlot') {
        const n = Math.floor(l.w / 3.6), x0 = l.x - (n * 3.6) / 2 + 1.8;
        for (const zc of [r.minZ + 3.3, r.maxZ - 3.3]) for (let i = 0; i < n; i++) { if (rand() < 0.12) continue; cars.push({ x: x0 + i * 3.6, z: zc, heading: zc < l.z ? Math.PI : 0, c: palette[Math.floor(rand() * palette.length)] }); }
        continue;
      }
      const bay = 3.0, n = Math.floor(l.w / bay), x0 = l.x - (n * bay) / 2 + bay / 2;
      const rows = l.d >= 12.5 ? [r.minZ + 2.7, r.maxZ - 2.7] : [r.minZ + 2.7];
      rows.forEach((zc, ri) => { for (let i = 0; i < n; i++) if (rand() < 0.55) cars.push({ x: x0 + i * bay, z: zc, heading: (ri === 0 ? 0 : Math.PI) + (rand() < 0.5 ? 0 : Math.PI) * 0, c: palette[Math.floor(rand() * palette.length)] }); });
    }
    for (const b of L.BUILDINGS) {
      if (b.style !== 'house') continue;
      const rot = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 }[b.facing];
      const lx = b.w / 2 + 2, lz = b.d / 2 + 3.2;
      const wx = b.x + lx * Math.cos(rot) + lz * Math.sin(rot), wz = b.z - lx * Math.sin(rot) + lz * Math.cos(rot);
      if (rand() < 0.8) cars.push({ x: wx, z: wz, heading: rot, c: palette[Math.floor(rand() * palette.length)] });
    }
    const n = cars.length;
    const bodyI = instanced(new T.BoxGeometry(1.9, 0.75, 4.4), new T.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 }), n, 'cars-body');
    const cabinI = instanced(new T.BoxGeometry(1.64, 0.62, 2.3), new T.MeshStandardMaterial({ color: '#27384a', roughness: 0.2, metalness: 0.3 }), n, 'cars-cabin');
    const chassisI = instanced(new T.BoxGeometry(1.7, 0.3, 4.0), new T.MeshStandardMaterial({ color: '#16161b', roughness: 0.9 }), n, 'cars-chassis');
    const parent = new T.Matrix4(), local = new T.Matrix4(), out = new T.Matrix4();
    cars.forEach((c, i) => {
      parent.makeRotationY(c.heading).setPosition(c.x, 0.17, c.z);
      local.makeTranslation(0, 0.6, 0); out.multiplyMatrices(parent, local); bodyI.setMatrixAt(i, out);
      local.makeTranslation(0, 1.28, -0.2); out.multiplyMatrices(parent, local); cabinI.setMatrixAt(i, out);
      local.makeTranslation(0, 0.18, 0); out.multiplyMatrices(parent, local); chassisI.setMatrixAt(i, out);
      bodyI.setColorAt(i, col.set(c.c));
    });
    [bodyI, cabinI, chassisI].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; g.add(m); });
    V.SCATTER.cars = n;
    V.scatterData = { trees, lights, cars };
    return g;
  };
})();
