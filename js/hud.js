/* hud.js — the "game" surface: town stats bar, quest banner, dock (quests / sky / life / sound),
 * sky & weather panel, quests + course progress panel, mini-map and toasts. DOM only (no three.js).
 * Numbers come from the overlay simulation + town-config.js, so the bar always agrees with the layers.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const fmtHour = (h) => { h = ((h % 24) + 24) % 24; let H = Math.floor(h), M = Math.floor((h - H) * 60); const ap = H >= 12 ? 'PM' : 'AM'; H = H % 12 || 12; return `${H}:${String(M).padStart(2, '0')} ${ap}`; };
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => (Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : Math.abs(v) >= 1000 ? '$' + (v / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : 1) + 'k' : '$' + Math.round(v));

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
    // v8 sales theme: sales this month against the goal (customers and business seats earn, exploring accounts adds a bonus)
    const goal = E.monthlyGoal > 0 ? E.monthlyGoal : 500000, sales = pop * E.taxPerResident + workers * E.taxPerWorker + explored * E.visitBonus;
    return { population: pop, workers, happiness, income, upkeep, net, balance, explored, total, sales, goal, goalPct: Math.round(sales / goal * 100) };
  };

  V.createHUD = function (o) {
    const { recs, rig, env, life, overlays, progress, quests, sound, actions } = o, course = o.course || null, cfg = o.cfg || V.townConfig.data, L = V.layout;
    const D = V.overlayData;

    // ---- notifications: one-line lane under the top chrome, queued, never stacked -----------------
    const ICONS = { visit: '✓', quest: '✦', level: '★', info: '◐', pause: '❚❚', reset: '↺', module: '◆', course: '★' };
    const activityLog = [];
    let toastQueue = [], toastCurrent = null, toastTimer = 0, xpAnim = 0;

    function visibleEl(e) {
      if (!e || e.hidden) return false;
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    }
    function rectOf(e) { return e.getBoundingClientRect(); }
    function overlaps(a, b, pad) {
      pad = pad || 0;
      return a.left < b.right - pad && a.right > b.left + pad && a.top < b.bottom - pad && a.bottom > b.top + pad;
    }
    function chromeBlockers() {
      const list = [];
      const add = (e) => { if (visibleEl(e)) list.push(rectOf(e)); };
      add($('topbar')); add($('stats-pill')); add($('statsbar')); add($('activity'));
      if (document.body.classList.contains('more-open')) add(document.querySelector('#topbar .controls'));
      ['info', 'layers', 'sky', 'quests', 'help', 'quest', 'dock', 'tour', 'a11y'].forEach((id) => add($(id)));
      const side = $('sidebar'); if (side && side.classList.contains('open')) add(side);
      return list;
    }
    let placing = false;
    function placeLane() {
      if (placing) return;
      const lane = $('toasts'); if (!lane) return;
      placing = true;
      try {
      const chip = lane.querySelector('.toast');
      const vw = innerWidth, vh = innerHeight, pad = 8;
      const sat = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0;
      let topMin = Math.max(pad, sat + pad);
      for (const sel of ['#topbar', '#stats-pill', '#statsbar', '#activity']) {
        const e = document.querySelector(sel);
        if (visibleEl(e) && !(sel === '#stats-pill' && e.classList.contains('lane-docked'))) {
          topMin = Math.max(topMin, rectOf(e).bottom + pad);
        }
      }
      if (document.body.classList.contains('more-open')) {
        const c = document.querySelector('#topbar .controls');
        if (visibleEl(c)) topMin = Math.max(topMin, rectOf(c).bottom + pad);
      }
      // Measure the chip; fall back to a compact one-line size.
      const cw = Math.min(chip ? Math.max(chip.offsetWidth, 160) : 280, vw - 16);
      const ch = chip ? Math.max(chip.offsetHeight, 32) : 36;
      const at = (top, sx) => ({ left: vw / 2 - cw / 2 + sx, right: vw / 2 + cw / 2 + sx, top, bottom: top + ch, width: cw, height: ch });
      const blockers = chromeBlockers();
      const hits = (r) => blockers.filter((b) => overlaps(r, b, 1));
      let top = topMin, shiftX = 0, docked = false;
      let h = hits(at(top, 0));
      if (h.length) {
        const below = Math.max(top, ...h.map((b) => b.bottom + pad));
        if (below + ch <= vh * 0.36 && hits(at(below, 0)).length === 0) {
          top = below;
        } else {
          const sheets = h.filter((b) => b.bottom >= vh - 8);
          if (sheets.length) {
            const above = Math.min(...sheets.map((b) => b.top - pad - ch));
            if (above >= sat + pad && hits(at(Math.max(topMin, above) === above ? above : topMin, 0)).length === 0 && above + ch <= vh * 0.4) {
              top = above;
            } else if (visibleEl($('stats-pill')) && !document.body.classList.contains('stats-open')) {
              // Landscape / tight gap: borrow the pill's slot so we never sit on a sheet.
              docked = true;
              const pr = rectOf($('stats-pill'));
              top = pr.top; shiftX = 0;
            }
          } else {
            // Side panels (help, layers, sidebar): shift horizontally to a gap.
            const mid = vw / 2;
            const leftBound = Math.max(pad, ...h.filter((b) => b.left < mid).map((b) => b.right + pad));
            const rightBound = Math.min(vw - pad, ...h.filter((b) => b.right > mid).map((b) => b.left - pad));
            const tryLeft = leftBound + cw / 2 - mid;
            const tryRight = rightBound - cw / 2 - mid;
            if (leftBound + cw <= vw - pad && hits(at(top, tryLeft)).length === 0) shiftX = tryLeft;
            else if (rightBound - cw >= pad && hits(at(top, tryRight)).length === 0) shiftX = tryRight;
            else if (below + ch < vh * 0.4) top = below;
          }
        }
      }
      // Keep the chip fully above any bottom sheet (so it never covers info / layers / quests).
      const allBlockers = chromeBlockers();
      const bottomSheets = allBlockers.filter((b) => b.bottom >= vh - 8);
      const topbarEl = $('topbar');
      const floor = (visibleEl(topbarEl) ? rectOf(topbarEl).bottom : sat) + 2;
      if (bottomSheets.length) {
        const cap = Math.min.apply(null, bottomSheets.map((b) => b.top)) - 1;
        if (cap - ch >= floor) {
          top = Math.min(Math.max(top, floor), cap - ch);
          const pill = $('stats-pill');
          if (visibleEl(pill) && !document.body.classList.contains('stats-open') && overlaps(at(top, shiftX), rectOf(pill), 1)) docked = true;
        } else if (visibleEl($('stats-pill')) && !document.body.classList.contains('stats-open')) {
          docked = true;
          top = floor; // never climb into the top bar
          shiftX = 0;
        }
      }
      top = Math.max(top, floor);
      if ($('stats-pill')) $('stats-pill').classList.toggle('lane-docked', !!docked);
      lane.style.top = Math.max(sat + pad, top) + 'px';
      lane.style.bottom = 'auto';
      lane.style.left = '50%';
      lane.style.transform = 'translateX(' + (shiftX ? 'calc(-50% + ' + Math.round(shiftX) + 'px)' : '-50%') + ')';
      const ready = !chip || chip.offsetWidth >= 8;
      top = Math.max(sat + pad, top);
      lane.style.top = top + 'px';
      // After layout (and any chip transform), push fully below the top bar.
      if (chip && visibleEl(topbarEl)) {
        const tr = chip.getBoundingClientRect(), br = rectOf(topbarEl);
        if (tr.top < br.bottom - 1) {
          top += (br.bottom + 2) - tr.top;
          lane.style.top = top + 'px';
        }
      }
      const pill = $('stats-pill');
      if (chip && visibleEl(pill) && !document.body.classList.contains('stats-open') && overlaps(chip.getBoundingClientRect(), rectOf(pill), 1)) {
        docked = true;
        pill.classList.add('lane-docked');
      }
      if ($('stats-pill')) $('stats-pill').classList.toggle('lane-docked', !!docked);
      const blockersNow = chromeBlockers();
      const finalHits = (chip && ready) ? blockersNow.filter((b) => overlaps(chip.getBoundingClientRect(), b, 1)) : [];
      lane.style.visibility = (ready && finalHits.length) ? 'hidden' : '';
      placeActivity();
      } finally { placing = false; }
    }
    function placeActivity() {
      const box = $('activity'); if (!box || box.hidden) return;
      const vw = innerWidth, pad = 8;
      let top = pad;
      const pill = $('stats-pill'), bar = $('statsbar');
      if (visibleEl(bar)) top = Math.max(top, rectOf(bar).bottom + 6);
      else if (visibleEl(pill) && !pill.classList.contains('lane-docked')) top = Math.max(top, rectOf(pill).bottom + 6);
      else {
        const tb = $('topbar'); if (visibleEl(tb)) top = Math.max(top, rectOf(tb).bottom + 6);
      }
      box.style.top = top + 'px';
      box.style.left = '50%';
      box.style.transform = 'translateX(-50%)';
      box.style.width = Math.min(360, vw - 16) + 'px';
    }
    function chipText(item) {
      if (item.line) return item.line;
      if (item.kind === 'visit') return 'Explored ' + item.title + (item.xp ? ' · +' + item.xp + ' XP' : '');
      if (item.kind === 'level') return 'Level up — ' + String(item.title || '').replace(/^(level up[—:-]\s*)+/i, '');
      if (item.kind === 'quest') {
        const core = String(item.title || '').replace(/^(quest complete:\s*)+/i, '').trim();
        return 'Quest complete: ' + core + (item.xp ? ' · +' + item.xp + ' XP' : '');
      }
      return item.title || item.detail || '';
    }
    function addLog(item) {
      activityLog.unshift({ at: Date.now(), kind: item.kind || 'info', icon: item.icon || ICONS[item.kind] || '✦', title: chipText(item), detail: item.detail || '' });
      if (activityLog.length > 24) activityLog.pop();
      renderActivity();
    }
    function renderActivity() {
      const list = $('activity-list'); if (!list) return;
      list.innerHTML = '';
      if (!activityLog.length) {
        const li = el('li', 'empty', 'Nothing yet. Wander the town and your finds will land here.');
        list.appendChild(li);
      } else {
        activityLog.forEach((row) => {
          const li = el('li', 'act-' + row.kind, `<i>${row.icon}</i><span><b>${row.title}</b>${row.detail ? '<small>' + row.detail + '</small>' : ''}</span>`);
          list.appendChild(li);
        });
      }
      const foot = $('activity-foot');
      if (foot) foot.style.display = (V.phone && V.phone()) ? '' : '';
      placeActivity();
    }
    function setActivityOpen(on) {
      const box = $('activity'); if (!box) return;
      const phone = V.phone && V.phone();
      if (phone) on = !!document.body.classList.contains('stats-open');
      box.hidden = !on;
      document.body.classList.toggle('activity-open', on && !phone);
      if (on) { renderActivity(); placeActivity(); }
      placeLane();
    }
    function pulseXP(fromCount, toCount, total) {
      const pill = $('pill-xp'), st = $('st-explored'), bar = $('st-xp'), wrap = $('stats-pill');
      [bar, wrap, pill, st].forEach((n) => { if (n) { n.classList.remove('pulse-xp'); void n.offsetWidth; n.classList.add('pulse-xp'); } });
      const fmtPill = (n) => n + '/' + total;
      const fmtBar = (n) => n + ' / ' + total;
      const t0 = performance.now(); cancelAnimationFrame(xpAnim);
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / 550);
        const v = Math.round(fromCount + (toCount - fromCount) * k);
        if (pill) pill.textContent = fmtPill(v);
        if (st) st.textContent = fmtBar(v);
        if (k < 1) xpAnim = requestAnimationFrame(tick);
      };
      xpAnim = requestAnimationFrame(tick);
      setTimeout(() => { [bar, wrap, pill, st].forEach((n) => n && n.classList.remove('pulse-xp')); }, 1200);
    }
    function pulseLevel() {
      const wrap = $('stats-pill'), bar = $('st-xp'), lv = $('st-level');
      [wrap, bar, lv].forEach((n) => { if (n) { n.classList.remove('level-up'); void n.offsetWidth; n.classList.add('level-up'); } });
      setTimeout(() => { [wrap, bar, lv].forEach((n) => n && n.classList.remove('level-up')); }, 1600);
    }
    function flashBadge(xp) {
      const bd = $('info-badge'); if (!bd) return;
      bd.hidden = false; bd.classList.add('fresh');
      if (xp) { bd.dataset.flashXp = String(xp); bd.textContent = '✓ Explored · +' + xp + ' XP'; }
      else bd.textContent = '✓ Explored';
      setTimeout(() => {
        if (!bd.isConnected) return;
        delete bd.dataset.flashXp; bd.classList.remove('fresh');
        if (bd.textContent.indexOf('Explored') >= 0) bd.textContent = '✓ Explored';
      }, 2500);
    }
    function clearToasts() {
      clearTimeout(toastTimer); toastTimer = 0; toastQueue = []; toastCurrent = null;
      const lane = $('toasts');
      if (lane) { lane.innerHTML = ''; lane.style.visibility = ''; }
      if ($('stats-pill')) $('stats-pill').classList.remove('lane-docked');
    }
    function dismissChip() {

      clearTimeout(toastTimer); toastTimer = 0;
      const lane = $('toasts'); const t = toastCurrent && toastCurrent.el;
      toastCurrent = null;
      if ($('stats-pill')) $('stats-pill').classList.remove('lane-docked');
      if (t) {
        t.classList.remove('in');
        setTimeout(() => { t.remove(); pumpToast(); placeLane(); }, 280);
      } else pumpToast();
    }
    function pumpToast() {
      if (toastCurrent) return;
      if (document.body.classList.contains('tour-open')) { clearTimeout(pumpToast.hold); pumpToast.hold = setTimeout(pumpToast, 700); return; } // the tour has the floor
      const item = toastQueue.shift();
      if (!item) { placeLane(); return; }
      const lane = $('toasts'); if (!lane) return;
      lane.innerHTML = '';
      const t = el('button', 'toast ' + (item.kind || 'info'), `<i>${item.icon || ICONS[item.kind] || '✦'}</i><span>${chipText(item)}</span>`);
      t.type = 'button'; t.setAttribute('aria-label', 'Dismiss notification');
      lane.appendChild(t);
      item.el = t; toastCurrent = item;
      let startX = 0, dx = 0, swiping = false;
      const onDown = (e) => { swiping = true; startX = (e.touches ? e.touches[0].clientX : e.clientX); dx = 0; t.setPointerCapture && e.pointerId && t.setPointerCapture(e.pointerId); };
      const onMove = (e) => { if (!swiping) return; const x = (e.touches ? e.touches[0].clientX : e.clientX); dx = x - startX; t.style.transition = 'none'; t.style.transform = 'translateX(' + dx + 'px)'; t.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 140)); };
      const onUp = () => {
        if (!swiping) return; swiping = false; t.style.transition = '';
        if (Math.abs(dx) > 56) dismissChip();
        else { t.style.transform = ''; t.style.opacity = ''; dismissChip(); }
      };
      t.addEventListener('pointerdown', onDown);
      t.addEventListener('pointermove', onMove);
      t.addEventListener('pointerup', onUp);
      t.addEventListener('pointercancel', () => { swiping = false; t.style.transform = ''; t.style.opacity = ''; });
      requestAnimationFrame(() => { t.classList.add('in'); placeLane(); requestAnimationFrame(placeLane); });
      setTimeout(placeLane, 50);
      toastTimer = setTimeout(dismissChip, item.ms || 2500);
    }
    function notify(opts) {
      const item = Object.assign({ kind: 'info', ms: 2500 }, opts || {});
      if (!item.icon) item.icon = ICONS[item.kind] || '✦';
      addLog(item);
      const skipLane = item.silent || item.kind === 'visit';
      if (!skipLane) { toastQueue.push(item); pumpToast(); }
      else placeLane();
      return item;
    }
    /** Back-compat: html string + kind + duration. */
    function toast(html, kind, ms) {
      if (html && typeof html === 'object') return notify(html);
      const tmp = document.createElement('div'); tmp.innerHTML = html == null ? '' : String(html);
      const title = (tmp.querySelector('b') && tmp.querySelector('b').textContent) || (tmp.textContent || '').trim();
      const em = tmp.querySelector('em'); const small = tmp.querySelector('small');
      const xp = em ? parseInt(em.textContent.replace(/[^\d]/g, ''), 10) : 0;
      let k = kind || 'info';
      if (!kind && /paused the living town/i.test(title)) k = 'pause';
      if (!kind && /progress cleared/i.test(title)) k = 'reset';
      if (!kind && /level up/i.test(title)) k = 'level';
      return notify({ kind: k, title, xp: xp || undefined, detail: small ? small.textContent.trim() : '', ms: ms || 2500 });
    }
    window.addEventListener('resize', () => { placeLane(); placeActivity(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { placeLane(); placeActivity(); }, 60));

    // ---- stats bar ---------------------------------------------------------------------------------------------------------
    let prev = {};
    function setNum(id, text, key) { const b = $(id).querySelector('b'); if (b.textContent !== text) { b.textContent = text; if (key && prev[key] != null && prev[key] !== text) { $(id).classList.remove('pulse'); void $(id).offsetWidth; $(id).classList.add('pulse'); } } prev[key] = text; }
    // custom stat labels from the admin (Town tab): Population / Happiness / Budget by default
    const TH = cfg.theme || (V.theme && V.theme.current) || { stats: {}, labels: {} }, goalMode = !!(TH.stats.budget && TH.stats.budget.mode === 'goal');
    (function applyLabels() {
      const lb = cfg.labels || {}, set = (id, t) => { if ($(id) && t) $(id).textContent = t; }, tip = (id, t) => { if ($(id) && t) $(id).title = t; }, st = TH.stats || {};
      const short = (k) => (st[k] && st[k].short && !(lb[k] && lb[k] !== TH.labels[k]) ? st[k].short : (lb[k] || '').toLowerCase().slice(0, 10));
      set('lbl-pop', lb.population); set('lbl-happy', lb.happiness); set('lbl-budget', lb.budget); set('pill-lbl-pop', short('population')); set('pill-lbl-happy', short('happiness'));
      tip('st-pop', st.population && st.population.tip); tip('st-happy', st.happiness && st.happiness.tip); tip('st-budget', st.budget && st.budget.tip);
      if (lb.modules) set('lbl-course', lb.modules);
      $('st-budget').classList.toggle('goal', goalMode);
    })();
    function courseText() { const c = course.counts(); return (cfg.copy.courseProgress || '{done} of {total} modules complete').replace('{done}', c.done).replace('{total}', c.total); }
    function refreshCourse() {
      const box = $('st-course'); if (!box) return;
      const c = course ? course.counts() : { total: 0 };
      box.hidden = !c.total; if (!c.total) return;
      $('st-modules').textContent = c.done + ' / ' + c.total; box.querySelector('u').style.width = Math.round(c.done / c.total * 100) + '%';
      box.title = courseText() + (c.met ? ' · course complete' : '') + ' — click for details'; box.classList.toggle('met', !!c.met);
      box.setAttribute('aria-label', 'Course: ' + courseText());
      if (!$('quests').hidden) renderQuests();
    }
    function refreshStats() {
      const s = V.townStats(progress, cfg), es = env.state(), now = new Date(), lv = progress.level();
      setNum('st-pop', s.population.toLocaleString('en-US'), 'pop');
      setNum('st-happy', Math.round(s.happiness) + '%', 'happy'); $('st-happy').querySelector('u').style.width = Math.round(s.happiness) + '%';
      const em = $('st-budget').querySelector('em');
      if (goalMode) { setNum('st-budget', money(s.sales) + ' of ' + money(s.goal), 'bud'); em.textContent = s.goalPct + '% of goal'; em.className = 'goalpct'; $('st-budget').style.setProperty('--goal', Math.min(100, s.goalPct) + '%'); }
      else { setNum('st-budget', money(s.balance), 'bud'); em.textContent = (s.net >= 0 ? '▲ ' : '▼ ') + money(Math.abs(s.net)) + '/mo'; em.className = s.net >= 0 ? 'up' : 'down'; }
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
      const head = el('div', 'ph', `<h2>Quests &amp; progress</h2><span>${lv.title} · ${lv.xp} XP${lv.to ? ' · next at ' + lv.to : ''}</span>`); const x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close quests'); x.onclick = () => openPop('quests', false); head.appendChild(x); QP.appendChild(head);
      if (course && course.counts().total) {
        const c = course.counts(), nx = course.next(), title = (cfg.course && cfg.course.title) || 'Your course';
        const cp = el('div', 'prog course-prog');
        cp.appendChild(el('h3', '', esc(title)));
        cp.appendChild(el('div', '', `<b>${c.done}</b> of ${c.total} modules complete${c.met ? ' · all done, nicely played' : ''}`));
        cp.appendChild(el('i', 'bar', `<u style="width:${Math.round(c.done / c.total * 100)}%"></u>`));
        if (!c.met && nx && recs[nx]) {
          const go = el('button', 'ghost next-mod', 'Next up: ' + esc(recs[nx].name) + ' →'); go.type = 'button';
          go.onclick = () => { openPop('quests', false); actions.select && actions.select(nx); }; cp.appendChild(go);
        }
        QP.appendChild(cp);
      }
      const pr = el('div', 'prog', `<div><b>${s.explored}</b> of ${s.total} places explored</div><i class="bar"><u style="width:${Math.round(s.explored / s.total * 100)}%"></u></i>`); QP.appendChild(pr);
      if (activityLog.length) {
        const rec = el('div', 'act-mini'); rec.appendChild(el('h3', '', 'Recent activity'));
        activityLog.slice(0, 5).forEach((row) => rec.appendChild(el('div', 'act-row', `<i>${row.icon}</i><span>${row.title}</span>`)));
        QP.appendChild(rec);
      }
      const list = el('div', 'qlist');
      for (const it of st.list) {
        const row = el('div', 'qrow' + (it.done ? ' done' : '') + (it.active ? ' active' : ''), `<i>${it.done ? '✓' : it.active ? '✦' : '○'}</i><span><b>${it.q.title}</b><small>${it.done ? it.q.done : it.q.intro}</small></span><em>+${it.q.xp}</em>`);
        list.appendChild(row);
      }
      QP.appendChild(list);
      const foot = el('div', 'pf'); const msg = el('small', '', 'Saved on this device. ' + (s.explored === s.total ? cfg.copy.allVisited : 'Click buildings to light them up.'));
      const rs = el('button', 'ghost', 'Reset progress'); let armed = 0;
      rs.onclick = () => { if (!armed) { armed = 1; rs.textContent = 'Really reset?'; rs.classList.add('warn'); setTimeout(() => { armed = 0; rs.textContent = 'Reset progress'; rs.classList.remove('warn'); }, 3500); } else { armed = 0; progress.reset(); quests.reset(); toast('Progress cleared. Fresh start, ' + cfg.town.name + ' is all yours again.', ''); renderQuests(); } };
      foot.append(msg, rs); QP.appendChild(foot);
    }
    if ($('st-course')) $('st-course').onclick = () => openPop('quests');
    $('btn-quests').onclick = () => openPop('quests'); $('btn-sky').onclick = () => openPop('sky'); $('st-time').onclick = () => openPop('sky'); $('st-xp').onclick = () => { if (V.phone && V.phone()) { $('stats-pill') && $('stats-pill').click(); } else { const on = $('activity') && $('activity').hidden; setActivityOpen(on); } };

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
      if (V.phone && V.phone() && !document.body.classList.contains('map-open') && !force) return;
      const s = rig.s, q = quests.targetPoint(), key = [s.x.toFixed(1), s.z.toFixed(1), s.zoom.toFixed(3), s.az.toFixed(3), rig.mode, innerWidth, innerHeight].join('|');
      const pulse = q ? Math.floor(performance.now() / 120) : 0; if (!force && key === mapKey && !q) return; if (!force && key === mapKey && performance.now() - mapAt < 110) return; mapKey = key; mapAt = performance.now();
      mx.clearRect(0, 0, mc.width, mc.height); mx.drawImage(base, 0, 0);
      for (const id in recs) {
        const r = recs[id], rc = L.rectOf(r), vis = progress.isVisited(id), soon = r.status === 'soon', col = soon ? '#5b5b6b' : L.CATEGORIES[r.type].color;
        mx.globalAlpha = soon ? 0.5 : vis ? 1 : 0.38; mx.fillStyle = col; mx.fillRect(wx(rc.minX), wz(rc.minZ), Math.max(2, (rc.maxX - rc.minX) * MS), Math.max(2, (rc.maxZ - rc.minZ) * MS));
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

    function closeAll() {
      openPop('sky', false); openPop('quests', false); overlays.setPanel && overlays.setPanel(false); $('help').hidden = true;
      if (window.VillageApp && VillageApp.ui && VillageApp.ui.closeScenario) VillageApp.ui.closeScenario();
      document.body.classList.remove('more-open', 'stats-open', 'activity-open', 'scenario-open');
      if ($('stats-pill')) $('stats-pill').classList.remove('lane-docked');
      if ($('activity') && !(V.phone && V.phone() && document.body.classList.contains('stats-open'))) $('activity').hidden = true;
      if (V.phone && V.phone()) { const side = $('sidebar'); if (side) { side.classList.remove('open'); document.body.classList.remove('side-open'); } }
      V.syncScrim && V.syncScrim(); placeLane();
    }
    if ($('scrim')) $('scrim').onclick = () => closeAll();
    if ($('stats-pill')) $('stats-pill').onclick = () => {
      const on = !document.body.classList.contains('stats-open');
      document.body.classList.toggle('stats-open', on);
      $('stats-pill').setAttribute('aria-expanded', String(on));
      setActivityOpen(on);
    };
    if ($('activity')) {
      const go = el('button', 'ghost act-link', 'Quests & progress');
      go.onclick = (e) => { e.stopPropagation(); setActivityOpen(false); openPop('quests', true); };
      const foot = el('div', 'act-foot'); foot.id = 'activity-foot'; foot.appendChild(go);
      $('activity').appendChild(foot);
      renderActivity();
    }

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
      if (k === 'n') openPop('sky'); else if (k === 'j') openPop('quests'); else if (k === 'm') $('btn-sound').click();
      else if (k === ' ' && e.target.tagName !== 'BUTTON' && e.target.type !== 'checkbox') { actions.setLife(!life.enabled()); e.preventDefault(); }
      else if (k === 'escape') { if (document.body.classList.contains('tour-open')) return; if ($('scenario') && !$('scenario').hidden && window.VillageApp && VillageApp.ui && VillageApp.ui.closeScenario) VillageApp.ui.closeScenario(); else if (!$('sky').hidden || !$('quests').hidden || document.body.classList.contains('more-open') || document.body.classList.contains('stats-open') || document.body.classList.contains('activity-open')) closeAll(); }
    });

    refreshStats(); renderBanner(); setLifeBtn(); refreshCourse();
    return { toast, notify, pulseXP, pulseLevel, flashBadge, placeLane, clearToasts, activityLog: () => activityLog.slice(), setActivityOpen, refreshStats, drawMap, setLifeBtn, setSoundBtn, refreshCourse, renderSky, renderQuests, openPop, closeAll, fmtHour, dismissQuest: () => { const st = quests.state(); questDismissed = st.active ? st.active.id : null; $('quest').hidden = true; } };
  };
})();
