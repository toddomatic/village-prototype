/* course.js — the town as ONE course: every Active building is a module.
 *
 * - Modules complete when their training content says so (postMessage, see below) or with the card's "Mark complete"
 *   button while the content is still a placeholder.
 * - The admin picks the required modules, the rule (all, or N of them), an optional mastery score and the learning path
 *   (free roam, or an order / prerequisites). Coming-soon buildings are never modules and never count.
 * - State is saved compactly (SCORM suspend_data, or localStorage when there is no LMS) so learners pick up where they left off.
 *
 * Content -> town:   window.parent.postMessage({ type: 'village:module-complete', id: 'pizza', score: 85, passed: true }, '*')
 *                    score is 0–100 (or send scaled: 0–1); both are optional, and so is passed.
 *                    (or window.opener.postMessage(...) from a new tab). The origin must match the scenario's URL.
 * Events:            window 'village:module-complete' and 'village:course-complete' (CustomEvent detail), VillageHooks.onModule / onCourse.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const PREFIX = 'V7';

  V.createCourse = function ({ scene, recs, cfg, progress, lms, wake, quests }) {
    cfg = cfg || V.townConfig.data;
    const C = cfg.course, L = V.layout;
    const allIds = L.ALL_IDS;                                   // stable order, used for the compact save format
    const isModule = (id) => !!recs[id] && recs[id].status === 'active';
    const modules = Object.keys(recs).filter(isModule);
    const required = (Array.isArray(C.required) ? C.required : modules).filter(isModule).filter((id, i, a) => a.indexOf(id) === i);
    const order = (C.order || []).filter(isModule).filter((id, i, a) => a.indexOf(id) === i);
    const target = () => (C.rule === 'count' ? Math.min(Math.max(1, C.count || 1), required.length) : required.length);
    let state = { done: {}, failed: {}, scores: {}, courseDone: false, location: '' };
    const listeners = [];

    // ---- compact save format: V7|C<idx>~<score>.<idx>!~<score>|X<visited bitmask hex>|Q<quest idx>.<quest idx>|D<1 if course done>
    function encode() {
      const parts = [];
      for (const id of Object.keys(state.done).concat(Object.keys(state.failed))) {
        const i = allIds.indexOf(id); if (i < 0) continue;
        const sc = state.scores[id]; parts.push(i.toString(36) + (state.failed[id] && !state.done[id] ? '!' : '') + (typeof sc === 'number' ? '~' + Math.round(sc) : ''));
      }
      let mask = 0n; allIds.forEach((id, i) => { if (progress && progress.isVisited(id)) mask |= 1n << BigInt(i); });
      const qs = progress ? Object.keys(progress.store().quests || {}).map((q) => cfg.quests.findIndex((x) => x.id === q)).filter((i) => i >= 0) : [];
      return [PREFIX, 'C' + parts.join('.'), 'X' + mask.toString(16), 'Q' + qs.join('.'), 'D' + (state.courseDone ? 1 : 0)].join('|');
    }
    function decode(str) {
      const out = { done: {}, failed: {}, scores: {}, visited: [], quests: [], courseDone: false };
      if (typeof str !== 'string' || !str.startsWith(PREFIX + '|')) return null;
      for (const seg of str.split('|').slice(1)) {
        const k = seg[0], v = seg.slice(1);
        if (k === 'C' && v) for (const p of v.split('.')) {
          const m = /^([0-9a-z]+)(!?)(?:~(\d{1,3}))?$/.exec(p); if (!m) continue;
          const id = allIds[parseInt(m[1], 36)]; if (!id) continue;
          if (m[2]) out.failed[id] = 1; else out.done[id] = 1;
          if (m[3] != null) out.scores[id] = Math.min(100, +m[3]);
        }
        else if (k === 'X' && v) { let mask; try { mask = BigInt('0x' + v); } catch (e) { mask = 0n; } allIds.forEach((id, i) => { if (mask & (1n << BigInt(i))) out.visited.push(id); }); }
        else if (k === 'Q' && v) out.quests = v.split('.').map((x) => cfg.quests[+x]).filter(Boolean).map((q) => q.id);
        else if (k === 'D') out.courseDone = v === '1';
      }
      return out;
    }

    // ---- restore ---------------------------------------------------------------------------------------------------------
    const saved = lms.load();
    const restored = decode(saved.suspend);
    if (restored) {
      for (const id of Object.keys(restored.done)) if (isModule(id)) state.done[id] = 1;
      for (const id of Object.keys(restored.failed)) if (isModule(id) && !state.done[id]) state.failed[id] = 1;
      for (const [id, s] of Object.entries(restored.scores)) if (isModule(id)) state.scores[id] = s;
      state.courseDone = restored.courseDone;
      // in an LMS, the explore progress travels with the learner too
      if (lms.mode !== 'local' && progress && progress.importStore) progress.importStore({ visited: restored.visited, quests: restored.quests });
    }
    state.location = saved.location || '';
    const resumed = !!restored && (Object.keys(state.done).length > 0 || (restored.visited || []).length > 0);

    // ---- rules -----------------------------------------------------------------------------------------------------------
    const isDone = (id) => !!state.done[id];
    function prereqsOf(id) {
      if (C.freeRoam !== false || !isModule(id)) return [];
      if (C.prereqs && Array.isArray(C.prereqs[id])) return C.prereqs[id].filter((p) => isModule(p) && p !== id);
      const i = order.indexOf(id); return i > 0 ? [order[i - 1]] : [];
    }
    const missing = (id) => prereqsOf(id).filter((p) => !isDone(p));
    const isLocked = (id) => missing(id).length > 0;
    function status(id) {
      const r = recs[id]; if (!r) return 'none';
      if (r.status === 'soon') return 'soon';
      if (isDone(id)) return 'complete';
      if (isLocked(id)) return 'locked';
      return state.failed[id] ? 'retry' : 'available';
    }
    function counts() {
      const t = target(), d = required.filter(isDone).length;
      return { done: Math.min(d, t), doneRequired: d, total: t, required: required.length, modules: modules.length, completedModules: modules.filter(isDone).length, met: t > 0 && d >= t };
    }
    /** Course score 0–100: the mean of the completed required modules' scores (a module that reports no score counts as 100). */
    function score() {
      const ds = required.filter(isDone); if (!ds.length) return null;
      return Math.round(ds.reduce((a, id) => a + (typeof state.scores[id] === 'number' ? state.scores[id] : 100), 0) / ds.length * 100) / 100;
    }
    function passed() { const m = C.masteryScore; if (typeof m !== 'number') return null; const s = score(); return s != null && s >= m; }
    /** The module to glow next on a learning path: the first in order (then the required list) that is open and not done. */
    function next() {
      const seq = order.length ? order.concat(required.filter((id) => !order.includes(id))) : required;
      return seq.find((id) => !isDone(id) && !isLocked(id)) || null;
    }
    const nameOf = (id) => (recs[id] ? recs[id].name : id);
    function needText(id) { const m = missing(id).map(nameOf); return m.length <= 2 ? m.join(' and ') : m.slice(0, -1).join(', ') + ' and ' + m[m.length - 1]; }

    function fire(type, detail) {
      const H = window.VillageHooks;
      try { const fn = type === 'village:module-complete' ? H && H.onModule : H && H.onCourse; if (fn) fn(detail); } catch (e) { console.warn('VillageHooks', e); }
      try { window.dispatchEvent(new CustomEvent(type, { detail })); } catch (e) { /* ignore */ }
    }
    function persist(push) {
      const c = counts();
      lms.save({ suspend: encode(), location: state.location });
      const sc = score();
      lms.report({ complete: c.met, passed: c.met ? passed() : null, score: c.met ? sc : (sc != null ? sc : undefined), progress: c.total ? c.done / c.total : 0 });
      if (push) lms.commit();
    }
    /** Record a module result. Returns { ok, reason, courseJustCompleted }. passed:false keeps it open for another try. */
    function complete(id, o) {
      o = o || {};
      if (!isModule(id)) return { ok: false, reason: recs[id] && recs[id].status === 'soon' ? 'soon' : 'not-a-module' };
      if (isLocked(id)) return { ok: false, reason: 'locked' };
      const s = typeof o.score === 'number' && isFinite(o.score) ? Math.max(0, Math.min(100, o.score)) : null;
      if (s != null) state.scores[id] = Math.max(s, state.done[id] && typeof state.scores[id] === 'number' ? state.scores[id] : 0);
      if (s == null && o.passed !== false && state.failed[id] && !state.done[id]) delete state.scores[id]; // a pass after a failed try replaces the failing score
      const wasDone = isDone(id), before = counts().met;
      if (o.passed === false && !wasDone) { state.failed[id] = 1; persist(true); listeners.forEach((f) => f({ id, kind: 'retry' })); return { ok: true, failed: true }; }
      state.done[id] = 1; delete state.failed[id];
      const c = counts(), just = !before && c.met && !state.courseDone;
      if (just) state.courseDone = true;
      persist(true);
      const detail = { id, name: nameOf(id), score: s, passed: o.passed !== false, source: o.source || 'content', done: c.done, total: c.total, courseComplete: c.met };
      if (!wasDone) fire('village:module-complete', detail);
      if (just) fire('village:course-complete', { score: score(), passed: passed(), done: c.done, total: c.total, version: lms.version });
      layout(); listeners.forEach((f) => f({ id, kind: wasDone ? 'again' : 'done', courseJustCompleted: just })); wake();
      return { ok: true, again: wasDone, courseJustCompleted: just };
    }
    function setLocation(id) { if (!id || state.location === id) return; state.location = id; lms.save({ location: id }); clearTimeout(setLocation.t); setLocation.t = setTimeout(() => lms.commit(), 20000); }
    function reset() { state = { done: {}, failed: {}, scores: {}, courseDone: false, location: '' }; persist(true); layout(); listeners.forEach((f) => f({ kind: 'reset' })); wake(); }

    // ---- content -> town messages ----------------------------------------------------------------------------------------
    // ui.openScenario() registers who may report: the iframe's window (or the new tab) and the origin of the scenario's URL.
    const expected = [];
    function expect(win, url, buildingId) {
      let origin = 'null';
      try { const u = new URL(url, location.href); origin = u.protocol === 'file:' ? 'null' : u.origin; } catch (e) { return; }
      for (let i = expected.length - 1; i >= 0; i--) if (expected[i].buildingId === buildingId || expected[i].win === win) expected.splice(i, 1);
      expected.push({ win, origin, buildingId });
      if (expected.length > 6) expected.shift();
    }
    function onMessage(e) {
      const m = e.data; if (!m || typeof m !== 'object' || m.type !== 'village:module-complete') return;
      const ex = expected.find((x) => x.win && x.win === e.source);
      if (!ex) { console.info('[village] ignored a module-complete message from a window that is not an open scenario'); return; }
      if (e.origin !== ex.origin) { console.info('[village] ignored a module-complete message from ' + e.origin + ' (expected ' + ex.origin + ')'); return; }
      const id = typeof m.id === 'string' && m.id ? m.id : ex.buildingId;
      if (id !== ex.buildingId) { console.info('[village] ignored a module-complete message for ' + id + ' from the ' + ex.buildingId + ' scenario'); return; }
      // score: 0–100 (or scaled: 0–1, as SCORM 2004 content often reports it)
      const score = typeof m.score === 'number' && isFinite(m.score) ? m.score : typeof m.scaled === 'number' && isFinite(m.scaled) ? m.scaled * 100 : null;
      const r = complete(id, { score, passed: m.passed === false ? false : m.passed === true ? true : undefined, source: 'content' });
      if (V.onModuleMessage) try { V.onModuleMessage(id, r); } catch (err) { /* ignore */ }
    }
    window.addEventListener('message', onMessage);

    // ---- visuals: a dark veil + lock badge on Coming-soon and locked buildings, a check on finished modules, a glow on the next one ----
    const root = new T.Group(); root.name = 'course'; root.userData.noExport = true; scene.add(root);
    const ids = Object.keys(recs);
    const veil = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#06060b', transparent: true, opacity: 0.5, depthWrite: false }), ids.length);
    veil.frustumCulled = false; veil.renderOrder = 12; veil.name = 'course-veil'; root.add(veil);
    // icon atlas: 0 lock, 1 check, 2 "soon" clock
    const cv = document.createElement('canvas'); cv.width = 384; cv.height = 128; const g = cv.getContext('2d');
    const disc = (cx, col) => { g.beginPath(); g.arc(cx, 64, 56, 0, 7); g.fillStyle = 'rgba(14,14,20,0.92)'; g.fill(); g.lineWidth = 6; g.strokeStyle = col; g.stroke(); };
    disc(64, '#d946ef'); g.fillStyle = '#f4f4f5'; g.fillRect(40, 60, 48, 36); g.lineWidth = 8; g.strokeStyle = '#f4f4f5'; g.beginPath(); g.arc(64, 58, 15, Math.PI, 0); g.stroke(); g.fillStyle = '#0e0e14'; g.fillRect(61, 70, 6, 14);
    disc(192, '#22c55e'); g.lineWidth = 12; g.strokeStyle = '#22c55e'; g.lineCap = 'round'; g.beginPath(); g.moveTo(166, 66); g.lineTo(186, 86); g.lineTo(220, 46); g.stroke();
    disc(320, '#a5b4fc'); g.lineWidth = 8; g.strokeStyle = '#e0e7ff'; g.beginPath(); g.arc(320, 64, 26, 0, 7); g.stroke(); g.beginPath(); g.moveTo(320, 64); g.lineTo(320, 46); g.moveTo(320, 64); g.lineTo(334, 72); g.stroke();
    const atlas = new T.CanvasTexture(cv); atlas.colorSpace = T.SRGBColorSpace;
    const badgeGeo = new T.PlaneGeometry(1, 1); const aIcon = new T.InstancedBufferAttribute(new Float32Array(ids.length), 1); badgeGeo.setAttribute('aIcon', aIcon);
    const badgeMat = new T.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: atlas } },
      vertexShader: 'attribute float aIcon; varying vec2 vUv; varying float vI; void main(){ vUv = uv; vI = aIcon; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz); c.xy += position.xy * s; gl_Position = projectionMatrix * c; }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying float vI; void main(){ vec4 t = texture2D(map, vec2((vUv.x + vI) / 3.0, vUv.y)); if (t.a < 0.05) discard; gl_FragColor = t;\n#include <colorspace_fragment>\n}',
    });
    const badges = new T.InstancedMesh(badgeGeo, badgeMat, ids.length); badges.frustumCulled = false; badges.renderOrder = 26; badges.name = 'course-badges'; root.add(badges);
    const uTime = { value: 0 };
    const ringGeo = new T.RingGeometry(0.86, 1, 64); ringGeo.rotateX(-Math.PI / 2);
    const glow = new T.Mesh(ringGeo, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uTime },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uTime; void main(){ float a = 0.65 + 0.35 * sin(uTime * 2.4); gl_FragColor = vec4(vec3(0.85, 0.27, 0.94) * a, a);\n#include <colorspace_fragment>\n}',
    }));
    glow.renderOrder = 18; glow.visible = false; glow.name = 'course-next'; root.add(glow);
    const _o = new T.Object3D();
    function layout() {
      let vi = 0, bi = 0;
      for (const id of ids) {
        const r = recs[id], st = status(id), b = r._bbox;
        const sx = b.max[0] - b.min[0], sz = b.max[2] - b.min[2], sy = Math.max(1, b.max[1]);
        if (st === 'soon' || st === 'locked') {
          _o.position.set(r._center[0], sy / 2 + 0.1, r._center[1]); _o.rotation.set(0, 0, 0); _o.scale.set(sx + 0.6, sy + 0.4, sz + 0.6); _o.updateMatrix(); veil.setMatrixAt(vi++, _o.matrix);
          _o.position.set(r._center[0], Math.min(sy * 0.55, 10) + 1, r._center[1]); _o.scale.setScalar(st === 'soon' ? 5.2 : 4.6); _o.updateMatrix(); badges.setMatrixAt(bi, _o.matrix); aIcon.setX(bi++, st === 'soon' ? 2 : 0);
        } else if (st === 'complete') {
          _o.position.set(r._center[0], sy + 2.6, r._center[1]); _o.rotation.set(0, 0, 0); _o.scale.setScalar(3.4); _o.updateMatrix(); badges.setMatrixAt(bi, _o.matrix); aIcon.setX(bi++, 1);
        }
      }
      veil.count = vi; badges.count = bi; veil.visible = vi > 0; badges.visible = bi > 0;
      veil.instanceMatrix.needsUpdate = true; badges.instanceMatrix.needsUpdate = true; aIcon.needsUpdate = true;
      const n = C.freeRoam === false ? next() : null;
      if (n && recs[n]) { const r = recs[n], b = r._bbox, rad = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) * 0.62 + 3; glow.position.set(r._center[0], 0.62, r._center[1]); glow.scale.set(rad, 1, rad); glow.visible = true; }
      else glow.visible = false;
    }
    layout();
    if (progress && progress.onChange) progress.onChange((snap, why) => { persist(false); });

    return {
      root, modules, required, order, status, isModule, isLocked, isDone, missing, needText, prereqsOf, counts, score, passed, next, complete, reset, setLocation, expect,
      encode, decode, resumed, location: () => state.location, lms, state: () => JSON.parse(JSON.stringify(state)),
      onChange(f) { listeners.push(f); },
      tick(t) { uTime.value = t; return false; },
      animated: () => glow.visible,
      layout, persist,
    };
  };
})();
