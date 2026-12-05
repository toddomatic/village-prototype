/* tour.js — a short first-time tour (move around, open a building, start training, read the numbers, keep track).
 * v8: the "read the numbers" step comes from the active theme (js/theme.js), so it says Customers / CSAT / Monthly sales, or nothing in the Classic town.
 * Shows once per browser (localStorage 'village.tour.v7'), can be replayed from Controls & help, has phone and desktop wording,
 * and places itself where it does not cover any open panel, sheet or the notification lane (which waits while it is open). */
(function () {
  const V = (window.Village = window.Village || {});
  const KEY = 'village.tour.v7';
  V.createTour = function ({ cfg, actions }) {
    const box = document.getElementById('tour'); if (!box) return { start() {}, stop() {}, active: () => false };
    let i = 0, on = false;
    const phone = () => !!(V.phone && V.phone()), touch = () => !!(V.touchy && V.touchy());
    const town = cfg.town.name;
    const themeSteps = () => { const t = (cfg.theme && cfg.theme.tour) || []; const lb = cfg.labels || {}; const fill = (x) => String(x).replace(/\{(population|happiness|budget)\}/g, (m, k) => (lb[k] || k).toLowerCase()); return t.map((x) => ({ t: x.t, b: fill(x.b) })); };
    const steps = () => [
      { t: 'Welcome to ' + town, b: touch() ? 'Drag with one finger to look around, pinch to zoom, and twist two fingers to turn the view.' : 'Drag to look around, scroll to zoom, and right-drag (or Shift-drag) to turn the view.' },
      { t: 'Open a building', b: (touch() ? 'Tap' : 'Click') + ' any building to see its card. You can also pick one from the ☰ list' + (touch() ? '.' : ', or press B for a plain list.'), wait: 'select' },
      { t: 'Start training', b: 'Each open building is a module. Start training on its card opens the practice session, and finishing it counts toward your course.' },
      ...themeSteps(),
      { t: 'Keep track', b: (actions.progressText ? actions.progressText() + '. ' : '') + 'Quests & progress shows where you’re up to. You can replay this tour from Controls & help any time.' },
    ];
    const $ = (s) => box.querySelector(s);
    function blockers() {
      const out = [];
      for (const sel of ['#topbar', '#statsbar', '#stats-pill', '#dock', '#info', '#sidebar.open', '#layers', '#sky', '#quests', '#help', '#quest', '#mapbox', '#activity', '#scenario', '#a11y', '#toasts .toast']) {
        const e = document.querySelector(sel); if (!e || e.hidden) continue;
        const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) continue;
        const r = e.getBoundingClientRect(); if (r.width > 2 && r.height > 2) out.push(r);
      }
      if (document.body.classList.contains('more-open')) { const c = document.querySelector('#topbar .controls'); if (c) out.push(c.getBoundingClientRect()); }
      return out;
    }
    function place() {
      if (!on) return;
      const w = box.offsetWidth, hgt = box.offsetHeight, vw = innerWidth, vh = innerHeight, pad = 10, bl = blockers();
      const hit = (x, y) => bl.some((r) => x < r.right && x + w > r.left && y < r.bottom && y + hgt > r.top);
      const dock = document.getElementById('dock'), dr = dock && dock.getBoundingClientRect();
      const top0 = Math.max(...bl.filter((r) => r.top < vh * 0.3).map((r) => r.bottom), 0) + pad;
      const cands = [];
      const cx = (vw - w) / 2;
      cands.push([cx, (dr && dr.height ? dr.top : vh) - hgt - pad]);
      cands.push([cx, top0]);
      for (let y = top0; y < vh - hgt; y += 24) { cands.push([cx, y]); cands.push([pad, y]); cands.push([vw - w - pad, y]); }
      const ok = cands.find(([x, y]) => y >= pad && y + hgt <= vh - pad && x >= 0 && !hit(x, y)) || cands[0];
      box.style.left = Math.round(ok[0]) + 'px'; box.style.top = Math.round(ok[1]) + 'px';
    }
    function render() {
      const S = steps(), s = S[i];
      $('#tour-step').textContent = 'Step ' + (i + 1) + ' of ' + S.length;
      $('#tour-title').textContent = s.t; $('#tour-text').textContent = s.b;
      $('#tour-back').hidden = i === 0;
      $('#tour-next').textContent = i === S.length - 1 ? 'Let’s go' : 'Next';
      const dots = box.querySelector('.tour-dots'); if (dots) { while (dots.children.length < S.length) dots.appendChild(document.createElement('i')); while (dots.children.length > S.length) dots.lastChild.remove(); }
      box.querySelectorAll('.tour-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
      requestAnimationFrame(place);
    }
    function start(force) {
      if (V.EMBED) return false;
      if (!force) { let seen = false; try { seen = localStorage.getItem(KEY) === '1'; } catch (e) { /* ignore */ } if (seen || window.__villageNoTour) return false; }
      i = 0; on = true; box.hidden = false; document.body.classList.add('tour-open'); render();
      setTimeout(() => { const n = $('#tour-next'); if (n && on) n.focus({ preventScroll: true }); }, 60);
      return true;
    }
    function stop() {
      if (!on) return; on = false; box.hidden = true; document.body.classList.remove('tour-open');
      try { localStorage.setItem(KEY, '1'); } catch (e) { /* ignore */ }
      if (actions.onClose) actions.onClose();
    }
    $('#tour-next').onclick = () => { if (i >= steps().length - 1) stop(); else { i++; render(); } };
    $('#tour-back').onclick = () => { if (i > 0) { i--; render(); } };
    $('#tour-skip').onclick = () => stop();
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } });
    window.addEventListener('resize', () => requestAnimationFrame(place));
    const mo = new MutationObserver(() => requestAnimationFrame(place));
    ['info', 'sidebar', 'layers', 'sky', 'quests', 'help', 'quest', 'a11y'].forEach((id) => { const n = document.getElementById(id); if (n) mo.observe(n, { attributes: true, attributeFilter: ['hidden', 'class'] }); });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return {
      start, stop, active: () => on, step: () => i, place,
      /** step 2 moves on by itself once a building is opened */
      notify(ev) { if (on && ev === 'select' && steps()[i].wait === 'select') { i++; render(); } },
    };
  };
})();
