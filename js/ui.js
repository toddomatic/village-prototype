/* ui.js — top bar, sidebar (filterable list), info panel, help, keyboard shortcuts. DOM only; no three.js here. */
(function () {
  const V = (window.Village = window.Village || {});
  const $ = (id) => document.getElementById(id);

  V.createUI = function ({ recs, categories, rig, actions }) {
    const ids = Object.keys(recs);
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
    // ---- info panel
    function showInfo(rec) {
      document.querySelectorAll('.item.sel').forEach((e) => e.classList.remove('sel'));
      if (!rec) { info.hidden = true; V.syncScrim && V.syncScrim(); return; }
      const c = categories[rec.type];
      info.style.setProperty('--c', c.color); info.hidden = false; V.syncScrim && V.syncScrim();
      $('info-name').textContent = rec.name; setTimeout(() => ui_refresh(), 0);
      $('info-cat').textContent = c.label;
      const sc = (V.townConfig && V.townConfig.scenarioFor) ? V.townConfig.scenarioFor(rec) : { text: rec.scenario || '' };
      $('info-scenario').textContent = sc.text || rec.scenario || '';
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
    $('info-close').onclick = () => actions.select(null);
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
      const sc = (V.townConfig && V.townConfig.scenarioFor) ? V.townConfig.scenarioFor(rec) : { id: 'scenario-' + rec.id, title: 'A conversation at ' + rec.name, text: rec.scenario || '', url: '', open: 'iframe', comingSoon: true, buildingId: rec.id, buildingName: rec.name, category: rec.type };
      const cat = categories[rec.type] || { label: rec.type || '', color: '#d946ef' };
      box.style.setProperty('--c', cat.color);
      $('scenario-cat').textContent = cat.label;
      $('scenario-place').textContent = rec.name;
      $('scenario-title').textContent = sc.title;
      $('scenario-text').textContent = sc.text || '';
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
        try { win = window.open(sc.url, '_blank', 'noopener'); } catch (err) { win = null; }
        if (opened) {
          opened.hidden = false;
          const p = opened.querySelector('p');
          if (p) p.textContent = win ? 'The practice session is running in another window. You can come back here whenever you’re done.' : 'Your browser blocked the new tab. Use the link in this preview, or allow pop-ups for this town.';
        }
      } else if (sc.url) {
        if (wrap) wrap.hidden = false;
        if (frame) { frame.title = sc.title; frame.src = sc.url; }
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
    $('btn-labels').onclick = () => actions.toggleLabels(); $('btn-tilt').onclick = () => actions.toggleTilt();
    $('btn-fast').onclick = () => actions.toggleFast();
    const exp = $('btn-export');
    exp.onclick = async () => { exp.disabled = true; const o = exp.textContent; exp.textContent = 'Exporting…'; try { const n = await actions.exportGLB(); exp.textContent = 'Saved ' + (n / 1048576).toFixed(1) + ' MB'; } catch (e) { console.error(e); exp.textContent = 'Export failed'; } setTimeout(() => { exp.textContent = o; exp.disabled = false; }, 2200); };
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
      const open = side.classList.contains('open'); return isMobile() ? { top: 62 } : { top: 64, left: open ? side.offsetWidth + 14 : 0 };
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
      else if (k === 't') actions.toggleTilt();
      else if (k === 'p') actions.toggleFast();
      else if (k === 'k') { rig.setOrbitLock(!rig.orbitLocked); setToggle('orbit', rig.orbitLocked); }
      else if (k === 'f') actions.focusSelected();
      else if (k === 'escape') {
        if ($('scenario') && !$('scenario').hidden) closeScenario();
        else if (!$('help').hidden) $('help').hidden = true;
        else if (document.body.classList.contains('more-open') || document.body.classList.contains('stats-open')) { document.body.classList.remove('more-open', 'stats-open'); }
        else if (actions.closeLayers) { actions.closeLayers(); if (!$('info').hidden) actions.select(null); else actions.select(null); }
        else actions.select(null);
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
    if (isMobile() || (V.phone && V.phone())) { side.classList.remove('open'); document.body.classList.remove('side-open'); } else { side.classList.add('open'); document.body.classList.add('side-open'); }
    function refreshVisited() { document.querySelectorAll('.item').forEach((e) => e.classList.toggle('visited', !!(actions.isVisited && actions.isVisited(e.dataset.id)))); const bd = $('info-badge'); const sid = actions.selected(); if (bd) { const v = sid && actions.isVisited(sid); if (!v) { bd.textContent = ''; bd.hidden = true; delete bd.dataset.flashXp; } else { bd.hidden = false; bd.textContent = bd.dataset.flashXp ? ('✓ Explored · +' + bd.dataset.flashXp + ' XP') : '✓ Explored'; } } }
    return { setMode, showInfo, setToggle, setHoverItem, insets, refreshVisited, openScenario, closeScenario };
  };
})();
