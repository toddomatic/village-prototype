/* world.js — diorama slab, hills, roads (polylines + roundabout), lots, fountain. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const L = V.layout;
  const M = V.mat;

  const Y_SIDEWALK = 0.1, Y_ROAD = 0.16, Y_MARK = 0.2;

  V.HILLS = []; // {x,z,r,h}

  function buildSlab() {
    const g = new T.Group(); g.name = 'slab';
    const { halfX, halfZ, depth } = L.SLAB;
    const layers = [['#8fc46a', 0.0, 0.6, 'grass'], ['#f1ece0', 0.6, 1.4, 'foam'], ['#8a6a4c', 2.0, depth - 2.0, 'wood']];
    let y = 0;
    layers.forEach(([c, , h]) => {
      const m = new T.Mesh(new T.BoxGeometry(halfX * 2, h, halfZ * 2), M(c, { rough: 0.85 }));
      m.position.y = -y - h / 2 - 0.0; m.receiveShadow = true; m.castShadow = c !== '#8fc46a'; g.add(m); y += h;
    });
    // top face grass: replace first layer top with a lighter lawn colour via a plane to avoid z-fighting
    const lawn = new T.Mesh(new T.PlaneGeometry(halfX * 2 - 0.2, halfZ * 2 - 0.2), M('#97cb71', { rough: 0.95 }));
    lawn.rotation.x = -Math.PI / 2; lawn.position.y = 0.01; lawn.receiveShadow = true; g.add(lawn);
    // soft table shadow
    const sh = new T.Mesh(new T.PlaneGeometry(halfX * 2 + 60, halfZ * 2 + 60), new T.MeshBasicMaterial({ map: V.canvasTex(256, 256, (c, w, h) => { const gr = c.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, w * 0.5); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }), transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = -depth - 0.05; sh.userData.noExport = true; g.add(sh);
    return g;
  }

  function buildHills() {
    const g = new T.Group(); g.name = 'hills';
    const rand = V.rng(4242);
    const { halfX, halfZ } = L.SLAB;
    const greens = ['#7fb85e', '#88c066', '#73ad56', '#92c96c'];
    const spots = [];
    for (let x = -halfX + 11; x <= halfX - 11; x += 15) { spots.push([x + (rand() - .5) * 5, -(halfZ - 10.5) + rand() * 1.5], [x + (rand() - .5) * 5, halfZ - 10.5 - rand() * 1.5]); }
    for (let z = -halfZ + 26; z <= halfZ - 26; z += 15) { spots.push([-(halfX - 10) + rand(), z + (rand() - .5) * 4], [halfX - 10 - rand(), z + (rand() - .5) * 4]); }
    spots.forEach(([x, z], i) => {
      const r = 8.5 + rand() * 1.4;
      const cx = Math.max(-halfX + r, Math.min(halfX - r, x)), cz = Math.max(-halfZ + r, Math.min(halfZ - r, z));
      const h = 5 + rand() * 6;
      const geo = new T.IcosahedronGeometry(1, 2);
      const m = new T.Mesh(geo, M(greens[i % greens.length], { flat: true, rough: 0.95 }));
      m.scale.set(r, h, r); m.position.set(cx, 0, cz); m.rotation.y = rand() * 6; m.castShadow = true; m.receiveShadow = true;
      m.userData.hill = true;
      g.add(m); V.HILLS.push({ x: cx, z: cz, r, h });
    });
    return g;
  }

  /** Height of the hill surface at (x,z) or 0. */
  V.hillHeight = function (x, z) {
    let best = 0;
    for (const h of V.HILLS) { const d = Math.hypot(x - h.x, z - h.z) / h.r; if (d < 1) best = Math.max(best, h.h * Math.sqrt(1 - d * d)); }
    return best;
  };

  function polylineLength(pts) { let l = 0; for (let i = 0; i < pts.length - 1; i++) l += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return l; }
  function pointAt(pts, s) {
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz);
      if (s <= l || i === pts.length - 2) return { x: pts[i][0] + dx / l * s, z: pts[i][1] + dz / l * s, dx: dx / l, dz: dz / l };
      s -= l;
    }
  }
  V.pointAt = pointAt; V.polylineLength = polylineLength;

  function buildRoads() {
    const g = new T.Group(); g.name = 'roads';
    const walk = new V.Mesher(), road = new V.Mesher(), mark = new V.Mesher(), cross = new V.Mesher();
    for (const r of L.ROADS) {
      if (r.kind === 'ring') {
        walk.ring(r.cx, r.cz, r.r - r.width / 2 - 2, r.r + r.width / 2 + 2, Y_SIDEWALK, 120);
        road.ring(r.cx, r.cz, r.r - r.width / 2, r.r + r.width / 2, Y_ROAD, 120);
        // dashed lane line
        const n = 36;
        for (let i = 0; i < n; i++) {
          const a = (i + 0.5) / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
          mark.rect(r.cx + c * r.r, r.cz + s * r.r, -s, c, Math.PI * 2 * r.r / n * 0.5, 0.28, Y_MARK);
        }
        continue;
      }
      const pts = r._pts || (r._pts = L.samplePolyline(r));
      for (let i = 0; i < pts.length - 1; i++) {
        walk.segment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r.width + 4, Y_SIDEWALK);
        road.segment(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r.width, Y_ROAD);
      }
      for (let i = 1; i < pts.length - 1; i++) { walk.disc(pts[i][0], pts[i][1], r.width / 2 + 2, Y_SIDEWALK, 16); road.disc(pts[i][0], pts[i][1], r.width / 2, Y_ROAD, 16); }
      if (r.capEnd) { const e = pts[pts.length - 1]; walk.disc(e[0], e[1], r.width / 2 + 5.5, Y_SIDEWALK, 28); road.disc(e[0], e[1], r.width / 2 + 3.5, Y_ROAD, 28); }
      // dashed centre line, skipped inside other roads
      const len = polylineLength(pts);
      for (let s = 2; s < len - 2; s += 6) {
        const p = pointAt(pts, s + 1.5); if (!p) continue;
        if (L.roadClearance(p.x, p.z, r.id) < 0.6) continue;
        mark.rect(p.x, p.z, p.dx, p.dz, 3, 0.28, Y_MARK);
      }
      // crosswalks
      (r.crosswalks || []).forEach((dist) => {
        const p = pointAt(pts, dist); const nx = -p.dz, nz = p.dx;
        for (let k = -4; k <= 4; k++) cross.rect(p.x + nx * k * 1.05, p.z + nz * k * 1.05, p.dx, p.dz, 3, 0.55, Y_MARK + 0.01);
      });
    }
    const mk = (m, mat, name) => { const mesh = new T.Mesh(m.build(), mat); mesh.name = name; mesh.receiveShadow = true; g.add(mesh); };
    mk(walk, M('#cfcbc0', { rough: 0.95 }), 'sidewalks');
    mk(road, M('#4a4d57', { rough: 0.95 }), 'asphalt');
    mk(mark, M('#e9d98a', { rough: 0.9 }), 'markings');
    mk(cross, M('#f1f1f1', { rough: 0.9 }), 'crosswalks');
    return g;
  }

  function buildRoundaboutIsland() {
    const r = L.ROADS.find((x) => x.kind === 'ring');
    const g = new T.Group(); g.name = 'fountain';
    const walk = new V.Mesher(); walk.disc(0, 0, r.islandR + 0.0, 0.14, 48);
    const base = new T.Mesh(walk.build(), M('#a9d884', { rough: 0.95 })); base.receiveShadow = true; g.add(base);
    const curb = new T.Mesh(new T.TorusGeometry(r.islandR - 0.1, 0.28, 8, 64), M('#d7d3c8')); curb.rotation.x = Math.PI / 2; curb.position.y = 0.3; curb.receiveShadow = true; g.add(curb);
    const stone = M('#d9d6cc', { rough: 0.6 });
    const add = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    add(new T.Mesh(new T.CylinderGeometry(6.4, 6.6, 1.3, 40), stone), 0, 0.65, 0);
    add(new T.Mesh(new T.CylinderGeometry(5.7, 5.7, 0.2, 40), M('#6bc7e6', { rough: 0.15, metal: 0.1, emissive: '#2b94b8', emissiveIntensity: 0.35 })), 0, 1.22, 0);
    add(new T.Mesh(new T.CylinderGeometry(0.8, 1.2, 3, 16), stone), 0, 2.4, 0);
    add(new T.Mesh(new T.CylinderGeometry(2.7, 1.2, 0.7, 28), stone), 0, 3.8, 0);
    add(new T.Mesh(new T.CylinderGeometry(2.3, 2.3, 0.15, 28), M('#6bc7e6', { rough: 0.15, emissive: '#2b94b8', emissiveIntensity: 0.35 })), 0, 4.2, 0);
    add(new T.Mesh(new T.CylinderGeometry(0.3, 0.5, 1.8, 12), stone), 0, 5.0, 0);
    add(new T.Mesh(new T.SphereGeometry(0.7, 14, 10), M('#bfeaf8', { rough: 0.2, emissive: '#6bc7e6', emissiveIntensity: 0.5 })), 0, 6.2, 0);
    // flower beds
    const rand = V.rng(77);
    const cols = ['#f9a8d4', '#fde68a', '#c4b5fd', '#fdba74', '#ffffff'];
    const fl = new T.InstancedMesh(new T.SphereGeometry(0.42, 7, 6), new T.MeshStandardMaterial({ roughness: 0.8 }), 70);
    const d = new T.Object3D();
    for (let i = 0; i < 70; i++) {
      const a = rand() * Math.PI * 2, rr = 7.6 + rand() * 3.2; d.position.set(Math.cos(a) * rr, 0.4, Math.sin(a) * rr); d.scale.setScalar(0.8 + rand() * 0.7); d.updateMatrix();
      fl.setMatrixAt(i, d.matrix); fl.setColorAt(i, new T.Color(cols[Math.floor(rand() * cols.length)]));
    }
    fl.castShadow = true; fl.name = 'flowers'; g.add(fl);
    return g;
  }

  function buildLots() {
    const g = new T.Group(); g.name = 'lots';
    const asphalt = new V.Mesher(), paint = new V.Mesher(), lawn = new V.Mesher(), plaza = new V.Mesher(), field = new V.Mesher(), lines = new V.Mesher();
    for (const l of L.LOTS) {
      const r = L.lotRect(l);
      if (l.kind === 'parking' || l.kind === 'carlot') {
        asphalt.quad(r.minX, r.minZ, r.maxX, r.minZ, r.maxX, r.maxZ, r.minX, r.maxZ, 0.14);
        // painted bays on the back row (north edge of lot) and front row if deep enough
        const bay = 3.0, n = Math.floor(l.w / bay), x0 = l.x - (n * bay) / 2;
        if (l.kind === 'parking') {
          const rows = l.d >= 12.5 ? [r.minZ + 2.7, r.maxZ - 2.7] : [r.minZ + 2.7];
          rows.forEach((zc) => { for (let i = 0; i <= n; i++) paint.rect(x0 + i * bay, zc, 0, 1, 5.2, 0.14, 0.16); });
        }
      } else if (l.kind === 'plaza') {
        plaza.quad(r.minX, r.minZ, r.maxX, r.minZ, r.maxX, r.maxZ, r.minX, r.maxZ, 0.14);
        lawn.quad(r.minX + 1.5, r.minZ + 1.5, r.maxX - 1.5, r.minZ + 1.5, r.maxX - 1.5, r.maxZ - 1.5, r.minX + 1.5, r.maxZ - 1.5, 0.17);
        paint.rect(l.x, l.z, 0, 1, l.d - 1, 2.4, 0.19);
      } else if (l.kind === 'field') {
        lawn.quad(r.minX, r.minZ, r.maxX, r.minZ, r.maxX, r.maxZ, r.minX, r.maxZ, 0.14);
        field.ring(l.x, l.z, 0, 0.001, 0.16, 3);
        // track oval (two rects + rounded ends approximated by rings)
        const rx = l.w / 2 - 2, rz = l.d / 2 - 2;
        for (let i = 0; i < 64; i++) { const a0 = i / 64 * 6.2832, a1 = (i + 1) / 64 * 6.2832; field.quad(l.x + Math.cos(a0) * (rx - 1.2), l.z + Math.sin(a0) * (rz - 1.2), l.x + Math.cos(a0) * rx, l.z + Math.sin(a0) * rz, l.x + Math.cos(a1) * rx, l.z + Math.sin(a1) * rz, l.x + Math.cos(a1) * (rx - 1.2), l.z + Math.sin(a1) * (rz - 1.2), 0.17); }
        lines.rect(l.x, l.z, 1, 0, 0.18, l.d - 6, 0.18);
      }
    }
    const mk = (m, mat, name) => { if (!m.p.length) return; const mesh = new T.Mesh(m.build(), mat); mesh.name = name; mesh.receiveShadow = true; g.add(mesh); };
    mk(asphalt, M('#575a64', { rough: 0.95 }), 'parking-asphalt');
    mk(paint, M('#eeeeee', { rough: 0.9 }), 'parking-paint');
    mk(plaza, M('#d9d3c4', { rough: 0.9 }), 'plaza');
    mk(lawn, M('#a6d684', { rough: 0.95 }), 'lawn');
    mk(field, M('#c9805a', { rough: 0.95 }), 'track');
    mk(lines, M('#ffffff', { rough: 0.9 }), 'field-lines');
    // used-car lot pennants
    const cl = L.LOTS.find((l) => l.kind === 'carlot');
    if (cl) {
      const pos = [], col = [], rand = V.rng(5), palette = ['#f472b6', '#facc15', '#22d3ee', '#ffffff', '#fb923c'];
      const r = L.lotRect(cl); const y0 = 4.2;
      const strands = [[[r.minX, r.minZ], [r.maxX, r.minZ]], [[r.minX, r.maxZ], [r.maxX, r.maxZ]]];
      strands.forEach(([a, b]) => { for (let i = 0; i < 20; i++) { const t = (i + .5) / 20; const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; const c = new T.Color(palette[Math.floor(rand() * palette.length)]); pos.push(x - 0.6, y0, z, x + 0.6, y0, z, x, y0 - 1.2, z); for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b); } });
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
      const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })); mesh.name = 'pennants'; g.add(mesh);
      const poles = [[r.minX, r.minZ], [r.maxX, r.minZ], [r.minX, r.maxZ], [r.maxX, r.maxZ]];
      poles.forEach(([x, z]) => { const p = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 4.4, 8), M('#9aa0aa')); p.position.set(x, 2.3, z); p.castShadow = true; g.add(p); });
      const line = new T.LineSegments(new T.BufferGeometry().setFromPoints([new T.Vector3(r.minX, y0, r.minZ), new T.Vector3(r.maxX, y0, r.minZ), new T.Vector3(r.minX, y0, r.maxZ), new T.Vector3(r.maxX, y0, r.maxZ)]), new T.LineBasicMaterial({ color: '#555' }));
      g.add(line);
    }
    return g;
  }

  V.buildWorld = function () {
    const root = new T.Group(); root.name = 'village';
    root.add(buildSlab()); root.add(buildHills()); root.add(buildRoads()); root.add(buildLots()); root.add(buildRoundaboutIsland());
    return root;
  };
})();
