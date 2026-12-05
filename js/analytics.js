/* analytics.js — anonymous usage counts, only when the admin switches them on AND the town is hosted on a server with
 * api/events.php (DreamHost). Never on file://, GitHub Pages or inside the admin preview.
 *
 * What is sent: event kind (visit · scenario_start · module_complete · course_complete), building id, an optional score,
 * and a random id for this browser tab's visit (so drop-off can be counted). No names, no emails, no IP stored by us.
 * Inside an LMS the learner id is only added if the admin turned on "Include the LMS learner ID" (the server stores a hash).
 */
(function () {
  const V = (window.Village = window.Village || {});
  V.createAnalytics = function ({ cfg, lms }) {
    const A = (cfg || V.townConfig.data).analytics || {};
    const off = { enabled: false, track() {}, flush() {}, queue: () => [] };
    if (!A.enabled || V.EMBED || location.protocol === 'file:' || /\.github\.io$/i.test(location.hostname) || window.__villageNoAnalytics) return off;
    const url = A.endpoint || 'api/events.php';
    let sid = '';
    try { sid = sessionStorage.getItem('village.sid') || ''; } catch (e) { /* ignore */ }
    if (!/^[a-z0-9]{16}$/.test(sid)) { sid = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); try { sessionStorage.setItem('village.sid', sid); } catch (e) { /* ignore */ } }
    let learner = '';
    if (A.includeLearnerId && lms && lms.mode !== 'local') { try { learner = String(lms.load().learnerId || '').slice(0, 120); } catch (e) { learner = ''; } }
    let q = [], timer = 0, ready = null;
    // Ask the server once whether it is collecting (config.php can switch it off); stay silent if it is not a Village server.
    function probe() {
      if (ready) return ready;
      ready = fetch(url + (url.includes('?') ? '&' : '?') + 'ping=1', { cache: 'no-store', credentials: 'omit' })
        .then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null)).then((j) => !!(j && j.api === 'village-events' && j.collecting)).catch(() => false);
      return ready;
    }
    function flush(beacon) {
      if (!q.length) return; const batch = q.splice(0, 50);
      const body = JSON.stringify({ v: 1, sid, learner: learner || undefined, events: batch });
      probe().then((ok) => {
        if (!ok) { q = []; return; }
        if (beacon && navigator.sendBeacon) navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
        else fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(() => {});
      });
    }
    function track(kind, building, extra) {
      const e = { k: kind, b: building || '', t: Math.round(Date.now() / 1000) };
      if (extra && typeof extra.score === 'number') e.s = Math.round(extra.score);
      q.push(e); clearTimeout(timer); timer = setTimeout(() => flush(false), 3000);
    }
    window.addEventListener('pagehide', () => flush(true));
    probe();
    return { enabled: true, track, flush, queue: () => q.slice(), sid };
  };
})();
