/* hud.js — the "game" surface: town stats bar, quest banner, dock (quests / sky / life / sound / photo),
 * sky & weather panel, progress panel, mini-map, toasts and photo mode. DOM only (no three.js).
 * Numbers come from the overlay simulation + town-config.js, so the bar always agrees with the layers.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const fmtHour = (h) => { h = ((h % 24) + 24) % 24; let H = Math.floor(h), M = Math.floor((h - H) * 60); const ap = H >= 12 ? 'PM' : 'AM'; H = H % 12 || 12; return `${H}:${String(M).padStart(2, '0')} ${ap}`; };
  const money = (v) => (Math.abs(v) >= 1000 ? '$' + (v / 1000).toFixed(1) + 'k' : '$' + Math.round(v));

  /** Headline numbers for the stats bar. Pure function of the simulation, the config and progress. */
  V.townStats = function (progress, cfg) {
    cfg = cfg || V.townConfig.data; const sim = V.overlayData.simulate(), E = cfg.economy;
    let pop = 0, workers = 0, hs = 0, hw = 0, roadLen = 0;
    for (const id in sim.buildings) { const b = sim.buildings[id]; pop += b.residents; workers += b.workers; const w = b.residents + b.workers * 0.5 + 1; hs += b.happiness * w; hw += w; }
    for (const r of sim.roads) roadLen += r.s[r.s.length - 1];
    const explored = progress ? progress.count() : 0, total = progress ? progress.total : 1;
    const happiness = clamp(hs / hw + cfg.happiness.visitBoost * 100 * (explored / total) * 0.3, 0, 100);
    const income = pop * E.taxPerResident + workers * E.taxPerWorker, upkeep = roadLen * E.upkeepPerRoadMetre + E.upkeepPerUtility * 4;
    const net = income - upkeep, now = new Date(), months = now.getMonth() + now.getDate() / 31;
    const balance = E.startingBalance + net * (1 + months) + explored * E.visitBonus;
    return { population: pop, workers, happiness, income, upkeep, net, balance, explored, total };
  };

  V.createHUD = function (o) {
    const { recs, rig, env, life, overlays, progress, quests, sound, actions } = o, cfg = o.cfg || V.townConfig.data, L = V.layout;
    const D = V.overlayData;

    // ---- toasts -------------------------------------------------------------------------------------------------------
    function toast(html, kind, ms) {
      const t = el('div', 'toast ' + (kind || ''), html); $('toasts').appendChild(t); requestAnimationFrame(() => t.classList.add('in'));
      setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 450); }, ms || 4200); while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
    }

    // ---- stats bar ---------------------------------------------------------------------------------------------------------
    let prev = {};
    function setNum(id, text, key) { const b = $(id).querySelector('b'); if (b.textContent !== text) { b.textContent = text; if (key && prev[key] != null && prev[key] !== text) { $(id).classList.remove('pulse'); void $(id).offsetWidth; $(id).classList.add('pulse'); } } prev[key] = text; }
    function refreshStats() {
      const s = V.townStats(progress, cfg), es = env.state(), now = new Date(), lv = progress.level();
      setNum('st-pop', s.population.toLocaleString('en-US'), 'pop');
      setNum('st-happy', Math.round(s.happiness) + '%', 'happy'); $('st-happy').querySelector('u').style.width = Math.round(s.happiness) + '%';
      setNum('st-budget', money(s.balance), 'bud');
      const em = $('st-budget').querySelector('em'); em.textContent = (s.net >= 0 ? '▲ ' : '▼ ') + money(Math.abs(s.net)) + '/mo'; em.className = s.net >= 0 ? 'up' : 'down';
      $('st-date').textContent = now.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
      $('st-clock').textContent = fmtHour(es.hour) + ' ' + (es.night > 0.55 ? '☾' : es.phase === 'dawn' || es.phase === 'dusk' ? '◐' : '☀') + (es.live ? '' : ' •');
      $('st-level').textContent = lv.title; $('st-explored').textContent = `${s.explored} / ${s.total}`;
      $('st-xp').querySelector('u').style.width = Math.round(s.explored / s.total * 100) + '%'; $('st-xp').title = `${lv.xp} XP${lv.to ? ' · next level at ' + lv.to : ''} — click for quests & progress`;
      $('st-clock').parentElement.title = es.live ? 'Live — following your clock. Click for sky & weather' : 'Time override. Click for sky & weather';
      if ($('pill-pop')) {
        $('pill-pop').textContent = s.population.toLocaleString('en-US');
        $('pill-happy').textContent = Math.round(s.happiness) + '%';
        $('pill-clock').textContent = fmtHour(es.hour);
        $('pill-xp').textContent = s.explored + '/' + s.total;
      }
    }
    setInterval(() => { if (!document.hidden) refreshStats(); }, 5000);

    // ---- panels (sky, quests) ------------------------------------------------------------------------------------------------
    const pops = ['sky', 'quests'];
    function openPop(id, on) {
      for (const p of pops) { const open = p === id ? (on == null ? $(p).hidden : on) : false; $(p).hidden = !open; }
      $('btn-sky').classList.toggle('on', !$('sky').hidden); $('btn-quests').classList.toggle('on', !$('quests').hidden);
      if (!$(id).hidden) { if (overlays.setPanel) overlays.setPanel(false); $('help').hidden = true; document.body.classList.remove('more-open', 'stats-open'); if (id === 'sky') renderSky(); else renderQuests(); }
      V.syncScrim && V.syncScrim();
    }
    // sky panel
    const SKY = $('sky');
    SKY.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div><div class="ph"><h2>Sky &amp; weather</h2><span>Follows your clock until you say otherwise</span><button class="x" aria-label="Close">×</button></div>
      <div class="clockrow"><b id="sk-time">–</b><span id="sk-sun"></span><button id="sk-live" class="ghost">Live</button><button id="sk-cycle" class="ghost" title="Watch a whole day in 90 seconds">Time-lapse</button></div>
      <input id="sk-range" type="range" min="0" max="24" step="0.05" aria-label="Time of day">
      <div class="ticks"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>12 AM</span></div>
      <h3>Weather</h3><div class="wchips" id="sk-weather"></div>
      <label class="switch"><input type="checkbox" id="sk-auto"><span>Auto weather</span><small>Changes every few minutes</small></label>
      <h3>Town life</h3>
      <label class="switch"><input type="checkbox" id="sk-life"><span>Living town</span><small>Cars, walkers, sparkle and weather. Pauses itself in a background tab.</small></label>`;
    SKY.querySelector('.x').onclick = () => openPop('sky', false);
    const WICON = { clear: ['☀', 'Clear'], rain: ['☂', 'Rain'], snow: ['❄', 'Snow'], fog: ['≋', 'Fog'] };
    env.WEATHERS.forEach((k) => { const b = el('button', 'wchip', `<i>${WICON[k][0]}</i><span>${WICON[k][1]}</span>`); b.dataset.w = k; b.onclick = () => { env.setAuto(false); env.setWeather(k); actions.click && actions.click(); renderSky(); }; $('sk-weather').appendChild(b); });
    $('sk-range').oninput = (e) => { env.setHour(parseFloat(e.target.value)); renderSky(true); refreshStats(); };
    $('sk-live').onclick = () => { env.setLive(true); renderSky(); refreshStats(); };
    $('sk-cycle').onclick = () => { env.setCycle(!env.isCycling()); renderSky(); };
    $('sk-auto').onchange = (e) => { env.setAuto(e.target.checked); renderSky(); };
    $('sk-life').onchange = (e) => { actions.setLife(e.target.checked); };
    function paintTrack() {
      const t = env.sunTimes(), p = (h) => (clamp(h, 0, 24) / 24 * 100).toFixed(1) + '%', r = t.rise, s = t.set;
      $('sk-range').style.background = `linear-gradient(90deg,#0a0a14 0%,#0a0a14 ${p(r - 1)},#7c4a8c ${p(r - 0.2)},#f6c177 ${p(r + 0.8)},#cfe4ff ${p(r + 2.5)},#cfe4ff ${p(s - 2.5)},#f6a15a ${p(s - 0.6)},#7c4a8c ${p(s + 0.3)},#0a0a14 ${p(s + 1.2)},#0a0a14 100%)`;
      $('sk-sun').textContent = `☀ ${fmtHour(r)} · ☾ ${fmtHour(s)}`;
    }
    function renderSky(fromSlider) {
      if ($('sky').hidden) return; const s = env.state();
      $('sk-time').textContent = fmtHour(s.hour); if (!fromSlider) $('sk-range').value = s.hour.toFixed(2);
      $('sk-live').classList.toggle('on', s.live); $('sk-cycle').classList.toggle('on', s.cycle); $('sk-cycle').textContent = s.cycle ? 'Stop' : 'Time-lapse';
      SKY.querySelectorAll('.wchip').forEach((b) => b.classList.toggle('on', b.dataset.w === s.weather));
      $('sk-auto').checked = s.auto; $('sk-life').checked = life.enabled(); paintTrack();
    }
    env.onChange(() => { renderSky(); refreshStats(); });

    // quests / progress panel
    const QP = $('quests');
    function renderQuests() {
      if (QP.hidden) return; const st = quests.state(), lv = progress.level(), s = V.townStats(progress, cfg);
      QP.innerHTML = ''; ensureHandle(QP);
      const head = el('div', 'ph', `<h2>Quests &amp; progress</h2><span>${lv.title} · ${lv.xp} XP${lv.to ? ' · next at ' + lv.to : ''}</span>`); const x = el('button', 'x', '×'); x.onclick = () => openPop('quests', false); head.appendChild(x); QP.appendChild(head);
      const pr = el('div', 'prog', `<div><b>${s.explored}</b> of ${s.total} places explored</div><i class="bar"><u style="width:${Math.round(s.explored / s.total * 100)}%"></u></i>`); QP.appendChild(pr);
      const list = el('div', 'qlist');
      for (const it of st.list) {
        const row = el('div', 'qrow' + (it.done ? ' done' : '') + (it.active ? ' active' : ''), `<i>${it.done ? '✓' : it.active ? '✦' : '○'}</i><span><b>${it.q.title}</b><small>${it.done ? it.q.done : it.q.intro}</small></span><em>+${it.q.xp}</em>`);
        list.appendChild(row);
      }
      QP.appendChild(list);
      const foot = el('div', 'pf'); const msg = el('small', '', 'Saved on this device. ' + (s.explored === s.total ? cfg.copy.allVisited : 'Click buildings to light them up.'));
      const rs = el('button', 'ghost', 'Reset progress'); let armed = 0;
      rs.onclick = () => { if (!armed) { armed = 1; rs.textContent = 'Really reset?'; rs.classList.add('warn'); setTimeout(() => { armed = 0; rs.textContent = 'Reset progress'; rs.classList.remove('warn'); }, 3500); } else { armed = 0; progress.reset(); quests.reset(); toast('Progress cleared. Fresh start, Maplewood is all yours again.', ''); renderQuests(); } };
      foot.append(msg, rs); QP.appendChild(foot);
    }
    $('btn-quests').onclick = () => openPop('quests'); $('btn-sky').onclick = () => openPop('sky'); $('st-time').onclick = () => openPop('sky'); $('st-xp').onclick = () => openPop('quests');

    // ---- quest banner -----------------------------------------------------------------------------------------------------------
    let questDismissed = null;
    function renderBanner() {
      const st = quests.state(), q = st.active, b = $('quest');
      const badge = $('btn-quests').querySelector('em'); badge.hidden = !q; badge.textContent = q ? '1' : '';
      if (!q || questDismissed === q.id) { b.hidden = true; return; }
      b.hidden = false; $('q-title').textContent = q.title; $('q-text').textContent = q.intro; $('q-show').hidden = !st.target; $('q-path').hidden = !st.target; $('q-path').classList.toggle('on', st.showPath);
    }
    if ($('q-close')) $('q-close').onclick = () => { const st = quests.state(); questDismissed = st.active ? st.active.id : null; $('quest').hidden = true; };
    $('q-show').onclick = () => { const p = quests.targetPoint(); if (p) actions.flyTo(p[0], p[1]); };
    $('q-path').onclick = () => quests.setShowPath(!quests.state().showPath);
    quests.onUpdate(() => { renderBanner(); renderQuests(); refreshStats(); });
    progress.onChange(() => { renderBanner(); renderQuests(); refreshStats(); drawMap(true); });

    // ---- dock buttons ---------------------------------------------------------------------------------------------------------------
    function setLifeBtn() { const on = life.enabled(); $('btn-life').classList.toggle('on', on); $('btn-life').querySelector('i').textContent = on ? '❚❚' : '▶'; $('btn-life').querySelector('span').textContent = on ? 'Life' : 'Paused'; if (!$('sky').hidden) $('sk-life').checked = on; }
    $('btn-life').onclick = () => actions.setLife(!life.enabled());
    function setSoundBtn(status) {
      const b = $('btn-sound'), i = b.querySelector('i'), sp = b.querySelector('span');
      b.classList.toggle('on', status === 'on'); b.classList.toggle('armed', status === 'armed');
      i.textContent = status === 'on' ? '♪' : '♪̸'; sp.textContent = status === 'on' ? 'Sound' : status === 'armed' ? 'Sound?' : status === 'unavailable' ? 'No audio' : 'Muted';
      b.title = status === 'armed' ? cfg.copy.soundHint : 'Sound (M)';
    }
    $('btn-sound').onclick = () => { if (sound.status() === 'armed') sound.start(); else sound.toggle(); };
    sound.setOnState && sound.setOnState(setSoundBtn);

    // ---- mini-map ------------------------------------------------------------------------------------------------------------------
    const mc = $('minimap'), mx = mc.getContext('2d'), SL = L.SLAB, SX = SL.halfX + 6, SZ = SL.halfZ + 6;
    const MS = Math.min(mc.width / (SX * 2), mc.height / (SZ * 2)), ox = mc.width / 2, oz = mc.height / 2;
    const wx = (x) => ox + x * MS, wz = (z) => oz + z * MS;
    const base = document.createElement('canvas'); base.width = mc.width; base.height = mc.height;
    (function paintBase() {
      const c = base.getContext('2d'); c.fillStyle = '#0d0f14'; c.fillRect(0, 0, base.width, base.height);
      c.fillStyle = '#243024'; c.fillRect(wx(-SL.halfX), wz(-SL.halfZ), SL.halfX * 2 * MS, SL.halfZ * 2 * MS);
      c.fillStyle = '#2f3b2c'; for (const lot of L.LOTS) { const r = L.lotRect(lot); c.fillRect(wx(r.minX), wz(r.minZ), (r.maxX - r.minX) * MS, (r.maxZ - r.minZ) * MS); }
      c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#5b6070';
      for (const r of D.simulate().roads) { c.lineWidth = r.width * MS * 0.9; c.beginPath(); r.pts.forEach((p, i) => (i ? c.lineTo(wx(p[0]), wz(p[1])) : c.moveTo(wx(p[0]), wz(p[1])))); if (r.closed) c.closePath(); c.stroke(); }
      c.fillStyle = '#243024'; c.beginPath(); c.arc(wx(0), wz(0), 11.5 * MS, 0, 7); c.fill();
    })();
    const pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], ray = new THREE.Raycaster(), gp = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
    let mapKey = '', mapAt = 0;
    if ($('btn-map')) {
      $('btn-map').onclick = () => {
        const on = !document.body.classList.contains('map-open');
        document.body.classList.toggle('map-open', on);
        $('btn-map').setAttribute('aria-pressed', String(on));
        $('btn-map').title = on ? 'Hide mini-map' : 'Show mini-map';
        if (on) drawMap(true); actions.resize && actions.resize();
      };
    }
    function drawMap(force) {
      if (document.body.classList.contains('photo')) return;
      if (V.phone && V.phone() && !document.body.classList.contains('map-open') && !force) return;
      const s = rig.s, q = quests.targetPoint(), key = [s.x.toFixed(1), s.z.toFixed(1), s.zoom.toFixed(3), s.az.toFixed(3), rig.mode, innerWidth, innerHeight].join('|');
      const pulse = q ? Math.floor(performance.now() / 120) : 0; if (!force && key === mapKey && !q) return; if (!force && key === mapKey && performance.now() - mapAt < 110) return; mapKey = key; mapAt = performance.now();
      mx.clearRect(0, 0, mc.width, mc.height); mx.drawImage(base, 0, 0);
      for (const id in recs) {
        const r = recs[id], rc = L.rectOf(r), vis = progress.isVisited(id), col = L.CATEGORIES[r.type].color;
        mx.globalAlpha = vis ? 1 : 0.38; mx.fillStyle = col; mx.fillRect(wx(rc.minX), wz(rc.minZ), Math.max(2, (rc.maxX - rc.minX) * MS), Math.max(2, (rc.maxZ - rc.minZ) * MS));
        if (vis) { mx.globalAlpha = 0.35; mx.strokeStyle = col; mx.lineWidth = 2; mx.strokeRect(wx(rc.minX) - 1, wz(rc.minZ) - 1, (rc.maxX - rc.minX) * MS + 2, (rc.maxZ - rc.minZ) * MS + 2); }
      }
      mx.globalAlpha = 1;
      // view footprint
      const cam = rig.camera; let ok = true;
      [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([a, b], i) => { ndc.set(a, b); ray.setFromCamera(ndc, cam); if (!ray.ray.intersectPlane(gp, hit)) ok = false; else pts[i].copy(hit); });
      if (ok) { mx.beginPath(); pts.forEach((p, i) => (i ? mx.lineTo(wx(p.x), wz(p.z)) : mx.moveTo(wx(p.x), wz(p.z)))); mx.closePath(); mx.fillStyle = 'rgba(255,255,255,0.07)'; mx.fill(); mx.strokeStyle = 'rgba(255,255,255,0.8)'; mx.lineWidth = 1.5; mx.stroke(); }
      if (q) { const r = 5 + (pulse % 8) * 0.8; mx.strokeStyle = '#d946ef'; mx.fillStyle = '#d946ef'; mx.lineWidth = 2; mx.beginPath(); mx.arc(wx(q[0]), wz(q[1]), r, 0, 7); mx.stroke(); mx.beginPath(); mx.arc(wx(q[0]), wz(q[1]), 3, 0, 7); mx.fill(); }
    }
    function mapJump(e) { const r = mc.getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width * mc.width - ox) / MS, z = ((e.clientY - r.top) / r.height * mc.height - oz) / MS; actions.flyTo(clamp(x, L.BOUNDS.minX, L.BOUNDS.maxX), clamp(z, L.BOUNDS.minZ, L.BOUNDS.maxZ), true); }
    let mdown = false; mc.addEventListener('pointerdown', (e) => { mdown = true; mc.setPointerCapture(e.pointerId); mapJump(e); e.stopPropagation(); });
    mc.addEventListener('pointermove', (e) => { if (mdown) mapJump(e); }); mc.addEventListener('pointerup', () => { mdown = false; }); mc.addEventListener('pointercancel', () => { mdown = false; });

    // ---- photo mode ---------------------------------------------------------------------------------------------------------------------------
    let photoOn = false, tiltBefore = false, chipTimer = 0;
    function setPhoto(on) {
      if (on === photoOn) return; photoOn = on; document.body.classList.toggle('photo', on);
      if (on) { tiltBefore = actions.getTilt(); actions.setTilt(true); $('photo-text').textContent = cfg.copy.photoHint; $('photo-chip').hidden = false; $('photo-chip').classList.add('show'); quests.photo(); poke(); closeAll(); }
      else { actions.setTilt(tiltBefore); $('photo-chip').hidden = true; clearTimeout(chipTimer); drawMap(true); }
      actions.resize();
    }
    function poke() { if (!photoOn) return; $('photo-chip').classList.add('show'); clearTimeout(chipTimer); chipTimer = setTimeout(() => $('photo-chip').classList.remove('show'), 3200); }
    window.addEventListener('pointermove', poke);
    $('btn-photo').onclick = () => setPhoto(!photoOn); $('photo-exit').onclick = () => setPhoto(false);
    $('photo-save').onclick = () => { sound.shutter(); actions.savePhoto(); };
    function closeAll() {
      openPop('sky', false); openPop('quests', false); overlays.setPanel && overlays.setPanel(false); $('help').hidden = true;
      document.body.classList.remove('more-open', 'stats-open');
      if (V.phone && V.phone()) { const side = $('sidebar'); if (side) { side.classList.remove('open'); document.body.classList.remove('side-open'); } }
      V.syncScrim && V.syncScrim();
    }
    if ($('scrim')) $('scrim').onclick = () => closeAll();
    if ($('stats-pill')) $('stats-pill').onclick = () => {
      const on = !document.body.classList.contains('stats-open');
      document.body.classList.toggle('stats-open', on);
      $('stats-pill').setAttribute('aria-expanded', String(on));
    };

    function ensureHandle(node) {
      if (!node || node.querySelector('.sheet-handle')) return;
      const bar = el('div', 'sheet-handle'); bar.setAttribute('aria-hidden', 'true'); node.insertBefore(bar, node.firstChild);
    }
    function bindSheet(node, closeFn) {
      if (!node) return; ensureHandle(node);
      let startY = 0, dy = 0, active = false;
      node.addEventListener('pointerdown', (e) => {
        if (!V.phone || !V.phone()) return;
        if (e.target.closest('input, textarea, select, button, a, .lrow, .wchip, .item, .chip, canvas, #sk-range')) return;
        const top = node.getBoundingClientRect().top;
        if (!e.target.closest('.sheet-handle, .ph, .side-head') && e.clientY > top + 40) return;
        active = true; startY = e.clientY; dy = 0; node.setPointerCapture(e.pointerId); node.classList.add('dragging');
      });
      node.addEventListener('pointermove', (e) => {
        if (!active) return; dy = Math.max(0, e.clientY - startY); node.style.transition = 'none'; node.style.transform = 'translateY(' + dy + 'px)';
      });
      const end = () => {
        if (!active) return; active = false; node.classList.remove('dragging'); node.style.transition = '';
        if (dy > 80) { node.style.transform = ''; closeFn(); } else node.style.transform = '';
        dy = 0;
      };
      node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
    }
    bindSheet($('sky'), () => openPop('sky', false));
    bindSheet($('quests'), () => openPop('quests', false));
    bindSheet($('help'), () => { $('help').hidden = true; V.syncScrim && V.syncScrim(); });
    bindSheet($('info'), () => actions.select && actions.select(null));
    bindSheet($('layers'), () => overlays.setPanel && overlays.setPanel(false));
    bindSheet($('sidebar'), () => { $('sidebar').classList.remove('open'); document.body.classList.remove('side-open'); V.syncScrim && V.syncScrim(); actions.resize && actions.resize(); });
    bindSheet($('quest'), () => { const st = quests.state(); questDismissed = st.active ? st.active.id : null; $('quest').hidden = true; });


    // ---- keys ----------------------------------------------------------------------------------------------------------------------------------
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return; if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'n') openPop('sky'); else if (k === 'j') openPop('quests'); else if (k === 'm') $('btn-sound').click(); else if (k === 'o') setPhoto(!photoOn);
      else if (k === ' ' && e.target.tagName !== 'BUTTON' && e.target.type !== 'checkbox') { actions.setLife(!life.enabled()); e.preventDefault(); }
      else if (k === 'escape') { if (photoOn) setPhoto(false); else if (!$('sky').hidden || !$('quests').hidden || document.body.classList.contains('more-open') || document.body.classList.contains('stats-open')) closeAll(); }
    });

    refreshStats(); renderBanner(); setLifeBtn();
    return { toast, refreshStats, drawMap, setLifeBtn, setSoundBtn, setPhoto, isPhoto: () => photoOn, renderSky, renderQuests, openPop, closeAll, fmtHour, dismissQuest: () => { const st = quests.state(); questDismissed = st.active ? st.active.id : null; $('quest').hidden = true; } };
  };
})();
