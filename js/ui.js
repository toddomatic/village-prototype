/* ui.js — top bar, sidebar (filterable list), info panel, help, keyboard shortcuts. DOM only; no three.js here. */
(function () {
  const V = (window.Village = window.Village || {});
  const $ = (id) => document.getElementById(id);

  V.createUI = function ({ recs, categories, rig, actions }) {
    const ids = Object.keys(recs);
    const course = actions.course || null;
    let filter = 'all', query = '';
    const side = $('sidebar'), list = $('list'), chips = $('chips'), info = $('info');
    const isMobile = () => window.innerWidth < 820;

    // ---- chips
    function chip(key, label, color, count) {
      const b = document.createElement('button'); b.className = 'chip' + (key === filter ? ' on' : ''); b.dataset.key = key;
      b.style.setProperty('--c', color || '#d946ef');
      const i = document.createElement('i'); const t = document.createElement('span'); t.textContent = label; const n = document.createElement('em'); n.textContent = count;
      b.append(i, t, n); b.onclick = () => { filter = key; renderChips(); renderList(); }; return b;
    }
    function renderChips() {
      chips.innerHTML = '';
      const counts = {}; ids.forEach((id) => { counts[recs[id].type] = (counts[recs[id].type] || 0) + 1; });
      chips.append(chip('all', 'All', '#f4f4f5', ids.length));
      Object.keys(categories).filter((k) => counts[k]).forEach((k) => chips.append(chip(k, categories[k].label, categories[k].color, counts[k])));
    }
    // ---- list
    const itemEls = {};
    function renderList() {
      list.innerHTML = '';
      const q = query.trim().toLowerCase();
      const items = ids.filter((id) => (filter === 'all' || recs[id].type === filter) && (!q || recs[id].name.toLowerCase().includes(q) || categories[recs[id].type].label.toLowerCase().includes(q)))
        .sort((a, b) => categories[recs[a].type].label.localeCompare(categories[recs[b].type].label) || recs[a].name.localeCompare(recs[b].name));
      if (!items.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No businesses match.'; list.append(e); }
      items.forEach((id) => {
        const r = recs[id], c = categories[r.type];
        const li = document.createElement('button'); li.className = 'item'; li.dataset.id = id; li.style.setProperty('--c', c.color);
        const d = document.createElement('i'); const t = document.createElement('span'); t.textContent = r.name; const s = document.createElement('small'); s.textContent = c.label;
        const st = statusTag(id); if (st) { const tg = document.createElement('em'); tg.className = 'st-' + st[1]; tg.textContent = st[0]; s.append(' · ', tg); li.classList.add('is-' + st[1]); }
        li.append(d, t, s);
        li.onclick = () => { actions.select(id); if (isMobile()) side.classList.remove('open'); };
        li.onmouseenter = () => actions.hoverItem(id); li.onmouseleave = () => actions.hoverItem(null);
        if (id === actions.selected()) li.classList.add('sel');
        if (actions.isVisited && actions.isVisited(id)) li.classList.add('visited');
        list.append(li); itemEls[id] = li;
      });
      $('count').textContent = items.length + ' of ' + ids.length;
    }
    $('search').addEventListener('input', (e) => { query = e.target.value; renderList(); });
    renderChips(); renderList();

    const ui_refresh = () => refreshVisited();
    /** [label, kind] for list rows and the plain list: Coming soon, Locked, Complete. */
    function statusTag(id) {
      const cs = course ? course.status(id) : 'available';
      return cs === 'soon' ? ['Coming soon', 'soon'] : cs === 'locked' ? ['Locked', 'locked'] : cs === 'complete' ? ['Complete', 'complete'] : cs === 'retry' ? ['Try again', 'retry'] : null;
    }
    const cfgT = V.townConfig ? V.townConfig.data : { copy: {} };
    function courseLine(rec) {
      if (!course) return null; const id = rec.id, cs = course.status(id);
      if (cs === 'soon') return { state: 'soon', text: cfgT.copy.locked || 'Coming soon' };
      if (!course.isModule(id)) return null;
      const req = course.required.includes(id), sc = course.state().scores[id], pos = course.order.indexOf(id);
      const base = cs === 'complete' ? 'Module complete' + (typeof sc === 'number' ? ' · ' + Math.round(sc) + '%' : '') : cs === 'locked' ? 'Module locked' : cs === 'retry' ? 'Not passed yet' + (typeof sc === 'number' ? ' · ' + Math.round(sc) + '%' : '') : 'Module · not started yet';
      return { state: cs, text: base + (req ? ' · required' : ' · optional') + (pos >= 0 && cfgT.course && cfgT.course.freeRoam === false ? ' · step ' + (pos + 1) + ' of ' + course.order.length : '') };
    }
    // ---- info panel
    function showInfo(rec) {
      document.querySelectorAll('.item.sel').forEach((e) => e.classList.remove('sel'));
      if (!rec) { info.hidden = true; V.syncScrim && V.syncScrim(); return; }
      const c = categories[rec.type];
      info.style.setProperty('--c', c.color); info.hidden = false; V.syncScrim && V.syncScrim();
      $('info-name').textContent = rec.name; setTimeout(() => ui_refresh(), 0);
      $('info-cat').textContent = c.label;
      const desc = $('info-desc'); if (desc) { desc.textContent = rec.description || ''; desc.hidden = !rec.description; }
      const sc = (V.townConfig && V.townConfig.scenarioFor) ? V.townConfig.scenarioFor(rec) : { text: rec.scenario || '' };
      $('info-scenario').textContent = sc.text || rec.scenario || '';
      // ---- v7: course status, Coming soon / locked notes, Start training + Mark complete -------------------------------------
      const cs = course ? course.status(rec.id) : 'available', cl = courseLine(rec), line = $('info-course');
      if (line) { line.hidden = !cl; if (cl) { line.dataset.state = cl.state; $('info-course-text').textContent = cl.text; } }
      info.dataset.state = cs;
      const note = $('info-note');
      if (note) {
        let t = '';
        if (cs === 'soon') t = cfgT.copy.soonCard || 'This spot isn’t open for training just yet.';
        else if (cs === 'locked') t = (cfgT.copy.lockedCard || 'Finish {need} first.').replace('{need}', course.needText(rec.id));
        note.textContent = t; note.hidden = !t;
      }
      $('info-sc-head').textContent = cs === 'soon' ? 'Training scenario · coming soon' : 'Training scenario';
      const train = $('info-train'), done = $('info-done');
      if (train) { train.hidden = cs === 'soon' || cs === 'locked'; train.textContent = cs === 'complete' ? 'Train again' : cs === 'retry' ? 'Try again' : 'Start training'; }
      if (done) done.hidden = !(course && course.isModule(rec.id) && (cs === 'available' || cs === 'retry') && !sc.url);
      const fw = rec.facing === 'E' || rec.facing === 'W' ? rec.d : rec.w, fd = rec.facing === 'E' || rec.facing === 'W' ? rec.w : rec.d;
      $('info-meta').textContent = `${rec.id} · ${fw}×${fd} m footprint · ${rec.style === 'watertower' ? 30 : rec.h} m tall · faces ${({ S: 'south', N: 'north', E: 'east', W: 'west' })[rec.facing || 'S']}`;
      const el = itemEls[rec.id]; if (el) { el.classList.add('sel'); el.scrollIntoView({ block: 'nearest' }); }
      const st = $('info-stats'); st.innerHTML = '';
      (actions.stats ? actions.stats(rec.id) : []).forEach((r) => {
        const d = document.createElement('div'); d.className = 'st'; d.style.setProperty('--k', r.color);
        const a = document.createElement('span'); a.textContent = r.label; const b = document.createElement('b'); b.textContent = r.value;
        const bar = document.createElement('i'); bar.style.setProperty('--w', Math.round(Math.max(0.04, Math.min(1, r.t)) * 100) + '%');
        d.append(a, b, bar); st.appendChild(d);
      });
    }
    $('info-close').onclick = () => { const id = actions.selected && actions.selected(); actions.select(null); returnFocus(id); };
    if ($('info-done')) $('info-done').onclick = () => { const id = actions.selected && actions.selected(); if (id && actions.markComplete) { actions.markComplete(id); showInfo(recs[id]); const t = $('info-train'); if (t && !t.hidden) t.focus({ preventScroll: true }); } };
    if ($('scenario-done')) $('scenario-done').onclick = () => { const id = $('scenario').dataset.building; if (id && actions.markComplete) { actions.markComplete(id); closeScenario(); if (actions.selected() === id) showInfo(recs[id]); } };
    $('info-focus').onclick = () => actions.focusSelected();
    if ($('info-train')) $('info-train').onclick = () => {
      const id = actions.selected && actions.selected();
      if (id && recs[id]) openScenario(recs[id]);
    };
    if ($('scenario-back')) $('scenario-back').onclick = () => closeScenario();
    if ($('scenario-close')) $('scenario-close').onclick = () => closeScenario();
    const scenarioEl = $('scenario');
    if (scenarioEl) scenarioEl.addEventListener('click', (e) => { if (e.target === scenarioEl) closeScenario(); });

    function openScenario(rec) {
      const box = $('scenario'); if (!box || !rec) return;
      if (course && ['soon', 'locked'].includes(course.status(rec.id))) return; // Coming soon / not unlocked yet: no training
      const sc = (V.townConfig && V.townConfig.scenarioFor) ? V.townConfig.scenarioFor(rec) : { id: 'scenario-' + rec.id, title: 'A conversation at ' + rec.name, text: rec.scenario || '', url: '', open: 'iframe', comingSoon: true, buildingId: rec.id, buildingName: rec.name, category: rec.type };
      const cat = categories[rec.type] || { label: rec.type || '', color: '#d946ef' };
      box.style.setProperty('--c', cat.color);
      $('scenario-cat').textContent = cat.label;
      $('scenario-place').textContent = rec.name;
      $('scenario-title').textContent = sc.title;
      $('scenario-text').textContent = sc.text || '';
      box.dataset.building = rec.id;
      const sd = $('scenario-done'); if (sd) sd.hidden = !(course && course.isModule(rec.id) && !sc.url && ['available', 'retry'].includes(course.status(rec.id)));
      const soon = $('scenario-soon'), opened = $('scenario-opened'), wrap = $('scenario-frame-wrap'), frame = $('scenario-frame');
      if (soon) soon.hidden = !!sc.url;
      if (opened) opened.hidden = true;
      if (wrap) wrap.hidden = true;
      if (frame) frame.removeAttribute('src');
      const detail = { id: sc.id, title: sc.title, url: sc.url || null, open: sc.open, comingSoon: !sc.url, buildingId: rec.id, buildingName: rec.name, category: rec.type };
      try { document.dispatchEvent(new CustomEvent('village:scenario-launch', { detail })); } catch (err) { /* ignore */ }
      if (typeof V.onScenarioLaunch === 'function') { try { V.onScenarioLaunch(detail); } catch (err) { /* ignore */ } }
      if (sc.url && sc.open === 'tab') {
        let win = null;
        // no 'noopener': the module needs window.opener to report back (village:module-complete); its origin is still checked
        try { win = window.open(sc.url, '_blank'); } catch (err) { win = null; }
        if (win && course) course.expect(win, sc.url, rec.id);
        if (opened) {
          opened.hidden = false;
          const p = opened.querySelector('p');
          if (p) p.textContent = win ? 'The practice session is running in another window. You can come back here whenever you’re done.' : 'Your browser blocked the new tab. Use the link in this preview, or allow pop-ups for this town.';
        }
      } else if (sc.url) {
        if (wrap) wrap.hidden = false;
        if (frame) { frame.title = sc.title; frame.src = sc.url; if (course) course.expect(frame.contentWindow, sc.url, rec.id); }
        if (soon) soon.hidden = true;
      }
      box.hidden = false;
      document.body.classList.add('scenario-open');
      V.syncScrim && V.syncScrim();
    }
    function closeScenario() {
      const box = $('scenario'); if (!box || box.hidden) return;
      const frame = $('scenario-frame');
      if (frame) frame.src = 'about:blank';
      box.hidden = true;
      document.body.classList.remove('scenario-open');
      const soon = $('scenario-soon'), opened = $('scenario-opened'), wrap = $('scenario-frame-wrap');
      if (soon) soon.hidden = false;
      if (opened) opened.hidden = true;
      if (wrap) wrap.hidden = true;
      V.syncScrim && V.syncScrim();
    }

    // ---- top bar
    function setMode(m) {
      $('btn-iso').classList.toggle('on', m === 'iso'); $('btn-top').classList.toggle('on', m === 'top');
      // top-down is pan + zoom only: the rotate presets are isometric-only
      $('btn-rotl').disabled = $('btn-rotr').disabled = m === 'top';
      $('btn-rotl').title = m === 'top' ? 'Rotation is isometric-only' : 'Rotate left (Q)'; $('btn-rotr').title = m === 'top' ? 'Rotation is isometric-only' : 'Rotate right (E)';
    }
    $('btn-iso').onclick = () => rig.setMode('iso'); $('btn-top').onclick = () => rig.setMode('top');
    $('btn-rotl').onclick = () => rig.rotate(-1); $('btn-rotr').onclick = () => rig.rotate(1);
    $('btn-home').onclick = () => rig.home();
    $('btn-labels').onclick = () => actions.toggleLabels();
    $('btn-list').onclick = () => setList(!listOpen());
    if ($('btn-list2')) $('btn-list2').onclick = () => { $('help').hidden = true; setList(true); };
    if ($('btn-tour')) $('btn-tour').onclick = () => { $('help').hidden = true; V.syncScrim && V.syncScrim(); actions.startTour && actions.startTour(); };
    document.querySelectorAll('#motion-seg button').forEach((b) => { b.onclick = () => actions.setMotion && actions.setMotion(b.dataset.motion); });
    if ($('skip-list')) $('skip-list').onclick = (e) => { e.preventDefault(); setList(true); };
    if ($('a11y-close')) $('a11y-close').onclick = () => { setList(false); $('btn-list').focus({ preventScroll: true }); };
    // (Export .glb lives in the admin dashboard only: admin/.)
    $('btn-sidebar').onclick = () => { side.classList.toggle('open'); document.body.classList.toggle('side-open', side.classList.contains('open')); document.body.classList.remove('more-open'); setTimeout(() => { actions.resize(); V.syncScrim && V.syncScrim(); }, 0); };
    $('btn-help').onclick = () => { $('help').hidden = !$('help').hidden; if (!$('help').hidden && actions.closeLayers) actions.closeLayers(); document.body.classList.remove('more-open'); V.syncScrim && V.syncScrim(); };
    $('help-close').onclick = () => { $('help').hidden = true; V.syncScrim && V.syncScrim(); };
    $('btn-orbit').onclick = () => { rig.setOrbitLock(!rig.orbitLocked); setToggle('orbit', rig.orbitLocked); };
    $('btn-more').onclick = (e) => { e.stopPropagation(); const on = !document.body.classList.contains('more-open'); document.body.classList.toggle('more-open', on); $('btn-more').setAttribute('aria-expanded', String(on)); if (on) { $('help').hidden = true; } V.syncScrim && V.syncScrim(); };
    $('topbar').querySelector('.controls').addEventListener('click', (e) => { if (e.target.closest('button') && V.phone && V.phone()) { document.body.classList.remove('more-open'); $('btn-more').setAttribute('aria-expanded', 'false'); V.syncScrim && V.syncScrim(); } });
    setToggle('orbit', !!rig.orbitLocked);
    function setToggle(name, on) { $('btn-' + name).classList.toggle('on', on); $('btn-' + name).setAttribute('aria-pressed', on); }
    function setHoverItem(id) { document.querySelectorAll('.item.hov').forEach((e) => e.classList.remove('hov')); if (id && itemEls[id]) itemEls[id].classList.add('hov'); }
    function insets() {
      if (V.phone && V.phone()) {
        const top = $('topbar').getBoundingClientRect().bottom;
        let bottom = innerHeight - $('dock').getBoundingClientRect().top;
        const q = $('quest'); if (q && !q.hidden) bottom = Math.max(bottom, innerHeight - q.getBoundingClientRect().top);
        const map = $('mapbox'); if (document.body.classList.contains('map-open') && map) bottom = Math.max(bottom, innerHeight - map.getBoundingClientRect().top);
        return { top: Math.round(top + 8), bottom: Math.round(bottom + 8), left: 0, right: 0 };
      }
      if (V.EMBED) return { top: 64, left: 0 }; // admin preview: no sidebar, no cards
      const open = side.classList.contains('open'), al = $('a11y'), lo = !!al && !al.hidden;
      return isMobile() ? { top: 62 } : { top: 64, left: open ? side.offsetWidth + 14 : lo ? al.offsetWidth + 14 : 0 };
    }

    // ---- keyboard
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') e.target.blur(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'q') rig.rotate(-1); else if (k === 'e') rig.rotate(1);
      else if (k === 'v') rig.toggleMode();
      else if (k === 'r') rig.home();
      else if (k === 'l') actions.toggleLabels();
      else if (k === 'b') setList(!listOpen());
      else if (k === 'k') { rig.setOrbitLock(!rig.orbitLocked); setToggle('orbit', rig.orbitLocked); }
      else if (k === 'f') actions.focusSelected();
      else if (k === 'escape') {
        if ($('scenario') && !$('scenario').hidden) closeScenario();
        else if (!$('help').hidden) $('help').hidden = true;
        else if (listOpen() && !(actions.selected && actions.selected())) { setList(false); $('btn-list').focus({ preventScroll: true }); }
        else if (document.body.classList.contains('more-open') || document.body.classList.contains('stats-open')) { document.body.classList.remove('more-open', 'stats-open'); }
        else { const sid = actions.selected && actions.selected(); if (actions.closeLayers) actions.closeLayers(); actions.select(null); if (sid) returnFocus(sid); }
        V.syncScrim && V.syncScrim();
      }
      else if (k === '?' || k === 'h') $('help').hidden = !$('help').hidden;
      else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'].includes(k)) {
        const step = 90; const dx = k === 'arrowleft' || k === 'a' ? step : k === 'arrowright' || k === 'd' ? -step : 0, dy = k === 'arrowup' || k === 'w' ? step : k === 'arrowdown' || k === 's' ? -step : 0;
        rig.panPx(dx, dy); e.preventDefault();
      } else if (k === '+' || k === '=') rig.zoomAt(1.25, innerWidth / 2, innerHeight / 2);
      else if (k === '-') rig.zoomAt(0.8, innerWidth / 2, innerHeight / 2);
      else return;
      e.preventDefault && 0;
    });
    // ---- v7: plain list view (keyboard + screen readers): every building that is open, plus the ones coming soon ------------
    const a11y = $('a11y');
    const listOpen = () => !!a11y && !a11y.hidden;
    let listFocusId = null;
    function renderA11y() {
      if (!a11y || a11y.hidden) return;
      const body = $('a11y-body'); const ae = document.activeElement, keep = ae && body.contains(ae) ? ae.dataset.id : null; body.textContent = '';
      const open = ids.filter((id) => !course || course.status(id) !== 'soon').sort((a, b) => recs[a].name.localeCompare(recs[b].name));
      const soon = ids.filter((id) => course && course.status(id) === 'soon').sort((a, b) => recs[a].name.localeCompare(recs[b].name));
      const c = course ? course.counts() : null;
      $('a11y-sub').textContent = (c && c.total ? (cfgT.copy.courseProgress || '').replace('{done}', c.done).replace('{total}', c.total) + '. ' : '') + 'Choose a building to open its card.';
      const h = document.createElement('h3'); h.id = 'a11y-open'; h.textContent = 'Open to visit (' + open.length + ')'; body.append(h);
      const ul = document.createElement('ul'); ul.setAttribute('aria-labelledby', 'a11y-open');
      for (const id of open) {
        const r = recs[id], cat = categories[r.type], li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button'; b.dataset.id = id; b.style.setProperty('--c', cat.color);
        const nm = document.createElement('b'); nm.textContent = r.name;
        const cl = courseLine(r), tag = statusTag(id), explored = actions.isVisited && actions.isVisited(id);
        const st = document.createElement('span'); st.textContent = cat.label + ' · ' + (cl ? cl.text : explored ? 'explored' : 'not visited yet') + (tag && tag[1] === 'locked' ? ' · finish ' + course.needText(id) + ' first' : '');
        b.append(nm, st); b.onclick = () => { listFocusId = id; actions.select(id); if (isMobile() || (V.phone && V.phone())) setList(false); setTimeout(() => { const n = $('info-name'); if (n) n.focus({ preventScroll: true }); }, 30); };
        li.append(b); ul.append(li);
      }
      body.append(ul);
      if (soon.length) {
        const h2 = document.createElement('h3'); h2.id = 'a11y-soon'; h2.textContent = 'Coming soon (' + soon.length + ')'; body.append(h2);
        const ul2 = document.createElement('ul'); ul2.className = 'soon'; ul2.setAttribute('aria-labelledby', 'a11y-soon');
        for (const id of soon) { const li = document.createElement('li'); li.textContent = recs[id].name + ' · ' + categories[recs[id].type].label; ul2.append(li); }
        body.append(ul2);
      }
      if (keep) { const b = body.querySelector('button[data-id="' + CSS.escape(keep) + '"]'); if (b) b.focus({ preventScroll: true }); } // a refresh must not drop keyboard focus
    }
    function setList(on) {
      if (!a11y) return; if (on === listOpen()) { if (on) renderA11y(); return; }
      a11y.hidden = !on; setToggle('list', on);
      // the list takes the sidebar's spot on desktop; put the sidebar back when the list closes
      if (on && side.classList.contains('open')) { setList.sideWas = true; side.classList.remove('open'); document.body.classList.remove('side-open'); setTimeout(() => actions.resize && actions.resize(), 0); }
      else if (!on && setList.sideWas) { setList.sideWas = false; if (!isMobile()) { side.classList.add('open'); document.body.classList.add('side-open'); setTimeout(() => actions.resize && actions.resize(), 0); } }
      if (on) { $('help').hidden = true; document.body.classList.remove('more-open'); renderA11y(); setTimeout(() => { const f = a11y.querySelector('button[data-id]'); (f || a11y).focus({ preventScroll: true }); }, 30); }
      V.syncScrim && V.syncScrim();
    }
    function returnFocus(id) { if (listOpen() && id) { const b = a11y.querySelector('button[data-id="' + CSS.escape(id) + '"]'); if (b) b.focus({ preventScroll: true }); } }
    function refreshCourse() { renderList(); const sid = actions.selected && actions.selected(); if (sid && recs[sid]) showInfo(recs[sid]); renderA11y(); }
    function setMotion(pref, calm) {
      document.querySelectorAll('#motion-seg button').forEach((b) => { const on = b.dataset.motion === pref; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
      const n = $('motion-note'); if (n) n.textContent = calm ? (pref === 'auto' ? 'Calm is on because your device asks for less motion.' : 'Calm is on: traffic and weather are still and the camera jumps instead of flying.') : (pref === 'auto' ? 'Following your device (full motion).' : 'Everything is moving.');
    }

    if (isMobile() || (V.phone && V.phone())) { side.classList.remove('open'); document.body.classList.remove('side-open'); } else { side.classList.add('open'); document.body.classList.add('side-open'); }
    function refreshVisited() { document.querySelectorAll('.item').forEach((e) => e.classList.toggle('visited', !!(actions.isVisited && actions.isVisited(e.dataset.id)))); const bd = $('info-badge'); const sid = actions.selected(); if (bd) { const v = sid && actions.isVisited(sid); if (!v) { bd.textContent = ''; bd.hidden = true; delete bd.dataset.flashXp; } else { bd.hidden = false; bd.textContent = bd.dataset.flashXp ? ('✓ Explored · +' + bd.dataset.flashXp + ' XP') : '✓ Explored'; } } }
    if (V.EMBED) { side.classList.remove('open'); document.body.classList.remove('side-open'); }
    return { setMode, showInfo, setToggle, setHoverItem, insets, refreshVisited, openScenario, closeScenario, refreshCourse, setMotion, setList, listOpen, renderList };
  };
})();
