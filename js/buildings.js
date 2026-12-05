/* buildings.js — turns a layout record into a stylized blockout mass (boxes, roofs, columns, awnings, signs). */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const M = V.mat;

  const ROT = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 };
  const STORY = 3.4;

  // ---- small helpers --------------------------------------------------------------------
  function mesh(geo, mat, x, y, z, o) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !(o && o.noCast);
    m.receiveShadow = true;
    if (o && o.rx) m.rotation.x = o.rx;
    if (o && o.ry) m.rotation.y = o.ry;
    if (o && o.rz) m.rotation.z = o.rz;
    return m;
  }
  /** plain box, y is the BOTTOM */
  function box(g, w, h, d, x, y, z, mat, o) {
    if (typeof mat === 'string') mat = M(mat);
    const m = mesh(new T.BoxGeometry(w, h, d), mat, x, y + h / 2, z, o); g.add(m); return m;
  }
  function cyl(g, rt, rb, h, x, y, z, mat, seg, o) {
    if (typeof mat === 'string') mat = M(mat);
    const m = mesh(new T.CylinderGeometry(rt, rb, h, seg || 18), mat, x, y + h / 2, z, o); g.add(m); return m;
  }
  function plane(g, w, h, x, y, z, mat, o) {
    const m = mesh(new T.PlaneGeometry(w, h), mat, x, y, z, Object.assign({ noCast: true }, o)); g.add(m); return m;
  }
  /** wall box with window tiles: UVs scaled so one texture tile = one bay x one floor */
  function wallBox(g, w, h, d, x, y, z, wall, wstyle, roofColor, floors) {
    floors = floors || Math.max(1, Math.round(h / STORY));
    const geo = new T.BoxGeometry(w, h, d);
    const cw = Math.max(1, Math.round(w / 4)), cd = Math.max(1, Math.round(d / 4));
    const uv = geo.attributes.uv;
    const mul = [[cd, floors], [cd, floors], [1, 1], [1, 1], [cw, floors], [cw, floors]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * mul[f][0], uv.getY(i) * mul[f][1]); }
    const wm = V.texMat(V.wallTex(wall, wstyle), wall);
    const rm = M(roofColor || V.shade(wall, 0.82));
    const m = mesh(geo, [wm, wm, rm, rm, wm, wm], x, y + h / 2, z);
    g.add(m); return m;
  }
  /** Fit a sign plate (1024×192, so height = width × 0.1875) between two heights: shrink it if the band is short. */
  function signBand(bottom, top, width) {
    const sh = Math.min(width * 0.1875, Math.max(0.6, top - bottom));
    return { w: sh / 0.1875, y: bottom + sh / 2 };
  }
  function signPlate(g, rec, width, x, y, z, text) {
    const bg = rec.accent, fg = V.luma(bg) > 0.45 ? '#15151b' : '#ffffff';
    const tex = V.signTex(text || rec.sign || rec.name, bg, fg);
    const mat = V.texMat(tex, bg); mat.transparent = true; mat.alphaTest = 0.04;
    const m = new T.Mesh(new T.PlaneGeometry(width, width * 192 / 1024), mat);
    m.position.set(x, y, z); m.userData.isSign = true; g.add(m); return m;
  }
  /** A sign wrapped around a round surface (water tank): an open cylinder strip of the given arc length, centred on +Z,
   *  sitting `gap` metres proud of a tank of radius r, so it can never cut through the curved wall the way a flat plate does. */
  function signCurved(g, rec, arcLen, r, y, gap, text) {
    const bg = rec.accent, fg = V.luma(bg) > 0.45 ? '#15151b' : '#ffffff';
    const tex = V.signTex(text || rec.sign || rec.name, bg, fg);
    const mat = V.texMat(tex, bg); mat.transparent = true; mat.alphaTest = 0.04;
    const R = r + (gap || 0.08), th = arcLen / R, hgt = arcLen * 192 / 1024;
    const m = new T.Mesh(new T.CylinderGeometry(R, R, hgt, 24, 1, true, -th / 2, th), mat);
    m.position.set(0, y, 0); m.userData.isSign = true; m.userData.curvedSign = { r: R, arc: th }; g.add(m); return m;
  }
  function awning(g, w, depth, x, y, z, color) {
    const tex = V.awningTex(color).clone(); tex.repeat.set(Math.max(2, Math.round(w / 1.2)), 1); tex.needsUpdate = true;
    const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.9 }); mat.userData.base = color;
    const m = mesh(new T.BoxGeometry(w, 0.14, depth), mat, x, y, z, { rx: 0.32 }); g.add(m); return m;
  }
  function glassMat() { return M('#35546e', { rough: 0.25, metal: 0.2, emissive: '#2a4a66', emissiveIntensity: 0.18 }); }
  function door(g, x, z, w, h) { box(g, w, h, 0.14, x, 0, z, M('#2b2f3a', { rough: 0.5 })); }
  function hipRoof(g, w, d, rise, x, y, z, color, over) {
    over = over || 0.5;
    const geo = new T.ConeGeometry(1, rise, 4, 1); geo.rotateY(Math.PI / 4);
    const m = mesh(geo, M(color, { flat: true }), x, y + rise / 2, z);
    m.scale.set((w / 2 + over) / 0.7071, 1, (d / 2 + over) / 0.7071); g.add(m); return m;
  }
  function gable(g, w, d, rise, x, y, z, color, over, ridgeX) {
    const m = new T.Mesh(ridgeX ? V.gableGeo(d, w, rise, over) : V.gableGeo(w, d, rise, over), M(color, { flat: true }));
    m.position.set(x, y, z); if (ridgeX) m.rotation.y = Math.PI / 2; m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  }
  function roofParapet(g, w, d, y, color) {
    box(g, w + 0.5, 0.45, d + 0.5, 0, y, 0, color);
  }
  function acUnits(g, w, d, y, rand, n) {
    for (let i = 0; i < n; i++) box(g, 1.3 + rand() * 0.8, 0.8, 1.1 + rand() * .6, (rand() - 0.5) * (w - 3), y + 0.4, (rand() - 0.5) * (d - 3), '#b8bec6');
  }
  function columns(g, n, span, z, y, h, r, color) {
    const mat = M(color, { rough: 0.6 });
    for (let i = 0; i < n; i++) cyl(g, r, r * 1.08, h, -span / 2 + (span * i) / (n - 1), y, z, mat, 16);
  }
  function steps(g, w, z, n, color) {
    for (let i = 0; i < n; i++) box(g, w - i * 0.4, 0.28, 1.2 * (n - i) + 0.4, 0, i * 0.28, z + (1.2 * (n - i) + 0.4) / 2 - 0.2, color);
  }
  function shopfront(g, rec, gh, doorX) {
    const w = rec.w, d = rec.d;
    const gw = Math.min(w - 1.2, w * 0.82);
    plane(g, gw, gh, 0, 0.35 + gh / 2, d / 2 + 0.05, glassMat());
    box(g, 0.2, gh, 0.12, 0, 0.35, d / 2 + 0.08, '#e8e8ee');
    if (doorX !== undefined) door(g, doorX, d / 2 + 0.1, Math.min(1.6, w * 0.22), gh - 0.3);
  }
  function addPad(g, rec, color, grow) {
    const m = box(g, rec._fw + (grow ?? 1.6), 0.2, rec._fd + (grow ?? 1.6), 0, 0, 0, color, { noCast: true });
    m.userData.pad = true; return m;
  }

  // ---- style builders (local frame: front is +Z, origin = footprint centre, base y = 0) -------------------
  const S = {};

  S.shop = function (g, rec, rand) {
    const { w, d, h } = rec;
    const style = rec.strip ? 'brick' : (h >= 6 ? 'windows' : 'brick');
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, style, V.shade(rec.wall, 0.7));
    roofParapet(g, w, d, h, V.shade(rec.wall, 0.92));
    const gh = Math.min(2.7, h * 0.52);
    shopfront(g, rec, gh, w * 0.28);
    awning(g, w * 0.9, 1.7, 0, gh + 0.78, d / 2 + 0.78, rec.accent);
    // the sign sits in the band between the awning's top edge (it tilts up to gh + 1.12 at the wall) and the parapet
    const band = signBand(gh + 1.18, h - 0.12, Math.min(w * 0.92, 13.5));
    signPlate(g, rec, band.w, 0, band.y, d / 2 + 0.1);
    acUnits(g, w, d, h + 0.45, rand, w > 12 ? 2 : 1);
    if (rec.roofStyle === 'pizza') {
      cyl(g, 0.12, 0.12, 2.4, 0, h + 0.45, d / 2 - 2, '#555');
      const disc = cyl(g, 2.1, 2.1, 0.3, 0, h + 3.8, d / 2 - 2, M('#f0b04a'), 28); disc.rotation.x = Math.PI / 2;
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.4, r = 0.4 + (i % 3) * 0.55; const p = cyl(g, 0.32, 0.32, 0.06, Math.cos(a) * r, h + 3.8 + Math.sin(a) * r, d / 2 - 2 + 0.2, M('#c0483a'), 12); p.rotation.x = Math.PI / 2; }
    }
  };

  S.bank = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'windows', V.shade(rec.wall, 0.75));
    roofParapet(g, w, d, h, '#d9d5e6');
    steps(g, w * 0.5, d / 2, 2, '#cfcad8');
    columns(g, 4, w * 0.5, d / 2 + 1.3, 0.56, h - 1.6, 0.4, '#f4f1ea');
    box(g, w * 0.6, 0.5, 3.2, 0, h - 1.05, d / 2 + 1.2, '#f4f1ea');
    gable(g, w * 0.6, 3.2, 1.4, 0, h - 0.55, d / 2 + 1.2, '#e6e1d4', 0.1);
    plane(g, w * 0.4, 2.6, 0, 1.9, d / 2 + 0.07, glassMat());
    { const sw = Math.min(w * 0.9, 13); signPlate(g, rec, sw, 0, h + 0.95 + sw * 0.1875 / 2, d / 2 - 0.2); } // clear of the parapet and the portico ridge
    acUnits(g, w, d, h + 0.45, rand, 2);
  };

  S.house = function (g, rec, rand) {
    const { w, d } = rec; const wh = 3.2;
    wallBox(g, w, wh, d, 0, 0, 0, rec.wall, 'windows', V.shade(rec.wall, 0.8), 1);
    gable(g, w, d, 2.6, 0, wh, 0, rec.accent, 0.5, false);
    box(g, 1.1, 2.6, 1.1, w * 0.28, wh + 0.2, -d * 0.2, '#9c6b57'); // chimney
    door(g, -w * 0.2, d / 2 + 0.08, 1.0, 2.2);
    box(g, 2.4, 0.25, 1.4, -w * 0.2, 0, d / 2 + 0.7, '#cfc9bd');
    // side garage
    box(g, 4, 2.6, d * 0.8, w / 2 + 2, 0, -d * 0.1, V.shade(rec.wall, 0.95));
    gable(g, 4, d * 0.8, 1.4, w / 2 + 2, 2.6, -d * 0.1, rec.accent, 0.3, false);
    box(g, 3, 2.2, 0.1, w / 2 + 2, 0, d * 0.3 + 0.05, '#d7d7de');
    box(g, 3.2, 0.06, 8, w / 2 + 2, 0, d / 2 + 3.5, '#a9a69e', { noCast: true }); // driveway
  };

  S.apartment = function (g, rec, rand) {
    const { w, d, h } = rec; const floors = Math.max(2, Math.round(h / STORY));
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'windows', V.shade(rec.wall, 0.7), floors);
    roofParapet(g, w, d, h, V.shade(rec.wall, 0.9));
    for (let f = 1; f < floors; f++) box(g, w * 0.86, 0.2, 1.1, 0, (h / floors) * f + 0.1, d / 2 + 0.55, '#e6e2d8');
    box(g, 4, 2.6, 4, w * 0.25, h + 0.45, -d * 0.2, '#b9bfc7');
    box(g, 3.2, 0.25, 2.2, 0, 3.0, d / 2 + 1.1, rec.accent);
    door(g, 0, d / 2 + 0.1, 1.8, 2.4);
    signPlate(g, rec, Math.min(w * 0.85, 12), 0, 5.2, d / 2 + 0.1);
    acUnits(g, w, d, h + 0.45, rand, 2);
  };

  S.office = function (g, rec, rand) {
    const { w, d, h } = rec; const floors = Math.round(h / STORY);
    box(g, w + 2, 1.2, d + 2, 0, 0, 0, '#cdd2d8');
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'glass', '#8d9aa5', floors);
    wallBox(g, w * 0.7, 4, d * 0.7, 0, h, 0, rec.wall, 'glass', '#8d9aa5', 1);
    box(g, 1.2, 5, 1.2, 0, h + 4, 0, '#c8cdd2'); // antenna mast
    box(g, w * 0.7, 3.2, 0.3, 0, 0.5, d / 2 + 0.12, '#243445');
    signPlate(g, rec, w * 0.85, 0, 5.2, d / 2 + 0.1);
    if (rec.banner) {
      const bm = new T.Mesh(new T.PlaneGeometry(w * 0.95, w * 0.95 / 4), new T.MeshStandardMaterial({ map: V.bannerTex(rec.banner), roughness: 0.7 }));
      bm.userData.isSign = true; bm.position.set(0, 9.6, d / 2 + 0.25); g.add(bm);
      for (const sx of [-1, 1]) box(g, 0.1, 1.6, 0.1, sx * w * 0.47, 8.6, d / 2 + 0.2, '#666');
    }
  };

  S.hotel = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w + 6, 7.2, d + 6, 0, 0, 0, '#d8cfc0', 'windows', '#b0a897', 2); // podium
    roofParapet(g, w + 6, d + 6, 7.2, '#cfc6b6');
    const floors = Math.round((h - 7.2) / STORY);
    wallBox(g, w, h - 7.2, d, 0, 7.2, 0, rec.wall, 'glass', '#9fb4c3', floors);
    wallBox(g, w * 0.6, 5, d * 0.6, 0, h, 0, '#a9c2d3', 'glass', '#8099ab', 1);
    box(g, w * 0.3, 2.4, d * 0.3, 0, h + 5, 0, '#d9dde0');
    // entrance canopy on the facing side (front = +Z)
    box(g, 12, 0.5, 6, 0, 4.2, (d + 6) / 2 + 3, rec.accent);
    for (const sx of [-1, 1]) cyl(g, 0.3, 0.3, 4, sx * 5.4, 0.2, (d + 6) / 2 + 5.4, '#e9e4da', 12);
    // vertical hotel sign
    signPlate(g, rec, w * 0.95, 0, h - 3, d / 2 + 0.12);
    signPlate(g, rec, 10, 0, 9.4, (d + 6) / 2 + 0.12);
    // lit crown
    box(g, w * 0.62, 0.4, d * 0.62, 0, h + 4.85, 0, rec.accent, { noCast: true });
  };

  S.hospital = function (g, rec, rand) {
    const { w, d, h } = rec;
    const mainW = w * 0.5; const floors = Math.round(h / STORY);
    wallBox(g, mainW, h, d, 0, 0, 0, rec.wall, 'windows', '#c4ccd2', floors);
    roofParapet(g, mainW, d, h, '#f2f6f8');
    for (const sx of [-1, 1]) {
      const ww = w * 0.25, wx = sx * (mainW / 2 + ww / 2);
      wallBox(g, ww, h * 0.5, d * 0.85, wx, 0, -d * 0.04, rec.wall, 'windows', '#c4ccd2', Math.round(h * 0.5 / STORY));
      roofParapet({ add: (m) => { m.position.x += wx; m.position.z += -d * 0.04; g.add(m); } }, ww, d * 0.85, h * 0.5, '#f2f6f8');
    }
    // helipad
    const hp = new T.Mesh(new T.CylinderGeometry(3.2, 3.2, 0.25, 32), [M('#4b5563'), new T.MeshStandardMaterial({ map: V.helipadTex(), roughness: 0.8 }), M('#4b5563')]);
    hp.position.set(0, h + 0.5, 0); hp.castShadow = true; g.add(hp);
    // entrance canopy + emblem
    box(g, 8, 0.4, 5, 0, 3.6, d / 2 + 2.5, '#f2f6f8');
    for (const sx of [-1, 1]) cyl(g, 0.28, 0.28, 3.4, sx * 3.6, 0.2, d / 2 + 4.6, '#e9eef0', 12);
    door(g, 0, d / 2 + 0.1, 3, 2.8);
    const emblem = box(g, 4.4, 4.4, 0.2, 0, h - 4.2, d / 2 + 0.12, '#ffffff', { noCast: true });
    box(g, 3.4, 1.1, 0.12, 0, h - 4.2, d / 2 + 0.25, rec.accent, { noCast: true });
    box(g, 1.1, 3.4, 0.12, 0, h - 4.2, d / 2 + 0.25, rec.accent, { noCast: true });
    signPlate(g, rec, Math.min(mainW * 0.95, 14), 0, 5.7, d / 2 + 0.12);
    acUnits(g, mainW, d, h + 0.4, rand, 2);
  };

  S.cityhall = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w * 0.92, h * 0.78, d, 0, 0.6, 0, rec.wall, 'windows', '#c9bfa8', 3);
    box(g, w * 0.98, 0.6, d + 1, 0, 0, 0, '#d8d0bd');
    // portico
    steps(g, w * 0.5, d / 2 + 0.5, 4, '#d8d0bd');
    columns(g, 6, w * 0.4, d / 2 + 2.6, 1.7, h * 0.6, 0.55, '#faf6ec');
    box(g, w * 0.46, 0.9, 5, 0, h * 0.6 + 1.7, d / 2 + 2.2, '#faf6ec');
    gable(g, w * 0.46, 5, 2.8, 0, h * 0.6 + 2.6, d / 2 + 2.2, '#e8e0cc', 0.1);
    // clock tower
    const ty = h * 0.78 + 0.6;
    box(g, 7, 7, 7, 0, ty, -1, rec.wall);
    hipRoof(g, 7, 7, 6, 0, ty + 7, -1, '#3a5a8a', 0.6);
    cyl(g, 0.08, 0.08, 4, 0, ty + 12.6, -1, '#555', 8);
    const clock = V.canvasTex(128, 128, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill(); c.strokeStyle = '#222'; c.lineWidth = 5; c.stroke(); c.lineWidth = 6; c.beginPath(); c.moveTo(64, 64); c.lineTo(64, 24); c.moveTo(64, 64); c.lineTo(90, 76); c.stroke(); });
    plane(g, 4.4, 4.4, 0, ty + 3.6, 2.56, new T.MeshBasicMaterial({ map: clock }));
    signPlate(g, rec, 11, 0, h * 0.6 + 4.3, d / 2 + 4.9);
    for (const sx of [-1, 1]) { cyl(g, 0.1, 0.1, 9, sx * (w / 2 - 1), 0.4, d / 2 + 4, '#d0d0d8', 8); box(g, 2, 1.1, 0.06, sx * (w / 2 - 1) + 1, 7.8, d / 2 + 4, '#3b82f6', { noCast: true }); }
  };

  S.law = function (g, rec, rand) {
    const { w, d, h } = rec;
    box(g, w + 1, 0.5, d + 1, 0, 0, 0, '#d9d4c6');
    wallBox(g, w, h - 2.2, d, 0, 0.5, 0, rec.wall, 'windows', '#c9c3b2', 2);
    steps(g, w * 0.7, d / 2 + 0.5, 3, '#e4dfd2');
    columns(g, 8, w * 0.84, d / 2 + 2.4, 1.3, h - 3.6, 0.5, '#fbf8f0');
    box(g, w * 0.92, 0.9, 5, 0, h - 2.3, d / 2 + 2.1, '#fbf8f0');
    gable(g, w * 0.92, 5, 2.6, 0, h - 1.4, d / 2 + 2.1, '#ebe6d8', 0.1);
    box(g, w, 0.5, d, 0, h - 1.7, 0, '#d2ccba');
    signPlate(g, rec, Math.min(w * 0.7, 13), 0, h - 1.55, d / 2 + 4.7);
  };

  S.church = function (g, rec, rand) {
    const { w, d } = rec; const nw = w * 0.6;
    wallBox(g, nw, 8, d, 0, 0, 0, rec.wall, 'plain', '#cfc8b6', 2);
    gable(g, nw, d, 5, 0, 8, 0, '#6d7a8f', 0.7, false);
    for (const sx of [-1, 1]) { wallBox(g, (w - nw) / 2, 4.5, d * 0.7, sx * (nw / 2 + (w - nw) / 4), 0, 0, rec.wall, 'plain', '#cfc8b6', 1); }
    // tower
    box(g, 6, 15, 6, 0, 0, d / 2 - 1, rec.wall);
    const sp = new T.ConeGeometry(1, 9, 4); sp.rotateY(Math.PI / 4);
    const spm = mesh(sp, M('#55627a', { flat: true }), 0, 15 + 4.5, d / 2 - 1); spm.scale.set(3.6 / 0.7071 * 0.5 * 1.4142, 1, 3.6 / 0.7071 * 0.5 * 1.4142); g.add(spm);
    box(g, 0.25, 2.2, 0.25, 0, 24, d / 2 - 1, '#f5f1e6'); box(g, 1.2, 0.25, 0.25, 0, 25.2, d / 2 - 1, '#f5f1e6');
    // round window + doors
    const rw = cyl(g, 1.3, 1.3, 0.12, 0, 11, d / 2 + 2.05, M('#7aa7d8', { emissive: '#5b8ac0', emissiveIntensity: 0.3 }), 24); rw.rotation.x = Math.PI / 2;
    box(g, 2.4, 3.2, 0.14, 0, 0, d / 2 + 2.08, '#5a4636');
    for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) plane(g, 1, 2.6, sx * (nw / 2 + 0.03), 3.6, -d * 0.3 + i * 5.5, M('#7aa7d8', { emissive: '#5b8ac0', emissiveIntensity: 0.25 }), { ry: sx * Math.PI / 2 });
    steps(g, 5, d / 2 + 2, 2, '#d8d2c4');
    signPlate(g, rec, 8, 0, 6, d / 2 + 2.1);
  };

  S.gas = function (g, rec, rand) {
    const { w, d } = rec;
    wallBox(g, 14, 4, 6, -w / 2 + 8, 0, -d / 2 + 4, rec.wall, 'windows', '#9a9588', 1);
    plane(g, 11, 2.2, -w / 2 + 8, 1.6, -d / 2 + 7.05, glassMat());
    box(g, 14.6, 0.5, 6.6, -w / 2 + 8, 4, -d / 2 + 4, rec.accent);
    // canopy
    box(g, 20, 0.7, 10, 1, 5.4, 2.5, '#f2f0ea');
    box(g, 20.2, 0.9, 0.5, 1, 5.3, 7.5, rec.accent); box(g, 20.2, 0.9, 0.5, 1, 5.3, -2.5, rec.accent);
    for (const px of [-7, 9]) for (const pz of [0, 5]) cyl(g, 0.28, 0.28, 5.4, px, 0, pz, '#cfd2d8', 12);
    for (const px of [-4, 6]) for (const pz of [1.2, 3.8]) { box(g, 0.9, 1.6, 0.6, px, 0.1, pz, '#e9e9ee'); box(g, 0.92, 0.3, 0.62, px, 1.4, pz, rec.accent); }
    // price pole
    box(g, 0.5, 8, 0.5, w / 2 - 1.5, 0, d / 2 - 1.5, '#9aa0aa');
    signPlate(g, rec, 4.6, w / 2 - 1.5, 8.6, d / 2 - 1.5 + 0.35, 'GAS');
    signPlate(g, rec, 10, 1, 6.3, 7.8, rec.sign);
  };

  S.garage = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'plain', '#7d838c', 2);
    box(g, w + 0.6, 0.5, d + 0.6, 0, h, 0, '#8f959e');
    for (const sx of [-1, 1]) {
      box(g, 5.2, 4.4, 0.14, sx * 5.2, 0, d / 2 + 0.08, '#eceff3');
      for (let i = 1; i < 5; i++) box(g, 5.2, 0.06, 0.16, sx * 5.2, i * 0.88, d / 2 + 0.1, '#b5bac3', { noCast: true });
    }
    box(g, 1.5, 2.4, 0.14, 0, 0, d / 2 + 0.08, '#333a46');
    for (let i = 0; i < 3; i++) { const t = new T.Mesh(new T.TorusGeometry(0.55, 0.28, 8, 16), M('#222')); t.rotation.x = Math.PI / 2; t.position.set(w / 2 + 1.2, 0.3 + i * 0.58, 1); t.castShadow = true; g.add(t); }
    signPlate(g, rec, Math.min(w * 0.9, 13), 0, h - 1.3, d / 2 + 0.12);
  };

  S.gym = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'glass', '#aeb6c2', 2);
    box(g, w + 0.6, 0.6, d + 0.6, 0, h, 0, '#3a3f4b');
    box(g, w + 0.62, 0.35, d + 0.62, 0, h - 0.35, 0, rec.accent, { noCast: true });
    box(g, 5, 0.3, 3, 0, 3.4, d / 2 + 1.5, rec.accent);
    door(g, 0, d / 2 + 0.1, 2.4, 2.6);
    // roof dumbbell
    cyl(g, 0.18, 0.18, 4.2, 0, h + 1.9, -d * 0.2, '#7d8493', 10).rotation.z = Math.PI / 2;
    for (const sx of [-1, 1]) cyl(g, 0.9, 0.9, 0.5, sx * 2.2, h + 1.0, -d * 0.2, rec.accent, 20).rotation.z = Math.PI / 2;
    { const sw = Math.min(w * 0.9, 13); signPlate(g, rec, sw, 0, h - 0.42 - sw * 0.1875 / 2, d / 2 + 0.12); } // clear of the accent band under the cornice
    acUnits(g, w, d, h + 0.6, rand, 2);
  };

  S.daycare = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, 3.6, d, 0, 0, 0, rec.wall, 'windows', '#d8c58c', 1);
    gable(g, w, d, 2.4, 0, 3.6, 0, '#a5b4fc', 0.6, true);
    plane(g, w * 0.7, 2.0, 0, 1.6, d / 2 + 0.06, glassMat());
    const cols = ['#f472b6', '#facc15', '#22d3ee', '#a5b4fc'];
    for (let i = 0; i < 4; i++) { const b = cyl(g, 0.8, 0.8, 0.2, -3.6 + i * 2.4, 4.1, d / 2 + 0.2, M(cols[i]), 20); b.rotation.x = Math.PI / 2; }
    door(g, 0, d / 2 + 0.1, 1.6, 2.2);
    signPlate(g, rec, Math.min(w * 0.9, 12), 0, 6.1, d / 2 + 0.1);
    for (let i = 0; i < 12; i++) box(g, 0.12, 1, 0.12, -w / 2 - 0.5 + i * (w + 1) / 11, 0, d / 2 + 3.4, '#fde68a', { noCast: true });
    box(g, w + 1, 0.12, 0.12, 0, 0.9, d / 2 + 3.4, '#fde68a', { noCast: true });
  };

  S.playground = function (g, rec, rand) {
    const { w, d } = rec;
    box(g, w - 1, 0.1, d - 1, 0, 0, 0, '#c8a97a', { noCast: true });
    // swing set
    for (const sx of [-1, 1]) {
      const a = box(g, 0.2, 3.4, 0.2, sx * 3.5, 0.1, -3, '#e11d48'); a.material = M('#f472b6'); a.rotation.z = sx * 0.2;
      const b = box(g, 0.2, 3.4, 0.2, sx * 3.5, 0.1, -4.4, '#f472b6'); b.rotation.z = sx * 0.2;
    }
    box(g, 7.6, 0.2, 0.2, 0, 3.3, -3.7, '#f472b6');
    for (const sx of [-1.4, 1.4]) { box(g, 0.05, 2.4, 0.05, sx, 0.9, -3.7, '#555', { noCast: true }); box(g, 0.9, 0.1, 0.4, sx, 0.8, -3.7, '#facc15'); }
    // slide + platform
    box(g, 2, 0.2, 2, 6, 2.2, 3, '#22d3ee'); for (const [px, pz] of [[5.2, 2.2], [6.8, 2.2], [5.2, 3.8], [6.8, 3.8]]) box(g, 0.2, 2.2, 0.2, px, 0, pz, '#a5b4fc');
    const sl = box(g, 1.1, 0.15, 5, 6, 1.3, 6.2, '#facc15'); sl.rotation.x = -0.45;
    // sandbox, climber, seesaw
    box(g, 5, 0.4, 5, -6, 0, 3, '#7a5c3a'); box(g, 4.4, 0.45, 4.4, -6, 0, 3, '#f1d9a0', { noCast: true });
    const dome = new T.Mesh(new T.SphereGeometry(1.6, 12, 8, 0, 7, 0, 1.6), M('#f472b6', { flat: true })); dome.position.set(-7, 0.1, -3); dome.castShadow = true; g.add(dome);
    box(g, 4, 0.18, 0.5, 0, 0.7, 4.5, '#a5b4fc').rotation.z = 0.15;
    // fence (posts + rails)
    const fm = M('#e5e7eb');
    box(g, w, 0.12, 0.1, 0, 1.0, d / 2 - 0.3, fm, { noCast: true }); box(g, w, 0.12, 0.1, 0, 1.0, -d / 2 + 0.3, fm, { noCast: true });
    box(g, 0.1, 0.12, d, w / 2 - 0.3, 1.0, 0, fm, { noCast: true }); box(g, 0.1, 0.12, d, -w / 2 + 0.3, 1.0, 0, fm, { noCast: true });
    signPlate(g, rec, 8, 0, 3.4, d / 2 - 0.3);
  };

  S.school = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'brick', '#a98d74', 2);
    box(g, w + 0.5, 0.5, d + 0.5, 0, h, 0, '#cbb59f');
    wallBox(g, 10, h + 2, 5, 0, 0, d / 2 + 1.5, '#c9a583', 'brick', '#a98d74', 2);
    gable(g, 10, 5, 3, 0, h + 2, d / 2 + 1.5, '#7a5e49', 0.4);
    // bell cupola
    box(g, 3, 3, 3, 0, h + 0.5, -2, '#f1ece0'); hipRoof(g, 3, 3, 2.4, 0, h + 3.5, -2, '#7a5e49', 0.3);
    door(g, 0, d / 2 + 4.1, 3, 3);
    signPlate(g, rec, 11, 0, h - 1.2, d / 2 + 4.05);
    cyl(g, 0.1, 0.1, 10, -9, 0, d / 2 + 6, '#cfd2d8', 8); box(g, 2, 1.2, 0.05, -8, 8.6, d / 2 + 6, '#3b82f6', { noCast: true });
    // school bus
    const bus = new T.Group(); box(bus, 2.6, 2.4, 9, 0, 0.5, 0, '#facc15'); box(bus, 2.62, 0.3, 9.02, 0, 1.4, 0, '#222', { noCast: true });
    for (const sx of [-1, 1]) for (const sz of [-3, 3]) cyl(bus, 0.55, 0.55, 0.4, sx * 1.2, 0, sz, '#222', 12).rotation.z = Math.PI / 2;
    bus.position.set(w / 2 + 3.5, 0, 2); g.add(bus);
  };

  S.chinese = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'brick', '#8c2f2a', 2);
    hipRoof(g, w, d, 3.2, 0, h, 0, '#8b2e2a', 1.2);
    hipRoof(g, w * 0.5, d * 0.5, 2.6, 0, h + 3.1, 0, '#a03a32', 0.9);
    cyl(g, 0.12, 0.12, 1.8, 0, h + 5.6, 0, '#d4af37', 8);
    for (const sx of [-1, 1]) cyl(g, 0.3, 0.3, 3.2, sx * (w / 2 - 1), 0, d / 2 + 0.8, '#a2231d', 12);
    box(g, w - 1, 0.5, 2.6, 0, 3.2, d / 2 + 0.8, '#8b2e2a');
    for (let i = 0; i < 5; i++) { const l = new T.Mesh(new T.SphereGeometry(0.5, 12, 10), M('#e8503a', { emissive: '#c0301a', emissiveIntensity: 0.5 })); l.position.set(-w * 0.36 + i * (w * 0.18), 2.7, d / 2 + 2.1); l.scale.y = 1.2; g.add(l); }
    plane(g, w * 0.7, 2.2, 0, 1.4, d / 2 + 0.06, glassMat()); door(g, 0, d / 2 + 0.1, 1.6, 2.2);
    signPlate(g, rec, Math.min(w * 0.95, 14), 0, 4.4, d / 2 + 2.15);
  };

  S.carlotoffice = function (g, rec, rand) {
    const { w, d, h } = rec;
    wallBox(g, w, h, d, 0, 0, 0, rec.wall, 'windows', '#a49e8c', 1);
    box(g, w + 0.6, 0.4, d + 0.6, 0, h, 0, '#c9c3b0');
    plane(g, w * 0.7, 2.2, 0, 1.5, d / 2 + 0.06, glassMat());
    box(g, 0.6, 9, 0.6, -w / 2 - 4, 0, d / 2 + 2, '#9aa0aa');
    signPlate(g, rec, 9, -w / 2 - 4, 9.8, d / 2 + 2.35, 'USED CARS');
    { const sw = Math.min(w * 0.9, 12); signPlate(g, rec, sw, 0, h + 0.45 + sw * 0.1875 / 2, d / 2 + 0.1); } // stands on the cornice
  };

  S.watertower = function (g, rec, rand) {
    const legM = M('#8b95a1', { rough: 0.5, metal: 0.4 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = box(g, 0.5, 20, 0.5, sx * 3.0, 0, sz * 3.0, legM); m.position.y = 10;
      m.rotation.z = -sx * 0.035; m.rotation.x = sz * 0.035;
    }
    for (const y of [6, 12, 18]) { const ring = new T.Mesh(new T.TorusGeometry(4.2 - y * 0.012, 0.12, 6, 4), legM); ring.rotation.x = Math.PI / 2; ring.rotation.z = Math.PI / 4; ring.position.y = y; g.add(ring); }
    cyl(g, 4.6, 4.6, 0.6, 0, 19.7, 0, '#6b7480', 24);
    cyl(g, 4.4, 4.4, 6.2, 0, 20.3, 0, rec.wall, 28);
    cyl(g, 4.45, 4.45, 0.5, 0, 22.5, 0, rec.accent, 28, { noCast: true });
    const roof = new T.Mesh(new T.ConeGeometry(4.7, 3, 28), M('#7d8794', { flat: true })); roof.position.y = 26.5 + 1.5 - 1.5 + 0.0; roof.position.y = 28; roof.castShadow = true; g.add(roof);
    cyl(g, 0.12, 0.12, 2, 0, 29, 0, '#555', 8);
    box(g, 0.25, 22, 0.25, 4.9, 0, 0, '#6b7480');
    // v7: the sign wraps the tank (it used to be a flat plate that cut through the curved wall)
    signCurved(g, rec, 7.2, 4.4, 24.6, 0.08);
    const ring2 = cyl(g, 5.2, 5.2, 0.2, 0, 19.5, 0, '#777f8a', 28, { noCast: true });
  };

  S.construction = function (g, rec, rand) {
    const { w, d } = rec;
    box(g, w, 0.25, d, 0, -0.2, 0, '#b79a72', { noCast: true });
    const concrete = M('#b9b6ae', { rough: 0.95 });
    // concrete frame under construction (4 x 3 columns, 3 levels, top level partial)
    const fx = -w * 0.22, fz = -d * 0.12; const cw = 7, cdp = 7;
    for (let lvl = 0; lvl < 3; lvl++) {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) box(g, 0.7, 4.2, 0.7, fx + i * cw / 1.5 - 4.5, lvl * 4.2, fz + j * cdp / 1.5 - 4, concrete);
      const spanX = 3 * cw / 1.5 + 1.4, spanZ = 2 * cdp / 1.5 + 1.4;
      if (lvl < 2) box(g, spanX, 0.45, spanZ, fx + 1.5 * cw / 1.5 - 4.5, (lvl + 1) * 4.2 - 0.1, fz + cdp / 1.5 - 4, concrete);
      else box(g, spanX * 0.55, 0.45, spanZ, fx - 4.5 + spanX * 0.28 - 0.5, 3 * 4.2 - 0.1, fz + cdp / 1.5 - 4, concrete);
    }
    for (let k = 0; k < 6; k++) box(g, 0.08, 3, 0.08, fx - 4.5 + k * 1.1, 12.6, fz - 4 + k * 0.1, '#7b6a58', { noCast: true });
    // tower crane
    const cx = w * 0.3, cz = -d * 0.15, yel = M('#fbbf24', { rough: 0.55 });
    box(g, 1.3, 24, 1.3, cx, 0, cz, yel);
    for (let y = 1; y < 24; y += 3) box(g, 1.34, 0.18, 1.34, cx, y, cz, '#6b6240', { noCast: true });
    box(g, 2.2, 2, 2.2, cx, 24, cz, '#e8edf2'); // cab
    box(g, 26, 0.9, 0.9, cx - 6, 26, cz, yel); // jib
    box(g, 7, 0.9, 0.9, cx + 7.5, 26, cz, yel);
    box(g, 2.4, 2.4, 2.4, cx + 10.5, 24.2, cz, '#8b8f97');
    box(g, 0.08, 10, 0.08, cx - 14, 16, cz, '#222', { noCast: true });
    box(g, 0.8, 0.8, 0.8, cx - 14, 15.4, cz, '#e85d2a');
    box(g, 0.2, 5, 0.2, cx, 26.4, cz, yel).rotation.z = 0;
    // site trailer, piles, dumpster, fence
    box(g, 6, 2.6, 2.6, -w * 0.38, 0, d * 0.28, '#f4f4f6'); box(g, 6.2, 0.2, 2.8, -w * 0.38, 2.6, d * 0.28, '#9aa0a8');
    for (let i = 0; i < 3; i++) { const p = new T.Mesh(new T.ConeGeometry(2.2 + i * 0.4, 2.2 + i * 0.4, 12), M(['#a08a6a', '#8e9096', '#b59d7a'][i], { flat: true })); p.position.set(w * 0.05 + i * 4, 1.1, d * 0.3); p.castShadow = true; g.add(p); }
    box(g, 4, 1.6, 2, w * 0.3, 0, d * 0.32, '#d97706');
    const hz = new T.MeshStandardMaterial({ map: V.stripeTex('#fde047', '#1f2937'), roughness: 0.8 }); hz.map = hz.map.clone(); hz.map.repeat.set(10, 1); hz.map.needsUpdate = true;
    const fm = M('#f97316', { opacity: 0.85, rough: 0.8 });
    for (const [fw, fd, fx2, fz2] of [[w - 1, 0.1, 0, d / 2 - 0.4], [w - 1, 0.1, 0, -d / 2 + 0.4], [0.1, d - 1, w / 2 - 0.4, 0], [0.1, d - 1, -w / 2 + 0.4, 0]]) {
      box(g, fw, 1.3, fd, fx2, 0.2, fz2, fm, { noCast: true });
    }
    box(g, w - 1, 0.5, 0.14, 0, 0.35, d / 2 - 0.34, hz, { noCast: true });
    signPlate(g, rec, 10, -w * 0.2, 2.9, d / 2 - 0.3);
  };

  // ---- empty lot (status 'empty'): tidy grass with a gravel patch and a low curb. No label, no picking, no sign. --------------
  /** Same frame as a building (centred on its lot, rotated by its facing) so it drops into the slot the building left. */
  V.buildEmptyLot = function (rec) {
    const group = new T.Group(); group.name = 'empty-' + rec.id;
    group.userData = { id: rec.id, emptyLot: true };
    group.position.set(rec.x, 0, rec.z); group.rotation.y = ROT[rec.facing || 'S'];
    const w = rec.w + (rec.style === 'house' ? 5 : 2.8), d = rec.d + (rec.style === 'house' ? 5 : 2.8), cx = rec.style === 'house' ? 2 : 0;
    box(group, w, 0.2, d, cx, 0, 0, '#9fc77f', { noCast: true });                          // mown grass
    box(group, w * 0.42, 0.22, d * 0.36, cx - w * 0.16, 0, d * 0.12, '#b8a689', { noCast: true }); // gravel where the building stood
    const curb = M('#cfcac0', { rough: 0.9 }), ch = 0.38, t = 0.4;
    box(group, w, ch, t, cx, 0, d / 2 - t / 2, curb, { noCast: true });
    box(group, w, ch, t, cx, 0, -d / 2 + t / 2, curb, { noCast: true });
    box(group, t, ch, d - 2 * t, cx + w / 2 - t / 2, 0, 0, curb, { noCast: true });
    box(group, t, ch, d - 2 * t, cx - w / 2 + t / 2, 0, 0, curb, { noCast: true });
    group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
    group.updateMatrixWorld(true);
    return group;
  };
  /** Admin-only marker on an empty lot: a small "LOT AVAILABLE" board on a post (never in the public town). */
  V.buildLotMarker = function (rec) {
    const g = new T.Group(); g.name = 'lot-marker-' + rec.id; g.userData.noExport = true;
    g.position.set(rec.x, 0, rec.z); g.rotation.y = ROT[rec.facing || 'S'];
    const post = M('#6b7280'); box(g, 0.25, 3.2, 0.25, -1.6, 0, rec.d / 2 - 1, post); box(g, 0.25, 3.2, 0.25, 1.6, 0, rec.d / 2 - 1, post);
    signPlate(g, { accent: '#d946ef', sign: 'LOT AVAILABLE' }, 4.4, 0, 3.0, rec.d / 2 - 0.85, 'LOT AVAILABLE');
    g.updateMatrixWorld(true); return g;
  };

  // ---- public ----------------------------------------------------------------------------------------
  const PAD = { house: '#a6d684', playground: '#9ccf7a', school: '#cfcabb', construction: '#b79a72', watertower: '#b9c9a3' };
  V.buildBuilding = function (rec) {
    const rand = V.rng(rec.id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
    const swap = rec.facing === 'E' || rec.facing === 'W';
    rec._fw = rec.w; rec._fd = rec.d;
    const group = new T.Group();
    group.name = rec.id;
    group.userData = { id: rec.id, name: rec.name, type: rec.type, style: rec.style, facing: rec.facing };
    group.position.set(rec.x, 0, rec.z);
    group.rotation.y = ROT[rec.facing || 'S'];
    const inner = new T.Group(); inner.name = rec.id + '-mass'; inner.position.y = 0.2; group.add(inner);
    const padColor = PAD[rec.style] || (rec.type === 'residential' && rec.style === 'house' ? PAD.house : '#d9d6cd');
    if (rec.style === 'house') {
      const pad = box(group, rec._fw + 5, 0.2, rec._fd + 5, 2, 0, 0, padColor, { noCast: true }); pad.userData.pad = true;
    } else if (rec.style === 'watertower') {
      const pad = cyl(group, 7, 7, 0.2, 0, 0, 0, padColor, 28, { noCast: true }); pad.userData.pad = true;
    } else if (rec.style !== 'construction') {
      addPad(group, rec, padColor, rec.strip ? 0.0 : 1.4);
    }
    (S[rec.style] || S.shop)(inner, rec, rand);
    // shadows + pickability
    group.traverse((o) => { if (o.isMesh) { o.userData.buildingId = rec.id; if (o.userData.isSign) { o.castShadow = false; } } });
    group.updateMatrixWorld(true);
    const bb = new T.Box3().setFromObject(group);
    rec._bbox = { min: bb.min.toArray(), max: bb.max.toArray() };
    return group;
  };
})();
