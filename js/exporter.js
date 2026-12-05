/* exporter.js — builds a clean "guide" scene and writes it as .glb with GLTFExporter.
 * Instanced scatter is expanded into real nodes (tree_001, car_014, ...) so Houdini's glTF import sees plain meshes.
 * Tiled window textures are swapped for flat colours; sign plates keep their canvas textures. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;

  const matCache = new Map();
  function exportMat(m, instColor) {
    if (Array.isArray(m)) return m.map((x) => exportMat(x));
    const textured = m.map && !(m.userData && m.userData.keepMap);
    const base = textured ? (m.userData.base || '#cccccc') : null;
    const key = (textured ? 'tex|' + base : m.uuid) + '|' + (instColor || '');
    if (matCache.has(key)) return matCache.get(key);
    let out = m;
    if (textured || instColor) {
      out = new T.MeshStandardMaterial({ color: instColor || base, roughness: m.roughness ?? 0.85, metalness: m.metalness ?? 0 });
      out.name = (instColor || base).replace('#', 'c_');
    } else if (!m.name) m.name = (m.color ? 'm_' + m.color.getHexString() : 'mat');
    matCache.set(key, out); return out;
  }

  function convert(obj, counters) {
    if (obj.userData && obj.userData.noExport) return null;
    if (obj.isInstancedMesh) {
      const g = new T.Group(); g.name = obj.name;
      const m4 = new T.Matrix4(), c = new T.Color();
      const base = obj.name.replace(/^(tree|cars|lamp)-?/, '$1').split('-')[0];
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m4);
        let hex = null; if (obj.instanceColor) { obj.getColorAt(i, c); hex = '#' + c.getHexString(); }
        const mesh = new T.Mesh(obj.geometry, exportMat(obj.material, hex));
        m4.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.name = obj.name + '_' + String(i + 1).padStart(3, '0');
        g.add(mesh);
      }
      return g;
    }
    if (obj.isMesh) {
      const mesh = new T.Mesh(obj.geometry, exportMat(obj.material));
      mesh.position.copy(obj.position); mesh.quaternion.copy(obj.quaternion); mesh.scale.copy(obj.scale);
      mesh.name = obj.name || (obj.userData.isSign ? 'sign' : 'mesh'); mesh.userData = obj.userData.isSign ? { sign: true } : {};
      return mesh;
    }
    if (obj.isGroup || obj.isObject3D) {
      if (obj.isLight || obj.isCamera || obj.isLineSegments || obj.isLine) return null;
      const g = new T.Group(); g.name = obj.name;
      g.position.copy(obj.position); g.quaternion.copy(obj.quaternion); g.scale.copy(obj.scale);
      if (obj.userData && obj.userData.id) g.userData = { id: obj.userData.id, name: obj.userData.name, category: obj.userData.type, style: obj.userData.style };
      for (const ch of obj.children) { const c = convert(ch, counters); if (c) g.add(c); }
      return g;
    }
    return null;
  }

  V.exportGLB = async function (root) {
    if (!window.GLTFExporter) window.GLTFExporter = (await import('three/addons/exporters/GLTFExporter.js')).GLTFExporter; // loaded on demand (admin only)
    matCache.clear();
    const out = convert(root, {});
    out.name = 'village_layout';
    out.userData = { units: 'metres', up: 'Y', note: 'Generic village blockout guide. +X east, +Z south, roundabout at origin.' };
    out.updateMatrixWorld(true);
    return new Promise((resolve, reject) => {
      new window.GLTFExporter().parse(out, (buf) => resolve(buf), (err) => reject(err), { binary: true, onlyVisible: true, maxTextureSize: 1024 });
    });
  };
})();
