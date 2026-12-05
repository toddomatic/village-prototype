/* scorm.js — talks to an LMS when the town runs inside one, and falls back to localStorage when it doesn't.
 *
 * The whole town is ONE SCORM course (a single SCO). This file only knows how to find the LMS and read/write a handful of
 * values; course.js decides what they mean. Supports SCORM 1.2 (window.API) and SCORM 2004 (window.API_1484_11), found by
 * walking up the parent frames and then the opener's frames, the way the ADL reference code does.
 *
 *   const lms = Village.createLMS({ prefer: '1.2' | '2004', storageKey });
 *   lms.mode           'scorm12' | 'scorm2004' | 'local'
 *   lms.load()         -> { suspend, location, entry, learnerId, status }
 *   lms.save({ suspend, location })                 (cheap; commit() pushes it to the LMS)
 *   lms.report({ complete, passed, score, progress })   passed: true | false | null (no mastery score)
 *   lms.commit()  lms.finish()                       finish() is also called on pagehide / unload, once.
 */
(function () {
  const V = (window.Village = window.Village || {});

  function findIn(win, name) {
    let w = win;
    for (let hops = 0; w && hops < 12; hops++) {
      try { if (w[name] && typeof w[name] === 'object') return w[name]; } catch (e) { return null; } // cross-origin parent: stop
      let p = null; try { p = w.parent; } catch (e) { p = null; }
      if (!p || p === w) break;
      w = p;
    }
    return null;
  }
  /** API search: this window and its parents, then the opener (and its parents). */
  function locate(prefer) {
    const names = prefer === '2004' ? ['API_1484_11', 'API'] : ['API', 'API_1484_11'];
    for (const name of names) {
      let api = findIn(window, name);
      if (!api) { try { if (window.opener) api = findIn(window.opener, name); } catch (e) { api = null; } }
      if (!api) { try { if (window.top && window.top.opener) api = findIn(window.top.opener, name); } catch (e) { api = null; } }
      if (api) return { api, version: name === 'API' ? '1.2' : '2004' };
    }
    return null;
  }
  const pad = (n, w) => String(Math.floor(n)).padStart(w, '0');
  function time12(sec) { sec = Math.max(0, sec); return pad(sec / 3600, 4) + ':' + pad((sec % 3600) / 60, 2) + ':' + pad(sec % 60, 2) + '.' + pad((sec % 1) * 100, 2); }
  function time2004(sec) { sec = Math.max(0, sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = (sec % 60).toFixed(2); return 'PT' + (h ? h + 'H' : '') + (m ? m + 'M' : '') + s + 'S'; }

  V.createLMS = function (opts) {
    opts = opts || {};
    const found = opts.noLms ? null : locate(opts.prefer || '1.2');
    const t0 = Date.now(), key = opts.storageKey || 'village.course.v1';
    let active = false, finished = false, dirty = false, lastErr = '';
    const log = [];
    // ---- local fallback --------------------------------------------------------------------------------------------------
    if (!found) {
      const read = () => { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } };
      let mem = read();
      return {
        mode: 'local', version: null, api: null, log,
        load() { mem = read(); return { suspend: mem, location: '', entry: mem ? 'resume' : 'ab-initio', learnerId: '', status: '' }; },
        save(o) { if (o && typeof o.suspend === 'string') { mem = o.suspend; try { localStorage.setItem(key, mem); } catch (e) { /* private mode: lasts this session */ } } },
        report() {}, commit() { return true; }, finish() { finished = true; return true; }, error: () => '',
      };
    }
    const api = found.api, v12 = found.version === '1.2';
    const K = v12
      ? { init: 'LMSInitialize', fin: 'LMSFinish', get: 'LMSGetValue', set: 'LMSSetValue', commit: 'LMSCommit', err: 'LMSGetLastError', errStr: 'LMSGetErrorString',
          suspend: 'cmi.suspend_data', location: 'cmi.core.lesson_location', entry: 'cmi.core.entry', learner: 'cmi.core.student_id', exit: 'cmi.core.exit', time: 'cmi.core.session_time',
          raw: 'cmi.core.score.raw', min: 'cmi.core.score.min', max: 'cmi.core.score.max', status: 'cmi.core.lesson_status', maxSuspend: 4096, maxLocation: 255 }
      : { init: 'Initialize', fin: 'Terminate', get: 'GetValue', set: 'SetValue', commit: 'Commit', err: 'GetLastError', errStr: 'GetErrorString',
          suspend: 'cmi.suspend_data', location: 'cmi.location', entry: 'cmi.entry', learner: 'cmi.learner_id', exit: 'cmi.exit', time: 'cmi.session_time',
          raw: 'cmi.score.raw', min: 'cmi.score.min', max: 'cmi.score.max', scaled: 'cmi.score.scaled', status: 'cmi.completion_status', success: 'cmi.success_status', progress: 'cmi.progress_measure', maxSuspend: 64000, maxLocation: 1000 };
    const call = (fn, ...a) => { try { const r = api[fn](...a); return r; } catch (e) { lastErr = String(e && e.message || e); return 'false'; } };
    const ok = (r) => r === true || r === 'true';
    const get = (k) => { const r = call(K.get, k); return r == null ? '' : String(r); };
    const set = (k, val) => { const r = call(K.set, k, String(val)); log.push([k, String(val), ok(r)]); if (!ok(r)) { const code = call(K.err); lastErr = k + ': ' + code + ' ' + call(K.errStr, code); } else dirty = true; return ok(r); };
    function init() {
      if (active) return true;
      let r = call(K.init, '');
      if (!ok(r)) { const code = String(call(K.err)); if (code === '101' || code === '103') r = 'true'; } // already initialised by an earlier page
      active = ok(r);
      if (active) {
        const st = get(K.status);
        if (v12) { if (!st || st === 'not attempted') set(K.status, 'incomplete'); }
        else if (!st || st === 'not attempted' || st === 'unknown') set(K.status, 'incomplete');
        set(K.exit, 'suspend'); // until the course is finished, leaving keeps the learner's place
        call(K.commit, '');
      }
      return active;
    }
    init();
    let reported = { complete: false };
    const lms = {
      mode: v12 ? 'scorm12' : 'scorm2004', version: found.version, api, log,
      get active() { return active; },
      error: () => lastErr,
      load() {
        if (!active) return { suspend: '', location: '', entry: '', learnerId: '', status: '' };
        return { suspend: get(K.suspend), location: get(K.location), entry: get(K.entry), learnerId: get(K.learner), status: get(K.status) };
      },
      save(o) {
        if (!active || finished || !o) return;
        if (typeof o.suspend === 'string') { if (o.suspend.length > K.maxSuspend) console.warn('[village] suspend_data is ' + o.suspend.length + ' characters; the LMS limit is ' + K.maxSuspend); set(K.suspend, o.suspend.slice(0, K.maxSuspend)); }
        if (typeof o.location === 'string') set(K.location, o.location.slice(0, K.maxLocation));
      },
      /** Score is 0–100. passed = null when there is no mastery score (then 1.2 says "completed", 2004 leaves success unknown). */
      report(r) {
        if (!active || finished || !r) return;
        if (typeof r.score === 'number' && isFinite(r.score)) {
          const s = Math.max(0, Math.min(100, Math.round(r.score * 100) / 100));
          set(K.min, 0); set(K.max, 100); set(K.raw, s);
          if (!v12) set(K.scaled, (s / 100).toFixed(4).replace(/0+$/, '').replace(/\.$/, ''));
        }
        if (!v12 && typeof r.progress === 'number' && isFinite(r.progress)) set(K.progress, Math.max(0, Math.min(1, r.progress)).toFixed(3));
        if (r.complete) {
          if (v12) set(K.status, r.passed === true ? 'passed' : r.passed === false ? 'failed' : 'completed');
          else { set(K.status, 'completed'); if (r.passed === true || r.passed === false) set(K.success, r.passed ? 'passed' : 'failed'); }
          // finished: next launch starts fresh in most LMSs, but suspend_data is still written so nothing is lost if it resumes
          set(K.exit, v12 ? '' : 'normal');
        }
        reported = Object.assign({}, r);
      },
      commit() { if (!active || finished) return false; const r = ok(call(K.commit, '')); if (r) dirty = false; return r; },
      finish() {
        if (!active || finished) return false;
        set(K.time, v12 ? time12((Date.now() - t0) / 1000) : time2004((Date.now() - t0) / 1000));
        if (!reported.complete) set(K.exit, 'suspend');
        call(K.commit, ''); finished = true;
        return ok(call(K.fin, ''));
      },
      isDirty: () => dirty,
    };
    const bye = () => lms.finish();
    window.addEventListener('pagehide', bye); window.addEventListener('beforeunload', bye);
    return lms;
  };
  V.scormTime = { time12, time2004 };
})();
