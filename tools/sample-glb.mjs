// sample-glb.mjs — writes a tiny valid glTF 2.0 binary box (base at y=0, centred on x/z, metres) for tests and as a template.
//   node tools/sample-glb.mjs out.glb [w h d] [yOffset]
import fs from 'fs';
export function boxGlb(w = 10, h = 6, d = 8, y0 = 0) {
  const x = w / 2, z = d / 2, y1 = y0 + h;
  const faces = [ // [normal, 4 corners]
    [[0, 0, 1], [[-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]]], [[0, 0, -1], [[x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z]]],
    [[1, 0, 0], [[x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z]]], [[-1, 0, 0], [[-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z]]],
    [[0, 1, 0], [[-x, y1, z], [x, y1, z], [x, y1, -z], [-x, y1, -z]]], [[0, -1, 0], [[-x, y0, -z], [x, y0, -z], [x, y0, z], [-x, y0, z]]]];
  const pos = [], nor = [], idx = [];
  faces.forEach(([n, c], f) => { c.forEach((p) => { pos.push(...p); nor.push(...n); }); const b = f * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3); });
  const P = Buffer.from(new Float32Array(pos).buffer), N = Buffer.from(new Float32Array(nor).buffer), I = Buffer.from(new Uint16Array(idx).buffer);
  const bin = Buffer.concat([P, N, I, Buffer.alloc((4 - (P.length + N.length + I.length) % 4) % 4)]);
  const json = { asset: { version: '2.0', generator: 'village sample-glb' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'sample-box' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.85, 0.55, 0.95, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: P.length, target: 34962 }, { buffer: 0, byteOffset: P.length, byteLength: N.length, target: 34962 }, { buffer: 0, byteOffset: P.length + N.length, byteLength: I.length, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-x, y0, -z], max: [x, y1, z] }, { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' }, { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' }] };
  let J = Buffer.from(JSON.stringify(json)); J = Buffer.concat([J, Buffer.alloc((4 - J.length % 4) % 4, 0x20)]);
  const total = 12 + 8 + J.length + 8 + bin.length, out = Buffer.alloc(total);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(J.length, 12); out.writeUInt32LE(0x4E4F534A, 16); J.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + J.length); out.writeUInt32LE(0x004E4942, 24 + J.length); bin.copy(out, 28 + J.length);
  return out;
}
if (process.argv[1] && process.argv[1].endsWith('sample-glb.mjs') && process.argv[2]) {
  const [w, h, d, y] = process.argv.slice(3).map(Number);
  fs.writeFileSync(process.argv[2], boxGlb(w || 10, h || 6, d || 8, y || 0)); console.log('wrote', process.argv[2]);
}
