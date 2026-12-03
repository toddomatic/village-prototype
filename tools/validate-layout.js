global.window = global; require(require('path').join(__dirname, '..', 'js', 'layout.js'));
const L = window.Village.layout; let bad = 0;
const rects = [...L.BUILDINGS.map(b => ({ id: b.id, r: L.rectOf(b) })), ...L.LOTS.map(l => ({ id: l.id, r: L.lotRect(l) }))];
for (const o of rects) {
  const r = o.r;
  if (r.minX < L.BOUNDS.minX - .01 || r.maxX > L.BOUNDS.maxX + .01 || r.minZ < L.BOUNDS.minZ - .01 || r.maxZ > L.BOUNDS.maxZ + .01) { console.log('OUT OF BOUNDS', o.id); bad++; }
  const c = L.rectClearance(r); if (c < 1.5) { console.log('ROAD CLEARANCE', o.id, c.toFixed(2)); bad++; }
}
for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
  const a = rects[i].r, b = rects[j].r;
  if (a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ) { console.log('OVERLAP', rects[i].id, rects[j].id); bad++; }
}
console.log('issues', bad, 'buildings', L.BUILDINGS.length);
