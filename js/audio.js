/* audio.js — procedural ambient sound (Web Audio, nothing to download, works over file://).
 * Silent until the visitor's first click (browser autoplay rules); a mute toggle remembers its state.
 * The mix follows zoom (far = soft town murmur, close = birds / fountain / crickets), time of day, weather and traffic.
 */
(function () {
  const V = (window.Village = window.Village || {});
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  V.createSound = function ({ cfg, getState, onState }) {
    cfg = cfg || V.townConfig.data;
    const KEY = cfg.sound.storageKey;
    let pref = 'on'; try { pref = localStorage.getItem(KEY) || 'on'; } catch (e) { /* ignore */ }
    let ctx = null, master = null, started = false, timer = 0, g = {}, birdAt = 0, cricketOn = false, unavailable = false;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const status = () => (unavailable ? 'unavailable' : pref === 'off' ? 'muted' : started ? 'on' : 'armed');

    function noise(kind) {
      const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s;
    }
    function chain(src, nodes) { let n = src; for (const x of nodes) { n.connect(x); n = x; } return n; }
    function layer(kind, filters, gain) { const gn = ctx.createGain(); gn.gain.value = 0; chain(noise(kind), filters).connect(gn); gn.connect(master); return gn; }
    const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };

    function build() {
      ctx = new Ctx(); master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      g.wind = layer('brown', [filt('lowpass', 520)]);
      g.town = layer('brown', [filt('bandpass', 140, 0.7)]);
      g.rain = layer('white', [filt('highpass', 1400), filt('lowpass', 8000)]);
      g.water = layer('white', [filt('bandpass', 2600, 0.9)]);
      // crickets: a quiet high sine, chopped by a fast LFO
      const o = ctx.createOscillator(); o.frequency.value = 4300; const og = ctx.createGain(); og.gain.value = 0; const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 7.5;
      const lg = ctx.createGain(); lg.gain.value = 0;
      lfo.connect(lg); lg.connect(og.gain); o.connect(og); og.connect(master); o.start(); lfo.start();
      g.cricket = og; g.cricketBase = og; g.cricketDepth = lg;
    }
    function ramp(p, v, t) { try { p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, t || 0.6); } catch (e) { /* ignore */ } }

    function chirp(vol) {
      const t = ctx.currentTime, n = 1 + Math.floor(Math.random() * 3), base = 2400 + Math.random() * 2200;
      for (let i = 0; i < n; i++) {
        const o = ctx.createOscillator(), a = ctx.createGain(), s = t + i * 0.11; o.type = 'sine';
        o.frequency.setValueAtTime(base * (1 + 0.08 * i), s); o.frequency.exponentialRampToValueAtTime(base * (1.35 + 0.05 * i), s + 0.07); o.frequency.exponentialRampToValueAtTime(base * 0.9, s + 0.12);
        a.gain.setValueAtTime(0, s); a.gain.linearRampToValueAtTime(vol, s + 0.012); a.gain.exponentialRampToValueAtTime(0.0001, s + 0.13); o.connect(a); a.connect(master); o.start(s); o.stop(s + 0.16);
      }
    }
    function notes(freqs, step, vol, type) {
      if (!ctx || pref === 'off' || !started) return; const t = ctx.currentTime;
      freqs.forEach((f, i) => { const o = ctx.createOscillator(), a = ctx.createGain(), s = t + i * step; o.type = type || 'sine'; o.frequency.value = f;
        a.gain.setValueAtTime(0, s); a.gain.linearRampToValueAtTime(vol, s + 0.015); a.gain.exponentialRampToValueAtTime(0.0001, s + 0.7); o.connect(a); a.connect(master); o.start(s); o.stop(s + 0.75); });
    }

    function update() {
      if (!ctx || !started) return;
      const S = getState(); // { near (0 far..1 close), night, rain, snowfall, fog, activity, fountain (0..1 proximity) }
      const on = pref !== 'off' && !document.hidden;
      ramp(master.gain, on ? cfg.sound.master : 0, 0.5);
      if (!on) return;
      const far = 1 - S.near;
      ramp(g.wind.gain, 0.05 + 0.05 * far + 0.12 * S.snowfall + 0.06 * S.fog);
      ramp(g.town.gain, (0.05 + 0.1 * far) * (0.3 + 0.9 * S.activity));
      ramp(g.rain.gain, 0.17 * S.rain * (0.6 + 0.4 * S.near));
      ramp(g.water.gain, 0.035 * S.fountain);
      ramp(g.cricketDepth.gain, 0.007 * S.night * (1 - S.rain) * (0.4 + 0.6 * S.near) * (S.snowfall > 0.3 ? 0.2 : 1), 0.8);
      const now = performance.now(); // birds: daytime, calm weather, mostly when zoomed in
      const p = (1 - S.night) * (1 - S.rain) * (1 - 0.7 * S.snowfall) * (0.25 + 0.75 * S.near);
      if (now > birdAt && p > 0.12) { chirp(0.018 + 0.03 * S.near); birdAt = now + 1800 + Math.random() * 6500 / p; }
    }
    function start() {
      if (started || unavailable) return;
      if (!Ctx) { unavailable = true; onState && onState(status()); return; }
      try { build(); started = true; ctx.resume && ctx.resume(); } catch (e) { unavailable = true; console.warn('audio unavailable', e); onState && onState(status()); return; }
      timer = setInterval(update, 300); update(); onState && onState(status());
    }
    // first gesture anywhere wakes the town up (unless the visitor muted it before)
    const arm = () => { window.removeEventListener('pointerdown', arm, true); window.removeEventListener('keydown', arm, true); if (pref !== 'off') start(); };
    window.addEventListener('pointerdown', arm, true); window.addEventListener('keydown', arm, true);
    document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (pref !== 'off') ctx.resume(); update(); });

    return {
      status, start,
      toggle() { pref = pref === 'off' ? 'on' : 'off'; try { localStorage.setItem(KEY, pref); } catch (e) { /* ignore */ } if (pref === 'on' && !started) start(); else update(); onState && onState(status()); return status(); },
      mute(m) { if ((pref === 'off') !== !!m) this.toggle(); },
      visit() { notes([659.3, 987.8], 0.09, 0.07); },
      quest() { notes([523.3, 659.3, 784, 1046.5], 0.11, 0.07); },
      click() { notes([880], 0, 0.03); },
      shutter() { if (!ctx || pref === 'off' || !started) return; const t = ctx.currentTime, s = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 900); s.buffer = b; const a = ctx.createGain(); a.gain.value = 0.2; s.connect(a); a.connect(master); s.start(t); },
    };
  };
})();
