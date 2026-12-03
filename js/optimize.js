/* optimize.js — turns the authoring scene graph (hundreds of small meshes, built by buildings.js / world.js) into a
 * small set of merged, static render meshes. The authoring graph is left untouched (it is what the .glb export and the
 * layout metadata read); only the merged copy is rendered.
 *
 *  - Meshes are bucketed by material + shadow flags and their geometry is baked to world space (one draw call each).
 *  - Plain colour-only MeshStandardMaterials collapse into ONE shared vertex-coloured material per (roughness, metalness,
 *    flat-shading) combination: the colour is baked into a `color` vertex attribute. ~290 materials -> a handful.
 *  - Matte materials (roughness >= 0.6, no metal) render with MeshLambertMaterial: the same diffuse lighting as
 *    MeshStandardMaterial, minus the GGX specular work that is invisible on matte blockout surfaces.
 *  - Textured (windows, awnings), emissive, transparent, DoubleSide, non-Mesh and InstancedMesh objects are not
 *    colour-merged: textured/emissive ones are merged per material, the rest get render copies sharing geometry/materials.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;

  /** Returns a non-indexed copy of `geo` restricted to [start, start+count) of its index (or position) range. */
  function slice(geo, start, count) {
    const idx = geo.index, out = {};
    for (const name of ['position', 'normal', 'uv']) {
      const a = geo.attributes[name]; if (!a) continue;
      const arr = new Float32Array(count * a.itemSize);
      for (let i = 0; i < count; i++) {
        const v = idx ? idx.getX(start + i) : start + i;
        for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.array[v * a.itemSize + k];
      }
      out[name] = arr;
    }
    return out;
  }

  class Bucket {
    constructor(material, cast, receive, vcol) {
      this.material = material; this.cast = cast; this.receive = receive; this.vcol = vcol;
      this.pos = []; this.nor = []; this.uv = []; this.col = []; this.hasUV = !!material.map; this.verts = 0;
    }
    add(data, matrix, normalMatrix, color, flip) {
      const n = data.position.length / 3, p = data.position, nr = data.normal, uv = data.uv;
      const v = new T.Vector3(), q = new T.Vector3();
      const order = flip ? [0, 2, 1] : [0, 1, 2]; // a mirrored transform reverses winding; restore it
      for (let t = 0; t + 2 < n; t += 3) {
        for (const o of order) {
          const i = t + o;
          v.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).applyMatrix4(matrix); this.pos.push(v.x, v.y, v.z);
          if (nr) q.set(nr[i * 3], nr[i * 3 + 1], nr[i * 3 + 2]).applyMatrix3(normalMatrix).normalize(); else q.set(0, 1, 0);
          this.nor.push(q.x, q.y, q.z);
          if (this.hasUV) this.uv.push(uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0);
          if (this.vcol) this.col.push(color.r, color.g, color.b);
        }
      }
      this.verts += n;
    }
    build(name) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
      if (this.hasUV) g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
      if (this.vcol) g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new T.Mesh(g, this.material); m.name = name; m.castShadow = this.cast; m.receiveShadow = this.receive;
      m.matrixAutoUpdate = false; m.userData.merged = true;
      return m;
    }
  }

  const shared = new Map();
  /** Shared vertex-coloured material for colour-only materials with the same shading parameters. */
  function sharedMat(m, cheap) {
    const lambert = cheap && m.roughness >= 0.6 && m.metalness === 0;
    const key = (lambert ? 'L' : 'S') + '|' + m.roughness + '|' + m.metalness + '|' + (m.flatShading ? 1 : 0);
    if (shared.has(key)) return shared.get(key);
    const mat = lambert ? new T.MeshLambertMaterial({ vertexColors: true, flatShading: !!m.flatShading })
      : new T.MeshStandardMaterial({ vertexColors: true, roughness: m.roughness, metalness: m.metalness, flatShading: !!m.flatShading });
    mat.name = 'merged-' + key; shared.set(key, mat); return mat;
  }
  const lambertCache = new Map();
  const matte = (m) => m.isMeshStandardMaterial && m.roughness >= 0.6 && m.metalness === 0 && !m.normalMap && !m.alphaMap && !m.aoMap;
  /** Lambert twin of a matte MeshStandardMaterial (same colour/map/emissive/flat-shading/transparency). */
  function cheapMat(m, cheap) {
    if (Array.isArray(m)) return m.map((x) => cheapMat(x, cheap));
    if (!cheap || !matte(m)) return m;
    if (lambertCache.has(m)) return lambertCache.get(m);
    const l = new T.MeshLambertMaterial({
      color: m.color, map: m.map, emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, flatShading: m.flatShading,
      transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors,
    });
    l.userData = m.userData; lambertCache.set(m, l); return l;
  }

  const plain = (m) => m.isMeshStandardMaterial && !m.map && !m.normalMap && !m.alphaMap && !m.transparent && !m.alphaTest &&
    m.side === T.FrontSide && m.emissiveIntensity === 0 && !m.vertexColors;
  const mergeable = (m) => m.isMeshStandardMaterial && !m.transparent && !m.alphaTest && m.side === T.FrontSide && !m.vertexColors;

  /**
   * @param {THREE.Object3D[]} sources  authoring objects (left untouched)
   * @param {{cheap?:boolean}} opts      cheap: Lambert for matte materials
   * @returns {{group:THREE.Group, stats:object}}
   */
  V.optimize = function (sources, opts) {
    opts = opts || {}; const cheap = opts.cheap !== false;
    const out = new T.Group(); out.name = 'render';
    const buckets = new Map(); const loose = [];
    const mw = new T.Matrix4(), nm = new T.Matrix3(), col = new T.Color();
    let srcMeshes = 0;

    function addMesh(mesh) {
      srcMeshes++;
      const geo = mesh.geometry, mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mesh.updateWorldMatrix(true, false); mw.copy(mesh.matrixWorld); nm.getNormalMatrix(mw); const flip = mw.determinant() < 0;
      const groups = Array.isArray(mesh.material) ? geo.groups : [{ start: 0, count: geo.index ? geo.index.count : geo.attributes.position.count, materialIndex: 0 }];
      for (const grp of groups) {
        const m = mats[grp.materialIndex]; if (!m) continue;
        const cast = mesh.castShadow, recv = mesh.receiveShadow;
        let key, rmat, vcol = false;
        if (plain(m)) { rmat = sharedMat(m, cheap); key = rmat.uuid + '|' + cast + recv; vcol = true; }
        else if (mergeable(m) && m.map) { rmat = cheapMat(m, cheap); key = rmat.uuid + '|' + cast + recv; }
        else { // emissive/untextured-but-glowy: merge per material, colour stays in the material
          if (!mergeable(m)) continue; rmat = m; key = m.uuid + '|' + cast + recv;
        }
        let b = buckets.get(key); if (!b) { b = new Bucket(rmat, cast, recv, vcol); buckets.set(key, b); }
        const data = slice(geo, grp.start, grp.count);
        b.add(data, mw, nm, vcol ? col.copy(m.color) : null, flip);
      }
    }

    function walk(o) {
      if (!o.visible) return;
      if (o.isInstancedMesh || o.isLine || o.isPoints || o.isLight) { loose.push(o); return; }
      if (o.isMesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.every(mergeable)) { addMesh(o); return; }
        loose.push(o); return;
      }
      o.children.forEach(walk);
    }
    sources.forEach(walk);

    let i = 0;
    for (const b of buckets.values()) out.add(b.build((b.vcol ? 'colour-' : 'tex-') + (i++)));
    // Objects that cannot be merged (signs, instanced scatter, lines, basic-material planes) get lightweight render
    // copies with their world transform baked in, sharing geometry/materials/instance buffers with the authoring graph.
    const instanced = [];
    for (const o of loose) {
      o.updateWorldMatrix(true, false);
      let c;
      if (o.isInstancedMesh) {
        c = new T.InstancedMesh(o.geometry, cheapMat(o.material, cheap), o.count);
        c.instanceMatrix = o.instanceMatrix; c.instanceColor = o.instanceColor; c.frustumCulled = false; instanced.push(c);
      } else {
        c = o.clone(false); if (o.isMesh) c.material = cheapMat(o.material, cheap);
      }
      c.name = o.name; c.castShadow = o.castShadow; c.receiveShadow = o.receiveShadow; c.renderOrder = o.renderOrder;
      c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.matrixWorld.copy(o.matrixWorld);
      c.userData = Object.assign({}, o.userData, { source: true });
      out.add(c);
    }
    out.updateMatrixWorld(true);
    const stats = { sourceMeshes: srcMeshes, mergedMeshes: buckets.size, looseObjects: loose.length, sharedColourMaterials: shared.size };
    return { group: out, instanced, stats };
  };
})();
