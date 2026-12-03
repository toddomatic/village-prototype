/* environment.js — time of day, sun, sky colours, weather state, and the shared shader hook that gives the merged town
 * glowing windows at dusk and snow on roofs. Everything is driven by a handful of uniforms (no extra draw calls).
 *
 *   const env = Village.createEnvironment({ scene, sun, hemi, renderer, cfg, wake, lampMats })
 *   env.shader(shader)     → call from a material's onBeforeCompile (see overlays.patch)
 *   env.tick(nowMs, dt)    → true while something is animating (a transition or the time-lapse)
 */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  const WEATHERS = ['clear', 'rain', 'snow', 'fog'];

  V.createEnvironment = function (opts) {
    const { scene, sun, hemi, renderer, wake, lampMats = [] } = opts;
    const cfg = opts.cfg || V.townConfig.data;
    const lat = (cfg.town.latitude || 40) * Math.PI / 180;

    const U = {
      uNight: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uAmb: { value: 1 }, uUp: { value: new T.Vector3(0, 1, 0) },
    };
    const fog = new T.Fog('#c9d3df', 640, 9999); scene.fog = fog;
    const bgDay = new T.Color('#0d0d12'), bgDusk = new T.Color('#150f1e'), bgNight = new T.Color('#05050a'), fogDay = new T.Color('#cfd8e3'), fogNight = new T.Color('#1b2133');
    const cSunHigh = new T.Color('#fff1da'), cSunLow = new T.Color('#ffa766'), cMoon = new T.Color('#8fa8e8');
    const skyDay = new T.Color('#e3eeff'), skyDusk = new T.Color('#c3a8d6'), skyNight = new T.Color('#3c4e86');
    const gdDay = new T.Color('#b3a283'), gdNight = new T.Color('#232637');
    const _c = new T.Color(), _d = new T.Color();

    // ---- state ----------------------------------------------------------------------------------
    const st = {
      live: cfg.sky.liveByDefault !== false, hour: 15, cycle: false, cycleSpeed: 24 / 90, // a full day in 90 s
      weather: cfg.sky.weatherDefault || 'clear', auto: false,
      wet: 0, snow: 0, fog: 0, rain: 0, snowfall: 0, // eased levels (0..1)
      sinEl: 0.5, night: 0, dusk: 0, shadowDir: new T.Vector3(), shadowAt: 0,
    };
    const listeners = [];
    const emit = () => listeners.forEach((f) => f(state()));
    function localHour(d) { d = d || new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
    function dayOfYear(d) { d = d || new Date(); return Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); }
    if (st.live) st.hour = localHour();

    // ---- sun ------------------------------------------------------------------------------------
    /** Real-ish solar geometry for the configured latitude; the seasonal swing is softened so winter afternoons stay readable. */
    function solar(hour) {
      const dec = 0.4 * 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (dayOfYear() - 81) / 365);
      const H = (hour - 12) * 15 * Math.PI / 180;
      const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
      const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)); // from south, towards west
      return { sinEl, az, dec };
    }
    /** Sunrise / sunset hours for today (for the UI). */
    function sunTimes() {
      const dec = 0.4 * 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (dayOfYear() - 81) / 365);
      const c = clamp(-Math.tan(lat) * Math.tan(dec), -1, 1), H = Math.acos(c) * 180 / Math.PI / 15; return { rise: 12 - H, set: 12 + H };
    }

    function apply(force) {
      const { sinEl, az } = solar(st.hour);
      st.sinEl = sinEl;
      st.night = sstep(0.12, -0.1, sinEl);
      st.dusk = sstep(0.28, 0.04, sinEl) * (1 - st.night);      // golden-hour warmth
      const lampOn = sstep(0.2, -0.03, sinEl);
      U.uNight.value = lampOn;
      // direction: sun by day, a fixed cool moon by night (both fade to ~0 at the horizon so the switch is invisible)
      const day = sinEl > 0;
      let el = day ? clamp(Math.asin(clamp(sinEl, 0, 1)), 0.44, 0.92) : Math.max(Math.asin(clamp(-sinEl, 0, 1)), 0.7) * 0.9, a = day ? az : az + Math.PI * 0.35;
      const hz = Math.cos(el);
      sun.position.set(-Math.sin(a) * hz * 200, Math.sin(el) * 200, Math.cos(a) * hz * 200);
      const cloud = 1 - 0.65 * st.rain - 0.35 * st.snowfall - 0.4 * st.fog;
      const sunK = sstep(0.0, 0.32, sinEl), moonK = 0.38 * sstep(0.02, -0.2, sinEl);
      sun.intensity = Math.max(2.5 * sunK * cloud, moonK * (1 - 0.3 * st.rain));
      sun.color.copy(_c.copy(cSunLow).lerp(cSunHigh, sstep(0.05, 0.5, sinEl)));
      if (sunK < 0.5 && moonK > 0.02) sun.color.lerp(cMoon, 1 - sunK * 2);
      // sky light
      hemi.color.copy(skyDay).lerp(skyDusk, st.dusk).lerp(skyNight, st.night);
      hemi.groundColor.copy(gdDay).lerp(gdNight, st.night * 0.9 + st.dusk * 0.2);
      hemi.intensity = lerp(1.5, 0.34, st.night) * (1 - 0.18 * st.rain - 0.1 * st.fog);
      U.uAmb.value = lerp(1, 0.32, st.night);
      // backdrop + fog
      scene.background.copy(bgDay).lerp(bgDusk, st.dusk).lerp(bgNight, st.night);
      fog.color.copy(fogDay).lerp(fogNight, st.night * 0.9);
      scene.background.lerp(fog.color, st.fog * 0.3);
      fog.near = lerp(9999, 610, Math.min(1, st.fog * 1.1)); fog.far = lerp(9999, 880, Math.min(1, st.fog * 1.1));
      U.uWet.value = st.wet; U.uSnow.value = st.snow;
      for (const m of lampMats) m.emissiveIntensity = 0.9 + 2.4 * lampOn;
      // static shadow map: re-render only when the light has really moved
      const dirDelta = sun.position.angleTo(st.shadowDir);
      if (force || dirDelta > 0.012 || (sun.intensity > 0.05) !== st.shadowOn) { st.shadowDir.copy(sun.position); st.shadowOn = sun.intensity > 0.05; renderer.shadowMap.needsUpdate = true; }
      sun.castShadow = sun.intensity > 0.03;
    }

    // ---- weather -------------------------------------------------------------------------------
    const target = () => ({ rain: st.weather === 'rain' ? 1 : 0, snowfall: st.weather === 'snow' ? 1 : 0, fog: st.weather === 'fog' ? 1 : st.weather === 'rain' ? 0.18 : st.weather === 'snow' ? 0.12 : 0 });
    function autoPick() {
      const slot = Math.floor(Date.now() / (cfg.sky.autoWeatherMinutes * 60000)); let x = (slot * 2654435761 >>> 0) / 4294967296; const mix = cfg.sky.autoWeatherMix;
      for (const k of WEATHERS) { x -= mix[k] || 0; if (x <= 0) return k; } return 'clear';
    }
    function setWeather(k, quiet) {
      if (!WEATHERS.includes(k)) return; if (k === st.weather) return;
      st.weather = k; wake(); if (!quiet) emit();
    }

    // ---- main tick -------------------------------------------------------------------------------
    let lastLive = 0, moving = false, lastT = 0;
    function tick(now, dt) {
      let busy = false;
      if (st.cycle) { st.hour = (st.hour + dt * st.cycleSpeed) % 24; busy = true; apply(); if (now - lastT > 250) { lastT = now; emit(); } }
      else if (st.live && now - lastLive > 15000) { lastLive = now; const h = localHour(); if (Math.abs(h - st.hour) > 0.0007) { st.hour = h; apply(); emit(); busy = true; } }
      if (st.auto && now - (tick.autoAt || 0) > 5000) { tick.autoAt = now; const k = autoPick(); if (k !== st.weather) { st.weather = k; emit(); } }
      const tg = target(), k = 1 - Math.exp(-dt * 1.6), ks = 1 - Math.exp(-dt * 0.35);
      const dr = tg.rain - st.rain, df = tg.snowfall - st.snowfall, dg = tg.fog - st.fog;
      const snowT = st.weather === 'snow' ? 1 : (st.snow > 0 ? 0 : 0), dsn = snowT - st.snow;
      const wetT = Math.max(st.rain, 0.0) > 0.01 || st.weather === 'rain' ? 1 : 0, dw = (st.weather === 'rain' ? 1 : 0) - st.wet;
      if (Math.abs(dr) > 0.002 || Math.abs(df) > 0.002 || Math.abs(dg) > 0.002 || Math.abs(dsn) > 0.002 || Math.abs(dw) > 0.002) {
        st.rain += dr * k; st.snowfall += df * k; st.fog += dg * k; st.snow += dsn * (dsn > 0 ? ks : ks * 0.6); st.wet += dw * (dw > 0 ? k * 0.8 : ks);
        if (Math.abs(dr) < 0.004) st.rain = tg.rain; if (Math.abs(df) < 0.004) st.snowfall = tg.snowfall; if (Math.abs(dg) < 0.004) st.fog = tg.fog;
        if (Math.abs(dsn) < 0.004) st.snow = snowT; if (Math.abs(dw) < 0.004) st.wet = st.weather === 'rain' ? 1 : 0;
        apply(); busy = true;
      }
      return busy;
    }
    const _inv = new T.Matrix4();
    function cameraUp(camera) { _inv.copy(camera.matrixWorld).invert(); U.uUp.value.set(0, 1, 0).transformDirection(_inv); } // world up in view space

    // ---- shader hook -----------------------------------------------------------------------------
    function shader(sh) {
      Object.assign(sh.uniforms, U);
      const lit = sh.fragmentShader.includes('normal_fragment_begin'), mapped = sh.fragmentShader.includes('map_fragment');
      sh.vertexShader = 'varying vec3 vEnvP;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vec4 _ep = vec4(transformed, 1.0);\n  #ifdef USE_INSTANCING\n  _ep = instanceMatrix * _ep;\n  #endif\n  vEnvP = (modelMatrix * _ep).xyz;');
      const win = mapped ? `
#ifdef USE_MAP
        if (uNight > 0.002) {
        float wb = diffuseColor.b - diffuseColor.r;
        float wm = smoothstep(0.085, 0.13, wb) * (1.0 - smoothstep(0.5, 0.62, diffuseColor.b));
        vec2 cl = floor(vMapUv) + floor(vEnvP.xz / 64.0) * 7.0 + floor(vEnvP.y / 40.0) * 3.0;
        float hh = fract(sin(dot(cl, vec2(12.9898, 78.233))) * 43758.5453);
        float lit_ = step(hh, 0.18 + 0.62 * uNight) * uNight;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.74, 0.4) * (1.0 + 0.5 * hh), clamp(wm * lit_, 0.0, 1.0));
        }
#endif
` : '';
      const snow = lit ? `
        if (uSnow > 0.002 || uWet > 0.002) {
        float upk = dot(normalize(normal), uUp);
        float lawn = smoothstep(0.0, 0.08, diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.92);
        float sm_ = smoothstep(0.62, 0.86, upk) * max(step(1.7, vEnvP.y), lawn) * uSnow;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.9, 0.94, 1.0) * uAmb, sm_);
        gl_FragColor.rgb *= 1.0 - 0.13 * uWet;
        }` : '';
      sh.fragmentShader = 'uniform float uNight, uSnow, uWet, uAmb; uniform vec3 uUp; varying vec3 vEnvP;\n' +
        sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  {' + win + snow + '\n  }');
    }

    // ---- public ---------------------------------------------------------------------------------------
    function state() {
      return { hour: st.hour, live: st.live, cycle: st.cycle, weather: st.weather, auto: st.auto, night: st.night, dusk: st.dusk, lamps: U.uNight.value, sinEl: st.sinEl,
        rain: st.rain, snowfall: st.snowfall, fog: st.fog, snow: st.snow, wet: st.wet, sun: sunTimes(), phase: st.night > 0.6 ? 'night' : st.sinEl < 0.16 ? (st.hour < 12 ? 'dawn' : 'dusk') : 'day' };
    }
    apply(true);
    return {
      U, shader, tick, state, apply, cameraUp, WEATHERS, sunTimes, localHour,
      onChange(f) { listeners.push(f); },
      setHour(h) { st.hour = ((h % 24) + 24) % 24; st.live = false; st.cycle = false; apply(); wake(); emit(); },
      setLive(on) { st.live = !!on; if (on) { st.cycle = false; st.hour = localHour(); apply(); } wake(); emit(); },
      setCycle(on) { st.cycle = !!on; if (on) st.live = false; wake(); emit(); },
      setWeather, setAuto(on) { st.auto = !!on; if (on) { const k = autoPick(); st.weather = k; } wake(); emit(); },
      isLive: () => st.live, isCycling: () => st.cycle, isNight: () => st.night > 0.5, weather: () => st.weather,
      /** 0..1 how busy the streets should be (rush hours, thin at night, quieter in rain). */
      activity() {
        const h = st.hour, rush = Math.exp(-((h - 8.2) ** 2) / 3) * 0.35 + Math.exp(-((h - 17.5) ** 2) / 4) * 0.4;
        const base = lerp(0.62 + rush, cfg.life.nightTrafficShare, st.night);
        return clamp(base * (1 - 0.25 * st.rain - 0.35 * st.snowfall), 0.05, 1);
      },
      walkers() { return clamp(lerp(0.85, cfg.life.nightWalkerShare, st.night) * (1 - 0.7 * st.rain - 0.5 * st.snowfall - 0.15 * st.fog), 0.02, 1); },
    };
  };
})();
