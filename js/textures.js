/* textures.js — canvas textures (window tiles, signs, awnings, banners) and a material cache. */
(function () {
  const V = (window.Village = window.Village || {});
  const T = window.THREE;
  const cache = {};
  const matCache = {};

  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  V.canvasTex = canvasTex;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /** One tile = one window bay x one floor. Tiled via per-face UV scaling in buildings.js. */
  V.wallTex = function (wall, style) {
    const key = 'wall|' + wall + '|' + style;
    if (cache[key]) return cache[key];
    const t = canvasTex(128, 112, (ctx, w, h) => {
      ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);
      if (style === 'glass') {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#8fb8d6'); g.addColorStop(0.5, '#5f8fb3'); g.addColorStop(1, '#7ba7c6');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(0, 0, w, 6);
        ctx.fillStyle = wall; ctx.fillRect(0, h - 10, w, 10); ctx.fillRect(0, 0, 4, h); ctx.fillRect(w - 4, 0, 4, h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.moveTo(10, h - 10); ctx.lineTo(60, 6); ctx.lineTo(80, 6); ctx.lineTo(30, h - 10); ctx.fill();
      } else if (style === 'windows') {
        ctx.fillStyle = 'rgba(0,0,0,0.06)'; ctx.fillRect(0, h - 4, w, 4);
        const x0 = 30, y0 = 24, ww = 68, hh = 62;
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; roundRect(ctx, x0 - 5, y0 - 5, ww + 10, hh + 10, 3); ctx.fill();
        const g = ctx.createLinearGradient(0, y0, 0, y0 + hh);
        g.addColorStop(0, '#6f93b2'); g.addColorStop(1, '#3e5d7a');
        ctx.fillStyle = g; ctx.fillRect(x0, y0, ww, hh);
        ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(x0, y0 + hh); ctx.lineTo(x0, y0 + hh * 0.5); ctx.lineTo(x0 + ww * 0.55, y0); ctx.lineTo(x0 + ww * 0.8, y0); ctx.lineTo(x0 + ww * 0.25, y0 + hh); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(x0 + ww / 2 - 1.5, y0, 3, hh); ctx.fillRect(x0, y0 + hh / 2 - 1.5, ww, 3);
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x0 - 6, y0 + hh + 5, ww + 12, 4);
      } else if (style === 'brick') {
        ctx.fillStyle = 'rgba(0,0,0,0.07)';
        for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1.5);
        const x0 = 34, y0 = 30, ww = 60, hh = 56;
        ctx.fillStyle = '#4a627a'; ctx.fillRect(x0, y0, ww, hh);
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(x0 - 3, y0 - 3, ww + 6, 3); ctx.fillRect(x0 - 3, y0 + hh, ww + 6, 4);
        ctx.fillRect(x0 + ww / 2 - 1.5, y0, 3, hh);
      }
    }, true);
    return (cache[key] = t);
  };

  /** Stripey awning texture. */
  V.awningTex = function (color) {
    const key = 'awn|' + color;
    if (cache[key]) return cache[key];
    const t = canvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#fbfaf6'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color; ctx.fillRect(0, 0, w / 2, h);
    }, true);
    return (cache[key] = t);
  };

  /** Sign: rounded plate with fitted text. Returns {tex, aspect}. */
  V.signTex = function (text, bg, fg) {
    const key = 'sign|' + text + '|' + bg + '|' + fg;
    if (cache[key]) return cache[key];
    const W = 1024, H = 192;
    const t = canvasTex(W, H, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      roundRect(ctx, 6, 6, w - 12, h - 12, 26);
      ctx.fillStyle = bg; ctx.fill();
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.stroke();
      ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      let size = 104;
      const family = '"Segoe UI","Helvetica Neue",Arial,sans-serif';
      ctx.font = '800 ' + size + 'px ' + family;
      // two-line wrap if text is too wide
      const maxW = w - 80;
      let lines = [text];
      if (ctx.measureText(text).width > maxW) {
        const words = text.split(' '); let best = null;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
          const m = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
          if (!best || m < best.m) best = { m, a, b };
        }
        if (best) lines = [best.a, best.b];
      }
      const fit = (l) => { size = 104; ctx.font = '800 ' + size + 'px ' + family; while (ctx.measureText(l).width > maxW && size > 20) { size -= 2; ctx.font = '800 ' + size + 'px ' + family; } };
      if (lines.length === 1) { fit(lines[0]); ctx.fillText(lines[0], w / 2, h / 2 + 4); }
      else {
        const longest = lines.reduce((a, b) => (ctx.measureText(a).width > ctx.measureText(b).width ? a : b));
        size = 78; ctx.font = '800 ' + size + 'px ' + family;
        while (ctx.measureText(longest).width > maxW && size > 20) { size -= 2; ctx.font = '800 ' + size + 'px ' + family; }
        ctx.fillText(lines[0], w / 2, h / 2 - size * 0.52); ctx.fillText(lines[1], w / 2, h / 2 + size * 0.52);
      }
    });
    t.userData = { keepMap: true };
    return (cache[key] = t);
  };

  V.bannerTex = function (text) {
    const key = 'ban|' + text;
    if (cache[key]) return cache[key];
    const t = canvasTex(1024, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#f472b6'); g.addColorStop(1, '#fbbf24');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 10; ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#1b1022'; ctx.font = '900 118px "Segoe UI",Arial,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2 + 6);
    });
    return (cache[key] = t);
  };

  V.helipadTex = function () {
    if (cache.heli) return cache.heli;
    return (cache.heli = canvasTex(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#4b5563'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(w / 2, h / 2, 108, 0, 7); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 150px "Segoe UI",Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('H', w / 2, h / 2 + 8);
    }));
  };

  V.stripeTex = function (c1, c2) { // diagonal hazard stripes
    const key = 'haz|' + c1 + c2;
    if (cache[key]) return cache[key];
    return (cache[key] = canvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = c1; ctx.fillRect(0, 0, w, h); ctx.fillStyle = c2;
      for (let i = -2; i < 4; i++) { ctx.beginPath(); ctx.moveTo(i * 32, 0); ctx.lineTo(i * 32 + 16, 0); ctx.lineTo(i * 32 + 16 + 64, 64); ctx.lineTo(i * 32 + 64, 64); ctx.fill(); }
    }, true));
  };

  /** Plain standard material cache (colour -> material). */
  V.mat = function (color, opts) {
    opts = opts || {};
    const key = color + '|' + (opts.rough ?? 0.88) + '|' + (opts.metal ?? 0) + '|' + (opts.emissive || '') + '|' + (opts.opacity ?? 1) + '|' + (opts.flat ? 1 : 0);
    if (matCache[key]) return matCache[key];
    const m = new T.MeshStandardMaterial({
      color, roughness: opts.rough ?? 0.88, metalness: opts.metal ?? 0, flatShading: !!opts.flat,
      emissive: opts.emissive || '#000000', emissiveIntensity: opts.emissive ? (opts.emissiveIntensity ?? 0.6) : 0,
      transparent: opts.opacity != null && opts.opacity < 1, opacity: opts.opacity ?? 1,
    });
    m.userData.base = color;
    return (matCache[key] = m);
  };
  V.texMat = function (tex, base, opts) {
    opts = opts || {};
    const key = 'tm|' + tex.uuid + '|' + (opts.rough ?? 0.8);
    if (matCache[key]) return matCache[key];
    const m = new T.MeshStandardMaterial({ map: tex, roughness: opts.rough ?? 0.8, metalness: opts.metal ?? 0 });
    m.userData.base = base || '#cccccc';
    if (tex.userData && tex.userData.keepMap) m.userData.keepMap = true;
    return (matCache[key] = m);
  };
})();
