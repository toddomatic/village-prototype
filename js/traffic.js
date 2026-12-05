/* traffic.js — cheap, deterministic "who goes first" for the living town (v8). Pure logic, no three.js.
 *
 * Why: in v7 every car (and walker) followed its own road polyline and never looked at anyone else, so cars drove through
 * the car in front, through crossing traffic, and walkers walked through each other.
 *
 * How (all O(agents) per step; the geometry work happens once at start-up, with a spatial hash):
 *  1. Lanes. Every agent travels along a lane = a road polyline + a fixed sideways offset (cars: ±23 % of the road width,
 *     so opposite directions never share space; walkers: a sidewalk offset ± a small per-direction shift).
 *  2. Following. Agents in a lane are kept in order; each may move no further than "leader − (length + gap)". Speed eases
 *     toward the free-flow speed, and brakes early enough to stop before that limit (v² / 2a).
 *  3. Junction zones. Lane sample points that lie within D of a lane of a DIFFERENT road are "contested". Contested points
 *     are grouped (union-find over a spatial hash) into zones. An agent whose centre is outside every zone range can never
 *     touch an agent of another road (D is bigger than the two footprints put together), so the only rule needed is:
 *     a zone is used by one road at a time. An agent claims the zone just before it reaches it, or stops at the edge
 *     (stop-and-go yield). Fair: whoever has waited longest goes next, and a road that keeps the zone for a while is made to
 *     let the waiting road through. An agent also does not enter a zone unless there is room for it on the far side
 *     ("don't block the box").
 *  4. Open road ends: an agent wraps to the start only when there is room and the zone at the start is free.
 *  5. Safety net: an agent stuck for a very long time is put back on a free spot of its lane (never seen in the tests).
 */
(function () {
  const V = (window.Village = window.Village || {});
  const mod = (a, n) => ((a % n) + n) % n;

  /**
   * opts: { lanes:[{road, len, closed, at(p,out)->{x,z}}], D, len, gap, accel, brake, rand, vMax }
   *  len = agent body length (m) along the lane, gap = extra clear distance kept to the leader.
   */
  V.createTraffic = function (opts) {
    const D = opts.D, L = opts.len, GAP = opts.gap, ACC = opts.accel || 3, BRK = opts.brake || 7, rand = opts.rand || Math.random;
    const SAMPLE = opts.sample || 0.75, STALL = opts.stall || 30;
    const lanes = opts.lanes.map((l, i) => ({ id: i, road: l.road, len: l.len, closed: !!l.closed, at: l.at, agents: [], entries: [], n: 0 }));
    let worst = null, simT = 0, resets = 0, claimsGranted = 0, waitsStarted = 0, maxStall = 0;

    // ---- junction zones (once) ----------------------------------------------------------------------------------------
    const pts = lanes.map((l) => {
      const n = Math.max(2, Math.ceil(l.len / SAMPLE)), out = [], o = {};
      for (let i = 0; i < n + (l.closed ? 0 : 1); i++) { const p = l.closed ? (i / n) * l.len : Math.min(l.len, (i / n) * l.len); l.at(p, o); out.push([o.x, o.z, p]); }
      return out;
    });
    // on a curve the inner lane is shorter than the road's centre line: spacing along the lane is stretched to match
    lanes.forEach((l, li) => { const arr = pts[li]; let mn = 1; const n = arr.length; for (let i = 0; i < n - (l.closed ? 0 : 1); i++) { const a = arr[i], b = arr[(i + 1) % n]; const h = l.closed ? l.len / n : b[2] - a[2]; if (h > 1e-6) mn = Math.min(mn, Math.hypot(b[0] - a[0], b[1] - a[1]) / h); } l.k = 1 / Math.max(0.35, mn); });
    const cell = D, key = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell), grid = new Map();
    pts.forEach((arr, li) => arr.forEach((q, i) => { const k = key(q[0], q[1]); (grid.get(k) || grid.set(k, []).get(k)).push([li, i]); }));
    const near = (x, z, f) => { const cx = Math.floor(x / cell), cz = Math.floor(z / cell); for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const c = grid.get((cx + dx) + ',' + (cz + dz)); if (c) for (const e of c) f(e[0], e[1]); } };
    const flagged = pts.map((arr) => new Uint8Array(arr.length));
    pts.forEach((arr, li) => arr.forEach((q, i) => near(q[0], q[1], (lj, j) => { if (lanes[lj].road !== lanes[li].road && Math.hypot(pts[lj][j][0] - q[0], pts[lj][j][1] - q[1]) < D) flagged[li][i] = 1; })));
    const id0 = []; let nid = 0; pts.forEach((arr, li) => { id0[li] = []; arr.forEach((q, i) => { id0[li][i] = flagged[li][i] ? nid++ : -1; }); });
    const par = Array.from({ length: nid }, (_, i) => i), find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    pts.forEach((arr, li) => arr.forEach((q, i) => { if (id0[li][i] < 0) return; near(q[0], q[1], (lj, j) => { if (id0[lj][j] >= 0 && Math.hypot(pts[lj][j][0] - q[0], pts[lj][j][1] - q[1]) < D * 1.05) par[find(id0[li][i])] = find(id0[lj][j]); }); }));
    const zones = new Map();
    pts.forEach((arr, li) => {
      const l = lanes[li], byZ = new Map();
      arr.forEach((q, i) => { if (id0[li][i] >= 0) { const z = find(id0[li][i]); (byZ.get(z) || byZ.set(z, []).get(z)).push(i); } });
      for (const [zid, idx] of byZ) {
        let zone = zones.get(zid); if (!zone) zones.set(zid, zone = { id: zid, claims: new Map(), wait: new Map(), n: 0 });
        let lo, span; const pad = SAMPLE * 1.5;
        if (!l.closed) { lo = pts[li][idx[0]][2] - pad; span = pts[li][idx[idx.length - 1]][2] - pts[li][idx[0]][2] + 2 * pad; }
        else { // smallest arc that covers all the flagged samples (cut at the biggest gap)
          const n = arr.length; let best = -1, bg = -1;
          for (let k = 0; k < idx.length; k++) { const g = mod(idx[(k + 1) % idx.length] - idx[k], n) || n; if (g > bg) { bg = g; best = k; } }
          const startI = idx[(best + 1) % idx.length]; lo = (startI / n) * l.len - pad; span = ((n - bg) / n) * l.len + 2 * pad; if (idx.length === 1) span = 2 * pad;
        }
        l.entries.push({ zone, lo, span });
      }
      l.entries.sort((a, b) => a.lo - b.lo);
    });
    const zoneList = [...zones.values()];

    // ---- helpers ---------------------------------------------------------------------------------------------------------
    const rel = (l, from, to) => (l.closed ? mod(to - from, l.len) : to - from);          // distance ahead along the lane
    const inside = (l, e, p) => { const r = rel(l, e.lo, p); return r >= 0 && r <= e.span; };
    function release(a) { for (const [zone] of a.claims) { const e = a.lane.entries.find((x) => x.zone === zone); if (!e || !inside(a.lane, e, a.p)) { dropClaim(a, zone); } } }
    function dropClaim(a, zone) { a.claims.delete(zone); const r = a.lane.road, c = (zone.claims.get(r) || 0) - 1; if (c > 0) zone.claims.set(r, c); else zone.claims.delete(r); }
    function addClaim(a, zone) { a.claims.set(zone, 1); const r = a.lane.road; zone.claims.set(r, (zone.claims.get(r) || 0) + 1); zone.wait.delete(r); claimsGranted++; }
    function canClaim(a, e, roomNeeded) {
      const z = e.zone, r = a.lane.road;
      for (const [o] of z.claims) if (o !== r) { askWait(z, r); return false; }
      let others = Infinity; for (const [o, w] of z.wait) if (o !== r && simT - w.last < 1 && w.t < others) others = w.t;   // (a wait nobody renewed this second is stale)
      if (others < Infinity) {
        const mine = z.wait.get(r);
        if (z.claims.size && simT - others > 3.5) { askWait(z, r); return false; }          // we have had it long enough: let the waiting road through
        if (!z.claims.size && (!mine || mine.t > others)) { askWait(z, r); return false; }   // free: whoever waited longest goes first
      }
      if (roomNeeded && !roomNeeded()) { askWait(z, r); return false; }
      return true;
    }
    function askWait(z, r) { const w = z.wait.get(r); if (w) w.last = simT; else { z.wait.set(r, { t: simT, last: simT }); waitsStarted++; } }
    const clearSpot = (l, p, except, margin) => { for (const o of l.agents) { if (o === except) continue; const d = l.closed ? Math.min(mod(o.p - p, l.len), mod(p - o.p, l.len)) : Math.abs(o.p - p); if (d < (L + GAP) * l.k + margin) return false; } return true; };
    const clearOfZones = (l, p, m) => { for (const e of l.entries) { const r = rel(l, e.lo - m, p); if (r >= 0 && r <= e.span + 2 * m) return false; } return true; };
    function spawnP(a, tries) {
      const l = a.lane;
      for (let t = 0; t < tries; t++) { const p = rand() * l.len; if (clearOfZones(l, p, L + 1) && clearSpot(l, p, a, 3)) return p; }
      return -1;
    }

    /** an agent that drove off the end of an open road comes back at the start only if there is room and the zone there is free */
    function tryWrap(a, l, npw, S) {
      let first = Infinity; for (const o of l.agents) if (o !== a && !o.parked && o.p < first) first = o.p;
      if (first < S + 1) return false;
      for (const e of l.entries) if (inside(l, e, npw) && !a.claims.has(e.zone) && !canClaim(a, e, null)) return false;
      for (const e of l.entries) if (inside(l, e, npw) && !a.claims.has(e.zone)) addClaim(a, e.zone);
      a.p = npw; release(a); a.v = Math.min(a.v, 6); a.stall = 0; return true;
    }

    return {
      lanes, zones: zoneList,
      /** add an agent to a lane at progress p (random free spot when p is omitted); returns the agent, or null if no room */
      add(laneIdx, vFree, p) {
        const a = { lane: lanes[laneIdx], p: 0, v: 0, vFree, claims: new Map(), stall: 0, id: -1, user: null };
        const q = p != null ? p : spawnP(a, 80); if (q < 0) return null; a.p = q;
        a.lane.agents.push(a); return a;
      },
      step(dt) {
        simT += dt;
        for (const l of lanes) {
          const arr = l.agents, n = arr.length; if (!n) continue;
          for (let i = 1; i < n; i++) { const x = arr[i]; let j = i - 1; while (j >= 0 && arr[j].p > x.p) { arr[j + 1] = arr[j]; j--; } arr[j + 1] = x; }
          for (let k = n - 1; k >= 0; k--) {
            const a = arr[k];
            if (a.parked) { if (tryWrap(a, l, 0, (L + GAP) * l.k)) a.parked = false; continue; }
            let dMax = 1e9, leader = null, dl = 0;
            if (l.closed) { if (n > 1) { leader = arr[(k + 1) % n]; dl = mod(leader.p - a.p, l.len) || l.len; } } else if (k + 1 < n) { leader = arr[k + 1]; dl = leader.p - a.p; }
            const S = (L + GAP) * l.k;
            if (leader) dMax = Math.max(0, dl - S);
            const look = a.v * a.v / (2 * (BRK * 0.85)) + a.v * dt * 2 + 1.2;
            for (const e of l.entries) {
              if (a.claims.has(e.zone)) continue;
              if (inside(l, e, a.p)) { addClaim(a, e.zone); continue; }
              const dist = rel(l, e.lo, a.p) >= 0 && !l.closed ? -1 : (l.closed ? rel(l, a.p, e.lo) : e.lo - a.p);
              if (dist < 0 || dist > look) continue;
              const room = () => { if (!leader) return true; const toExit = rel(l, a.p, e.lo) + e.span; return dl >= toExit + S + 0.5; };
              if (canClaim(a, e, room)) addClaim(a, e.zone); else dMax = Math.min(dMax, Math.max(0, dist - 0.3));
            }
            const vT = Math.min(a.vFree, Math.sqrt(2 * BRK * dMax));
            a.v += Math.max(-BRK * dt, Math.min(ACC * dt, vT - a.v)); if (a.v < 0) a.v = 0;
            let mv = Math.min(a.v * dt, dMax); if (mv < a.v * dt) a.v = mv / dt;
            let np = a.p + mv;
            if (!l.closed && np >= l.len) { if (tryWrap(a, l, np - l.len, S)) continue; np = l.len; a.v = 0; a.parked = true; for (const [z] of [...a.claims]) dropClaim(a, z); a.p = np; continue; }
            if (l.closed) np = mod(np, l.len);
            a.p = np; release(a);
            if (a.v < 0.05) { a.stall += dt; if (a.stall > maxStall) { maxStall = a.stall; worst = { lane: a.lane.id, road: a.lane.road, p: +a.p.toFixed(1), len: +a.lane.len.toFixed(1), claims: [...a.claims.keys()].map((z) => z.id), t: +simT.toFixed(1) }; } } else a.stall = 0;
            if (a.stall > STALL) { // safety net: back onto a free spot
              for (const [z] of [...a.claims]) dropClaim(a, z);
              const q = spawnP(a, 60); if (q >= 0) { a.p = q; a.v = 0; a.stall = 0; resets++; if (a.user) a.user.jump = true; }
            }
          }
        }
      },
      stats: () => ({ time: simT, zones: zoneList.length, agents: lanes.reduce((s, l) => s + l.agents.length, 0), resets, claims: claimsGranted, waits: waitsStarted, maxStall, worst }),
      time: () => simT,
    };
  };
})();
