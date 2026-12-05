/* admin.js — the Village admin dashboard.
 *
 * Storage is pluggable:
 *   - "php"    (primary, e.g. DreamHost): ../api/*.php with a real sign-in (session cookie + CSRF token).
 *   - "github" (testing on GitHub Pages): a fine-grained personal access token kept in this browser's localStorage; Publish
 *              makes one atomic commit with the Git Data API and then watches the Pages deploy.
 * The adapter is picked automatically: if ../api/auth.php answers as the Village API, it is PHP; otherwise GitHub.
 * Security comes from the sign-in / token, never from this page being hard to find.
 *
 * The preview is the public town itself (../index.html?embed=admin) in an iframe. It receives the unsaved draft by
 * postMessage; names, signs, descriptions and scenarios update instantly, other edits rebuild the preview in a couple of seconds.
 *
 * v7: per-building status (Active / Coming soon / Empty lot), "sign matches the business name", the Course tab (SCORM: one
 * course, each Active building a module, plus the package export), town Presets, and the Usage dashboard. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const V = window.Village, L = V.layout;
const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const TRI_BUDGET = 8000, TRI_HARD = 20000, TOWN_TRI_BUDGET = 120000;

/** Tiny DOM helper: h('div', {class:'x', onclick}, child, 'text', ...) — text is always set as text, never HTML. */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
function fill(box, ...kids) { for (const c of kids.flat(Infinity)) if (c != null && c !== false) box.append(c.nodeType ? c : document.createTextNode(String(c))); }
function toast(msg, bad) { const t = $('toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3200); }
function download(name, data, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
async function sha10(buf) { const d = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(d)].slice(0, 5).map((b) => b.toString(16).padStart(2, '0')).join(''); }

// ---------------------------------------------------------------------------------------------------------------------
// state
const S = {
  backend: null,          // adapter
  user: null,             // signed-in user (php) or 'token' (github)
  baseline: null,         // the city as published
  baseRev: null,
  draft: null,
  undo: [],
  pending: {},            // id -> { buffer, name, size, fit } models uploaded in this session (not yet published)
  selected: null,
  tab: 'building',
  preview: { ready: false, stats: {}, models: {}, perf: null, n: 0, view: null },
  lastPublish: null,
};
window.VillageAdmin = { S, publish: () => publish(), fitCheck: (id, buf) => fitCheck(id, buf) }; // for tools/verify.mjs
const canEdit = () => !!S.user;
const lot = (id) => L.LOTS_BY_ID[id];
const ids = () => L.ALL_IDS.slice();
const signOf = (name) => String(name || '').trim().toUpperCase().slice(0, 40);
const bd = (id, c = S.draft) => {
  const b = (c.buildings[id] = c.buildings[id] || { name: lot(id).name, category: lot(id).type, status: 'active', signMatchesName: true, sign: signOf(lot(id).name), description: '', stats: {}, scenario: {}, model: null });
  for (const k of ['stats', 'scenario']) if (!b[k] || typeof b[k] !== 'object' || Array.isArray(b[k])) b[k] = {}; // PHP can hand back [] for {}
  if ('hidden' in b) { if (!b.status) b.status = b.hidden ? 'empty' : 'active'; delete b.hidden; } // v6 -> v7
  if (!['active', 'soon', 'empty'].includes(b.status)) b.status = 'active';
  return b;
};
const STATUS = { active: ['Active', 'Open to visit and train'], soon: ['Coming soon', 'Shown, but locked: no training yet, and it doesn’t count toward the course'], empty: ['Empty lot', 'The building is gone: a tidy empty lot instead, left out of lists, layers and stats'] };
const COURSE_DEFAULTS = () => { const d = clone(V.townConfig.data.course || {}); delete d.storageKey; d.title = ''; return d; };
/** One-time clean-up when a city is loaded: v6 files get status, course and usage blocks (the same for baseline and draft). */
function migrate(city) {
  if (V.theme) { const m = V.theme.migrate(city); for (const k of Object.keys(m)) city[k] = m[k]; } // v8: schema 3, theme wording; older files keep custom wording and numbers
  city.buildings = city.buildings && typeof city.buildings === 'object' && !Array.isArray(city.buildings) ? city.buildings : {};
  for (const id of ids()) bd(id, city);
  city.quests = (city.quests || []).filter((q) => q && q.type !== 'photo');
  if (!city.course || typeof city.course !== 'object') city.course = COURSE_DEFAULTS();
  if (!city.course.prereqs || Array.isArray(city.course.prereqs)) city.course.prereqs = {};
  if (!city.analytics || typeof city.analytics !== 'object' || Array.isArray(city.analytics)) city.analytics = { enabled: false, includeLearnerId: false };
  if (city.labels && Array.isArray(city.labels)) city.labels = {};
  return city;
}
const catOf = (id) => L.CATEGORIES[bd(id).category] || L.CATEGORIES[lot(id).type];

// ---------------------------------------------------------------------------------------------------------------------
// storage adapters
const ghCfgKey = 'village.admin.github';
function ghDefaults() {
  const m = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
  const repo = m ? (location.pathname.split('/').filter(Boolean)[0] || m[1] + '.github.io') : 'village-prototype';
  return { owner: m ? m[1] : 'toddomatic', repo, branch: 'main' };
}

const PhpAdapter = (status) => ({
  kind: 'php', label: 'Server · ' + ({ files: 'files', mysql: 'MySQL', sqlite: 'SQLite' }[status.backend] || status.backend), status, csrf: status.csrf,
  async call(path, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    if (opts.json) headers['Content-Type'] = 'application/json';
    if ((opts.method || 'GET') !== 'GET' && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const r = await fetch('../api/' + path, { method: opts.method || 'GET', headers, credentials: 'same-origin', body: opts.json ? JSON.stringify(opts.json) : opts.body, cache: 'no-store' });
    let data = null; try { data = await r.json(); } catch { /* empty */ }
    if (data && data.csrf) this.csrf = data.csrf;
    if (!r.ok) { const e = new Error((data && data.error) || ('Server said ' + r.status)); e.status = r.status; e.data = data; throw e; }
    return { data, headers: r.headers };
  },
  async load() {
    const r = await fetch('../api/city.php', { cache: 'no-store' });
    if (r.ok) return { city: await r.json(), rev: r.headers.get('X-Village-Rev') };
    return { city: clone(V.CITY_DEFAULT), rev: null };
  },
  signinForm(done) {
    const err = h('div', { class: 'err-text', hidden: true });
    const u = h('input', { type: 'text', autocomplete: 'username', required: true, id: 'login-user' }), p = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'login-pass' });
    const httpsNote = !this.status.https && this.status.httpsRequired ? h('p', { class: 'err-text' }, 'This page is on http://. Open it with https:// to sign in.') : null;
    const f = h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true;
      try { const { data } = await this.call('auth.php', { method: 'POST', json: { action: 'login', username: u.value.trim(), password: p.value } }); p.value = ''; this.csrf = data.csrf; done(data.user); }
      catch (x) { err.textContent = x.message; err.hidden = false; }
    } }, h('p', { class: 'note' }, 'Use the admin account you created with setup.php.'), httpsNote,
      h('label', { class: 'f' }, h('span', {}, 'Username'), u), h('label', { class: 'f' }, h('span', {}, 'Password'), p), err,
      h('div', { class: 'row' }, h('button', { class: 'glow', type: 'submit', id: 'login-go' }, 'Sign in')));
    return f;
  },
  async signout() { try { await this.call('auth.php', { method: 'POST', json: { action: 'logout' } }); } catch { /* already gone */ } },
  async publish({ city, message, uploads, removals, force }, step) {
    for (const [id, m] of Object.entries(uploads)) {
      step('Uploading model for ' + id + ' (' + kb(m.size) + ')…');
      const f = new FormData(); f.append('action', 'upload'); f.append('id', id); f.append('file', new Blob([m.buffer], { type: 'model/gltf-binary' }), id + '.glb');
      await this.call('models.php', { method: 'POST', body: f });
    }
    step('Saving the city…');
    const { data } = await this.call('city.php', { method: 'POST', json: { city, message, baseRev: S.baseRev, force: !!force } });
    for (const id of removals) { step('Removing the old model for ' + id + '…'); await this.call('models.php', { method: 'POST', json: { action: 'delete', id } }); }
    return { rev: data.rev, live: true, text: 'Saved as revision ' + data.rev + '. The live site already shows it.' };
  },
  async history() { const { data } = await this.call('history.php?limit=30'); return data; },
  presets: {
    list: async () => (await phpCall('presets.php')).data.presets,
    get: async (slug) => (await phpCall('presets.php?slug=' + encodeURIComponent(slug))).data,
    save: async (name, city, slug) => (await phpCall('presets.php', { method: 'POST', json: { action: 'save', name, city, slug: slug || undefined } })).data.slug,
    duplicate: async (slug, name) => (await phpCall('presets.php', { method: 'POST', json: { action: 'duplicate', slug, name } })).data.slug,
    remove: async (slug) => { await phpCall('presets.php', { method: 'POST', json: { action: 'delete', slug } }); },
  },
  async usage(from, to) { const { data } = await this.call('events.php?from=' + from + '&to=' + to); return data; },
  async clearUsage() { await this.call('events.php?admin=clear', { method: 'POST', json: {} }); },
  async scormZip(version, city, vendor) {
    const headers = { 'Content-Type': 'application/json' }; if (this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const r = await fetch('../api/scorm.php', { method: 'POST', headers, credentials: 'same-origin', body: JSON.stringify({ version, city, vendor }), cache: 'no-store' });
    if (!r.ok) { let d = null; try { d = await r.json(); } catch { /* zip or empty */ } throw new Error((d && d.error) || 'Server said ' + r.status); }
    return { buffer: await r.arrayBuffer(), vendored: r.headers.get('X-Village-Vendored') === '1', name: (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] };
  },
  async restore(rev) { const { data } = await this.call('history.php', { method: 'POST', json: { action: 'restore', rev } }); return data; },
});

const GitHubAdapter = () => {
  let cfg = Object.assign(ghDefaults(), (() => { try { return JSON.parse(localStorage.getItem(ghCfgKey) || '{}'); } catch { return {}; } })());
  const save = () => localStorage.setItem(ghCfgKey, JSON.stringify(cfg));
  const api = async (path, opts = {}) => {
    const r = await fetch('https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + path, { method: opts.method || 'GET', cache: 'no-store',
      headers: Object.assign({ Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, cfg.token ? { Authorization: 'Bearer ' + cfg.token } : {}, opts.json ? { 'Content-Type': 'application/json' } : {}),
      body: opts.json ? JSON.stringify(opts.json) : undefined });
    let data = null; try { data = await r.json(); } catch { /* empty */ }
    if (!r.ok) { const e = new Error((data && data.message) || ('GitHub said ' + r.status)); e.status = r.status; throw e; }
    return data;
  };
  const b64utf8 = (s) => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };
  const b64buf = (buf) => { const b = new Uint8Array(buf); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };
  const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  let cityBlobSha = null;
  return {
    kind: 'github', get label() { return 'GitHub · ' + cfg.owner + '/' + cfg.repo + ' (testing)'; }, get cfg() { return cfg; },
    async verify() {
      if (!cfg.token) throw new Error('Paste a token first.');
      let repo; try { repo = await api(''); } catch (e) { throw new Error(e.status === 401 ? 'GitHub did not accept that token.' : e.status === 404 ? 'That token cannot see ' + cfg.owner + '/' + cfg.repo + '. Pick this repository under “Repository access”.' : e.message); }
      try { await api('/git/blobs', { method: 'POST', json: { content: 'village admin write check', encoding: 'utf-8' } }); }
      catch (e) { throw new Error(e.status === 403 || e.status === 404 ? 'The token can read but not write. Set “Contents” to “Read and write”.' : e.message); }
      cfg.branch = repo.default_branch || cfg.branch; return true;
    },
    async load() {
      if (cfg.token) {
        try { const f = await api('/contents/data/city.json?ref=' + encodeURIComponent(cfg.branch)); cityBlobSha = f.sha; return { city: JSON.parse(unb64(f.content)), rev: f.sha }; } catch { /* fall through */ }
      }
      try { const r = await fetch('../data/city.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return { city: await r.json(), rev: null }; } catch { /* file:// */ }
      return { city: clone(V.CITY_DEFAULT), rev: null };
    },
    signinForm(done) {
      const err = h('div', { class: 'err-text', hidden: true });
      const tok = h('input', { type: 'password', id: 'gh-token', placeholder: 'github_pat_…', autocomplete: 'off', spellcheck: false });
      const owner = h('input', { type: 'text', value: cfg.owner }), repo = h('input', { type: 'text', value: cfg.repo });
      const go = h('button', { class: 'glow', type: 'submit', id: 'gh-go' }, 'Check token & sign in');
      return h('form', { onsubmit: async (e) => {
        e.preventDefault(); err.hidden = true; go.disabled = true; go.textContent = 'Checking…';
        cfg = Object.assign(cfg, { token: tok.value.trim(), owner: owner.value.trim(), repo: repo.value.trim() });
        try { await this.verify(); save(); tok.value = ''; done('GitHub token'); }
        catch (x) { delete cfg.token; err.textContent = x.message; err.hidden = false; }
        go.disabled = false; go.textContent = 'Check token & sign in';
      } },
      h('p', { class: 'note' }, 'This copy is on GitHub Pages (no server), so publishing commits straight to the repository with a token that only you hold.'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Open ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'github.com/settings/personal-access-tokens/new'), '.'),
        h('li', {}, 'Name it “Village admin”, pick an expiry (90 days is sensible).'),
        h('li', {}, 'Repository access → “Only select repositories” → ', h('b', {}, cfg.owner + '/' + cfg.repo), '.'),
        h('li', {}, 'Permissions → Repository → ', h('b', {}, 'Contents: Read and write'), '. Optional: ', h('b', {}, 'Actions: Read-only'), ' to watch the deploy.'),
        h('li', {}, 'Generate, copy, paste it here. It stays only in this browser (localStorage); Sign out removes it.')),
      h('label', { class: 'f' }, h('span', {}, 'Fine-grained personal access token'), tok),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', {}, 'Owner'), owner), h('label', { class: 'f' }, h('span', {}, 'Repository'), repo)),
      err, h('div', { class: 'row' }, go));
    },
    async resume() { if (!cfg.token) return null; try { await api(''); return 'GitHub token'; } catch { return null; } },
    // presets: data/presets/<slug>.json in the repository (public like the rest of a Pages site)
    presets: {
      async list() {
        let files = []; try { files = await api('/contents/data/presets?ref=' + encodeURIComponent(cfg.branch)); } catch (e) { if (e.status === 404) return []; throw e; }
        const out = [];
        for (const f of files.filter((x) => /\.json$/.test(x.name))) { try { const g = await api('/contents/' + f.path + '?ref=' + encodeURIComponent(cfg.branch)); const j = JSON.parse(unb64(g.content)); out.push({ slug: f.name.replace(/\.json$/, ''), name: j.name || f.name, saved_at: j.saved_at || '', user: j.user || '', buildings: Object.keys(j.city?.buildings || {}).length, sha: g.sha }); } catch { /* skip a broken file */ } }
        return out.sort((a, b) => String(b.saved_at).localeCompare(String(a.saved_at)));
      },
      async get(slug) { const g = await api('/contents/data/presets/' + slug + '.json?ref=' + encodeURIComponent(cfg.branch)); const j = JSON.parse(unb64(g.content)); return { slug, name: j.name, city: j.city, sha: g.sha }; },
      async save(name, city, slug) {
        const all = await this.list(); let sha;
        if (slug) { const x = all.find((p) => p.slug === slug); if (!x) throw new Error('That preset is gone.'); sha = x.sha; } else { const base = presetSlug(name); slug = base; let i = 2; while (all.some((p) => p.slug === slug)) slug = base.slice(0, 44) + '-' + i++; }
        const body = JSON.stringify({ name, saved_at: new Date().toISOString(), user: 'admin (GitHub)', city }, null, 1) + '\n';
        await api('/contents/data/presets/' + slug + '.json', { method: 'PUT', json: { message: 'Preset: ' + name, content: b64utf8(body), branch: cfg.branch, sha } });
        return slug;
      },
      async duplicate(slug, name) { const p = await this.get(slug); return this.save(name || p.name + ' (copy)', p.city); },
      async remove(slug) { const g = await api('/contents/data/presets/' + slug + '.json?ref=' + encodeURIComponent(cfg.branch)); await api('/contents/data/presets/' + slug + '.json', { method: 'DELETE', json: { message: 'Delete preset ' + slug, sha: g.sha, branch: cfg.branch } }); },
    },
    async signout() { delete cfg.token; save(); },
    async publish({ city, message, uploads, removals }, step) {
      step('Reading the latest commit…');
      const ref = await api('/git/ref/heads/' + cfg.branch), head = ref.object.sha;
      const commit = await api('/git/commits/' + head);
      try { const f = await api('/contents/data/city.json?ref=' + head); if (cityBlobSha && f.sha !== cityBlobSha && !S.forceNext) { const e = new Error('The city changed on GitHub since you opened the admin. Reload to get the latest, or publish again to overwrite it.'); e.status = 409; throw e; } } catch (e) { if (e.status === 409) throw e; }
      const tree = [];
      for (const [id, m] of Object.entries(uploads)) { step('Uploading model for ' + id + ' (' + kb(m.size) + ')…'); const b = await api('/git/blobs', { method: 'POST', json: { content: b64buf(m.buffer), encoding: 'base64' } }); tree.push({ path: 'models/' + id + '.glb', mode: '100644', type: 'blob', sha: b.sha }); }
      for (const id of removals) tree.push({ path: 'models/' + id + '.glb', mode: '100644', type: 'blob', sha: null });
      city.updatedAt = new Date().toISOString(); city.updatedBy = 'admin (GitHub)';
      const json = JSON.stringify(city, null, 1) + '\n';
      const embed = '/* city-default.js — GENERATED from data/city.json (tools/city-sync.mjs or the admin Publish button). Do not edit by hand.\n * Embedded so a double-clicked index.html (file://) still has the latest city when fetch is unavailable. */\nwindow.Village = window.Village || {};\nwindow.Village.CITY_DEFAULT = ' + JSON.stringify(city, null, 1) + ';\n';
      step('Writing city.json…');
      for (const [p, s] of [['data/city.json', json], ['js/city-default.js', embed]]) { const b = await api('/git/blobs', { method: 'POST', json: { content: b64utf8(s), encoding: 'base64' } }); tree.push({ path: p, mode: '100644', type: 'blob', sha: b.sha }); if (p === 'data/city.json') cityBlobSha = b.sha; }
      const t = await api('/git/trees', { method: 'POST', json: { base_tree: commit.tree.sha, tree } });
      const c = await api('/git/commits', { method: 'POST', json: { message: message, tree: t.sha, parents: [head] } });
      step('Moving ' + cfg.branch + ' to the new commit…');
      await api('/git/refs/heads/' + cfg.branch, { method: 'PATCH', json: { sha: c.sha, force: false } });
      return { rev: cityBlobSha, sha: c.sha, live: false, url: 'https://github.com/' + cfg.owner + '/' + cfg.repo + '/commit/' + c.sha, text: 'Committed ' + c.sha.slice(0, 7) + '. GitHub Pages is deploying it now.' };
    },
    /** Watch the Pages workflow for this commit. Falls back to polling the live data/city.json if Actions isn't readable. */
    async watch(sha, onState) {
      const t0 = Date.now();
      while (Date.now() - t0 < 8 * 60 * 1000) {
        try {
          const r = await api('/actions/runs?head_sha=' + sha + '&per_page=5');
          const run = (r.workflow_runs || [])[0];
          if (run) { onState(run.status === 'completed' ? (run.conclusion === 'success' ? 'live' : 'failed') : 'deploying', run.html_url); if (run.status === 'completed') return; }
          else onState('queued');
        } catch (e) {
          if (e.status === 403 || e.status === 404) { // no Actions permission: look at the live file instead
            try { const live = await fetch('../data/city.json?t=' + Date.now(), { cache: 'no-store' }).then((x) => x.json()); if (live.updatedAt === S.lastPublish.updatedAt) { onState('live'); return; } onState('deploying'); } catch { onState('deploying'); }
          }
        }
        await new Promise((res) => setTimeout(res, S.watchMs || 6000));
      }
      onState('slow');
    },
  };
};

const phpCall = (path, opts) => S.backend.call(path, opts);
const presetSlug = (name) => (String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'preset').slice(0, 48);
async function detectBackend() {
  try {
    const r = await fetch('../api/auth.php', { cache: 'no-store', credentials: 'same-origin' });
    if (r.ok && /json/.test(r.headers.get('content-type') || '')) { const d = await r.json(); if (d && d.api === 'village') return { a: PhpAdapter(d), user: d.user }; }
  } catch { /* no server */ }
  const a = GitHubAdapter(); return { a, user: await a.resume() };
}

// ---------------------------------------------------------------------------------------------------------------------
// draft + undo
function commit(mutate, { preview = 'rebuild' } = {}) { // preview: 'rebuild' (reload the preview) or 'none' (already patched live)
  if (!canEdit()) { toast('Sign in to make changes.', true); return; }
  S.undo.push(clone(S.draft)); if (S.undo.length > 80) S.undo.shift();
  mutate(S.draft);
  afterChange(preview);
}
function afterChange(preview) {
  renderChrome(); renderList();
  if (preview === 'rebuild') schedulePreview();
}
function undo() { if (!S.undo.length) return; S.draft = S.undo.pop(); afterChange('rebuild'); renderTab(); toast('Undone.'); }
function discard() { if (!dirtyList().length) return; if (!confirm('Throw away all unsaved changes?')) return; S.undo.push(clone(S.draft)); S.draft = clone(S.baseline); afterChange('rebuild'); renderTab(); }

/** Human-readable list of what Publish will change. */
function dirtyList() {
  const a = S.baseline, b = S.draft, out = [];
  if (!a || !b) return out;
  const fmt = (v) => (v === undefined || v === null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  for (const k of ['name', 'tagline']) if (fmt(a.town?.[k]) !== fmt(b.town?.[k])) out.push(`Town ${k}: ${fmt(a.town?.[k])} → ${fmt(b.town?.[k])}`);
  for (const sec of ['economy', 'happiness', 'progress', 'overlay']) for (const k of new Set([...Object.keys(a[sec] || {}), ...Object.keys(b[sec] || {})])) if (fmt(a[sec]?.[k]) !== fmt(b[sec]?.[k])) out.push(`${sec[0].toUpperCase() + sec.slice(1)} · ${k}: ${fmt(a[sec]?.[k])} → ${fmt(b[sec]?.[k])}`);
  if (fmt(a.scenarios?.open) !== fmt(b.scenarios?.open)) out.push(`Scenarios open in: ${fmt(a.scenarios?.open)} → ${fmt(b.scenarios?.open)}`);
  for (const k of ['population', 'happiness', 'budget', 'modules']) if (fmt(a.labels?.[k]) !== fmt(b.labels?.[k])) out.push(`Stat label ${k}: ${fmt(a.labels?.[k])} → ${fmt(b.labels?.[k])}`);
  if (fmt(a.theme?.preset) !== fmt(b.theme?.preset)) out.push(`Wording preset: ${fmt(a.theme?.preset)} → ${fmt(b.theme?.preset)}`);
  { const ta = a.theme || {}, tb = b.theme || {};
    for (const g of ['groups', 'zones', 'names', 'fields', 'stats']) if (JSON.stringify(ta[g] || {}) !== JSON.stringify(tb[g] || {})) out.push(`Wording: ${({ groups: 'layer group names', zones: 'customer segment names', names: 'network and hub names', fields: 'building stat labels', stats: 'stat bar tips' })[g]} changed`);
    for (const id of new Set([...Object.keys(ta.layers || {}), ...Object.keys(tb.layers || {})])) if (JSON.stringify(ta.layers?.[id] || {}) !== JSON.stringify(tb.layers?.[id] || {})) out.push(`Wording: overlay “${tb.layers?.[id]?.label || ta.layers?.[id]?.label || (V.theme.BASE_TEXT[id] || {}).label || id}” edited`); }
  const ca = a.course || {}, cb = b.course || {}, nm = (id) => b.buildings?.[id]?.name || id;
  if (fmt(ca.title) !== fmt(cb.title)) out.push(`Course title: ${fmt(ca.title)} → ${fmt(cb.title)}`);
  if (fmt(ca.scormVersion) !== fmt(cb.scormVersion)) out.push(`SCORM version: ${fmt(ca.scormVersion)} → ${fmt(cb.scormVersion)}`);
  if (JSON.stringify(ca.required ?? null) !== JSON.stringify(cb.required ?? null)) out.push('Course: required modules ' + (cb.required ? '→ ' + cb.required.map(nm).join(', ') : '→ every active building'));
  if (fmt(ca.rule) !== fmt(cb.rule) || (cb.rule === 'count' && fmt(ca.count) !== fmt(cb.count))) out.push(`Course rule: ${cb.rule === 'count' ? 'any ' + cb.count + ' of the required modules' : 'all required modules'}`);
  if (fmt(ca.masteryScore) !== fmt(cb.masteryScore)) out.push(`Mastery score: ${fmt(ca.masteryScore)} → ${fmt(cb.masteryScore)}`);
  if ((ca.freeRoam !== false) !== (cb.freeRoam !== false)) out.push(cb.freeRoam === false ? 'Learning path: modules open in order' : 'Learning path: free roam');
  if (JSON.stringify(ca.order || []) !== JSON.stringify(cb.order || [])) out.push('Learning path order changed');
  if (JSON.stringify(ca.prereqs || {}) !== JSON.stringify(cb.prereqs || {})) out.push('Module prerequisites changed');
  if (!!a.analytics?.enabled !== !!b.analytics?.enabled) out.push(b.analytics?.enabled ? 'Usage counts: on' : 'Usage counts: off');
  if (!!a.analytics?.includeLearnerId !== !!b.analytics?.includeLearnerId) out.push(b.analytics?.includeLearnerId ? 'Usage: include the LMS learner id (hashed)' : 'Usage: no learner ids');
  const qa = a.quests || [], qb = b.quests || [];
  const qIds = new Set([...qa.map((q) => q.id), ...qb.map((q) => q.id)]);
  for (const id of qIds) { const x = qa.find((q) => q.id === id), y = qb.find((q) => q.id === id); if (!x) out.push(`Quest added: ${y.title}`); else if (!y) out.push(`Quest removed: ${x.title}`); else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`Quest edited: ${y.title}`); }
  if (qa.map((q) => q.id).join() !== qb.map((q) => q.id).filter((id) => qa.some((q) => q.id === id)).join() && qa.length === qb.length) out.push('Quest order changed');
  for (const id of ids()) {
    const x = a.buildings?.[id] || {}, y = b.buildings?.[id] || {}, nm = y.name || x.name || id;
    if (fmt(x.name) !== fmt(y.name)) out.push(`Renamed ${fmt(x.name)} → ${fmt(y.name)}` + (y.signMatchesName !== false && x.signMatchesName !== false && fmt(x.sign) !== fmt(y.sign) ? ' (the sign follows)' : ''));
    if (fmt(x.category) !== fmt(y.category)) out.push(`${nm}: category ${L.CATEGORIES[x.category]?.label || x.category} → ${L.CATEGORIES[y.category]?.label || y.category}`);
    if (fmt(x.sign) !== fmt(y.sign) && !(y.signMatchesName !== false && x.signMatchesName !== false && x.name !== y.name)) out.push(`${nm}: sign “${fmt(x.sign)}” → “${fmt(y.sign)}”`);
    if (fmt(x.description) !== fmt(y.description)) out.push(`${nm}: description edited`);
    if ((x.status || 'active') !== (y.status || 'active')) out.push(`${nm}: ${STATUS[x.status || 'active'][0]} → ${STATUS[y.status || 'active'][0]}`);
    if ((x.signMatchesName !== false) !== (y.signMatchesName !== false)) out.push(`${nm}: sign ${y.signMatchesName === false ? 'uses custom text' : 'matches the business name'}`);
    for (const k of new Set([...Object.keys(x.stats || {}), ...Object.keys(y.stats || {})])) if (fmt(x.stats?.[k]) !== fmt(y.stats?.[k])) out.push(`${nm}: ${k} ${fmt(x.stats?.[k] ?? 'auto')} → ${fmt(y.stats?.[k] ?? 'auto')}`);
    if (JSON.stringify(x.scenario || {}) !== JSON.stringify(y.scenario || {})) out.push(`${nm}: training scenario edited`);
    const mx = x.model && x.model.url, my = y.model && y.model.url;
    if (my && (!mx || x.model.v !== y.model.v)) out.push(`${nm}: ${mx ? 'replacement' : 'new'} model${S.pending[id] ? ` (${kb(S.pending[id].size)}, ${S.pending[id].fit?.tris?.toLocaleString() || '?'} triangles)` : ''}`);
    if (mx && !my) out.push(`${nm}: model removed (back to the blockout)`);
  }
  return out;
}
function uploadsAndRemovals(city) {
  const uploads = {}, removals = [];
  for (const id of ids()) {
    const was = S.baseline.buildings?.[id]?.model, now = city.buildings?.[id]?.model;
    if (now && S.pending[id] && (!was || was.v !== now.v)) uploads[id] = S.pending[id];
    if (was && !now) removals.push(id);
  }
  return { uploads, removals };
}

// ---------------------------------------------------------------------------------------------------------------------
// preview iframe
const frame = $('preview');
let previewTimer = 0, viewReq = 0;
function previewCity() { return clone(S.draft); }
function previewModels() { const m = {}; for (const [id, p] of Object.entries(S.pending)) if (S.draft.buildings?.[id]?.model) m[id] = p.buffer.slice(0); return m; }
function schedulePreview(ms = 700) {
  clearTimeout(previewTimer); $('preview-busy').hidden = false;
  previewTimer = setTimeout(reloadPreview, ms);
}
async function reloadPreview() {
  S.preview.ready = false; $('preview-busy').hidden = false;
  if (frame.contentWindow && S.preview.n) {
    const id = ++viewReq;
    S.preview.view = await new Promise((res) => { const on = (e) => { if (e.data && e.data.type === 'village:view' && e.data.reqId === id) { removeEventListener('message', on); res(e.data.view); } }; addEventListener('message', on); post({ type: 'village:view', reqId: id }); setTimeout(() => res(S.preview.view), 600); });
  }
  S.preview.n++;
  frame.src = '../index.html?embed=admin&life=0&r=' + S.preview.n + (location.search.includes('lambert=0') ? '&lambert=0' : '');
}
const target = () => (location.origin === 'null' ? '*' : location.origin);
function post(m, tr) { if (frame.contentWindow) frame.contentWindow.postMessage(m, target(), tr || []); }
const exportWaiters = {};
let exportN = 0;
function exportFromPreview(kind, id) {
  return new Promise((res, rej) => { const n = ++exportN; exportWaiters[n] = { res, rej }; post({ type: 'village:export', kind, id, reqId: n }); setTimeout(() => { if (exportWaiters[n]) { delete exportWaiters[n]; rej(new Error('The preview did not answer. Try again once it has loaded.')); } }, 60000); });
}
addEventListener('message', (e) => {
  if (e.source !== frame.contentWindow || !e.data || typeof e.data.type !== 'string') return;
  const m = e.data;
  if (m.type === 'village:hello') { const models = previewModels(); post({ type: 'village:city', city: previewCity(), models, view: S.preview.view }, Object.values(models)); }
  else if (m.type === 'village:ready') { S.preview.ready = true; S.preview.stats = m.stats || {}; S.preview.models = m.models || {}; S.preview.perf = m.perf; $('preview-busy').hidden = true; if (S.selected) post({ type: 'village:select', id: S.selected, fly: false }); if (S.tab === 'models' || S.tab === 'building') renderTab(); }
  else if (m.type === 'village:selected') { if (m.id && m.id !== S.selected) select(m.id, { fromPreview: true }); }
  else if (m.type === 'village:exported') { const w = exportWaiters[m.reqId]; if (!w) return; delete exportWaiters[m.reqId]; m.error ? w.rej(new Error(m.error)) : w.res(m.buffer); }
});
/** Instant edits go straight into the running preview. */
function patchPreview(id) { const b = bd(id); post({ type: 'village:patch', id, fields: { name: b.name, description: b.description || '', scenario: b.scenario || {}, sign: b.sign || '' } }); }

// ---------------------------------------------------------------------------------------------------------------------
// chrome + list
function renderChrome() {
  $('backend-chip').textContent = S.backend ? S.backend.label : 'Connecting…';
  $('who').textContent = S.user ? (S.backend.kind === 'php' ? 'Signed in as ' + S.user : 'Signed in with a token') : 'Read-only';
  $('who').className = 'chip ' + (S.user ? 'on' : 'muted'); $('who').title = S.user && S.backend.kind === 'php' ? 'Change password' : ''; $('who').style.cursor = S.user && S.backend.kind === 'php' ? 'pointer' : '';
  $('btn-signin').hidden = !!S.user; $('btn-signout').hidden = !S.user;
  $('readonly').hidden = !!S.user; document.body.classList.toggle('has-banner', !S.user);
  const n = dirtyList().length;
  $('dirty').hidden = !n; $('dirty').textContent = n + ' unsaved change' + (n === 1 ? '' : 's');
  $('pub-count').hidden = !n; $('pub-count').textContent = n;
  $('btn-undo').disabled = !S.undo.length || !canEdit(); $('btn-discard').disabled = !n || !canEdit();
  document.title = (n ? '• ' : '') + 'Village admin · ' + (S.draft?.town?.name || '');
}
function renderList() {
  const q = $('q').value.trim().toLowerCase(), list = $('blist'); list.textContent = '';
  const rows = ids().map((id) => ({ id, b: bd(id), c: catOf(id) })).filter((r) => !q || r.b.name.toLowerCase().includes(q) || r.id.includes(q) || r.c.label.toLowerCase().includes(q))
    .sort((x, y) => x.c.label.localeCompare(y.c.label) || x.b.name.localeCompare(y.b.name));
  for (const r of rows) {
    const base = S.baseline.buildings?.[r.id], edited = JSON.stringify(base || {}) !== JSON.stringify(r.b) && !!base;
    const st = r.b.status || 'active';
    list.append(h('button', { class: 'bitem' + (r.id === S.selected ? ' sel' : '') + (st === 'empty' ? ' hid' : '') + (st === 'soon' ? ' soon' : ''), style: '--c:' + r.c.color, 'data-id': r.id, role: 'option', 'aria-selected': String(r.id === S.selected), onclick: () => select(r.id) },
      h('i'), h('span', {}, r.b.name), r.b.model ? h('small', {}, '3D') : null, st === 'soon' ? h('small', { class: 'st-soon' }, 'soon') : st === 'empty' ? h('small', {}, 'empty lot') : null, edited ? h('small', { class: 'ed' }, 'edited') : null));
  }
}
function select(id, { fromPreview } = {}) {
  S.selected = id; renderList();
  if (!fromPreview) post({ type: 'village:select', id });
  if (S.tab !== 'building' && S.tab !== 'models') setTab('building'); else renderTab();
  const el = document.querySelector('.bitem.sel'); if (el) el.scrollIntoView({ block: 'nearest' });
}
function setTab(t) { S.tab = t; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.tab').forEach((x) => { x.hidden = x.id !== 'tab-' + t; }); renderTab(); }
function renderTab() { ({ building: renderBuilding, models: renderModels, town: renderTown, quests: renderQuests, course: renderCourse, presets: renderPresets, usage: renderUsage, publish: renderPublish })[S.tab](); }

// ---------------------------------------------------------------------------------------------------------------------
// form helpers
function field(label, input, hint) { return h('label', { class: 'f' }, h('span', {}, label), input, hint ? h('small', { class: 'note' }, hint) : null); }
function text(value, onchange, opts = {}) {
  const tag = opts.area ? 'textarea' : 'input';
  const e = h(tag, Object.assign(opts.area ? {} : { type: opts.type || 'text' }, { value: value ?? '', disabled: !canEdit(), maxLength: opts.max || 200 }, opts.attrs || {}));
  if (opts.area) e.value = value ?? '';
  let pushed = false; // one undo step per field edit, not per keystroke
  e.addEventListener('input', () => { if (!canEdit()) return; if (!pushed) { S.undo.push(clone(S.draft)); pushed = true; } onchange(e.value); if (opts.instant) { opts.instant(); renderList(); } renderChrome(); });
  e.addEventListener('change', () => { pushed = false; if (!opts.instant) schedulePreview(); renderList(); });
  return e;
}
function num(value, onchange, opts = {}) {
  return text(value ?? '', (v) => onchange(v === '' ? null : Number(v)), { type: 'number', attrs: Object.assign({ step: opts.step || 'any', placeholder: opts.placeholder || '' }, opts.min != null ? { min: opts.min } : {}, opts.max != null ? { max: opts.max } : {}) });
}
const withId = (e, id) => { e.id = id; return e; };
function sel(value, options, onchange) {
  const e = h('select', { disabled: !canEdit(), onchange: () => commit(() => onchange(e.value)) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  return e;
}

// ---------------------------------------------------------------------------------------------------------------------
// Building tab
function header(id) {
  const b = bd(id), c = catOf(id), l = lot(id);
  return [h('div', { class: 'cat', style: '--c:' + c.color }, h('i'), c.label), h('h2', {}, b.name),
    h('div', { class: 'meta' }, `${id} · ${l.w}×${l.d} m lot · ${l.h} m blockout · faces ${({ S: 'south', N: 'north', E: 'east', W: 'west' })[l.facing]}`)];
}
function renderBuilding() {
  const box = $('tab-building'); box.textContent = '';
  const id = S.selected;
  if (!id) { box.append(h('p', { class: 'empty' }, 'Pick a building in the list or click one in the preview.')); return; }
  const b = bd(id), st = S.preview.stats[id] || {};
  const stat = (k, label, o) => field(label, num(b.stats?.[k], (v) => { b.stats = b.stats || {}; if (v == null || isNaN(v)) delete b.stats[k]; else b.stats[k] = v; }, Object.assign({ placeholder: 'auto' + (st[k] != null && b.stats?.[k] == null ? ' (' + Math.round(st[k]) + ')' : '') }, o)));
  const sc = b.scenario || (b.scenario = {});
  fill(box, ...header(id),
    h('h3', {}, 'Name & look'),
    field('Business name', text(b.name, (v) => { b.name = v; if (b.signMatchesName !== false) { b.sign = signOf(v); if ($('ed-sign')) $('ed-sign').value = b.sign; } }, { max: 80, instant: () => patchPreview(id), attrs: { id: 'ed-name' } }), b.signMatchesName !== false ? 'Shows in the list, labels, the info card and on the sign right away.' : 'Shows in the list, labels and the info card right away.'),
    field('Status', withId(sel(b.status || 'active', Object.entries(STATUS).map(([k, v]) => [k, v[0]]), (v) => { bd(id).status = v; }), 'ed-status'), STATUS[b.status || 'active'][1] + '.'),
    field('Category', sel(b.category, Object.entries(L.CATEGORIES).map(([k, c]) => [k, c.label]), (v) => { bd(id).category = v; })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.signMatchesName !== false, disabled: !canEdit(), id: 'ed-signmatch', onchange: (e) => { commit(() => { const x = bd(id); x.signMatchesName = e.target.checked; if (e.target.checked) x.sign = signOf(x.name); }, { preview: 'none' }); patchPreview(id); renderBuilding(); } }), h('span', {}, 'Sign matches the business name')),
    field('Sign text', (() => { const e = text(b.sign, (v) => { b.sign = v.toUpperCase(); }, { max: 40, instant: () => patchPreview(id), attrs: { id: 'ed-sign' } }); e.style.textTransform = 'uppercase'; if (b.signMatchesName !== false) e.disabled = true; return e; })(),
      (b.signMatchesName !== false ? 'Follows the name (capitals, up to 40 characters). Untick the box above to write your own.' : 'Your own wording, up to 40 characters, painted on the building.') + (b.model ? ' This building uses an uploaded 3D model, so any sign that is part of the model can’t be changed here.' : '')),
    field('Description', text(b.description, (v) => { b.description = v; }, { area: true, max: 600, instant: () => patchPreview(id), attrs: { id: 'ed-desc' } }), 'A line or two for the info card.'),
    h('h3', {}, 'Town data for this building'),
    h('p', { class: 'note' }, 'Leave a box empty to keep the simulated number.'),
    h('div', { class: 'grid2', id: 'ed-stats' }, ...V.theme.FIELD_KEYS.filter((k) => TH().fields[k]).map((k) => stat(k, TH().fields[k], { min: V.theme.FIELD_RANGE[k][0], max: V.theme.FIELD_RANGE[k][1] ?? undefined, step: 1 }))),
    h('h3', {}, 'Training scenario'),
    field('Title', text(sc.title, (v) => { bd(id).scenario.title = v; }, { max: 120, instant: () => patchPreview(id) })),
    field('Scenario text', text(sc.text, (v) => { bd(id).scenario.text = v; }, { area: true, max: 800, instant: () => patchPreview(id), attrs: { placeholder: (V.townConfig.data.scenarios.byCategory[b.category] || {}).text || '' } }), 'Empty = the category’s placeholder.'),
    field('Link (https://… or a relative path)', text(sc.url, (v) => { bd(id).scenario.url = v; }, { type: 'url', max: 500, instant: () => patchPreview(id), attrs: { placeholder: 'empty = “Coming soon”' } })),
    field('Opens', sel(sc.open || '', [['', 'Town default'], ['iframe', 'Inside the town (iframe)'], ['tab', 'In a new tab']], (v) => { const s = bd(id).scenario; if (v) s.open = v; else delete s.open; })),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => setTab('models') }, 'Model & downloads →')));
}

// ---------------------------------------------------------------------------------------------------------------------
// Models tab + fit check
const loader = new GLTFLoader();
async function fitCheck(id, buffer) {
  const l = lot(id), out = { checks: [], tris: 0, meshes: 0, materials: 0, ok: true, size: buffer.byteLength };
  const add = (state, title, detail) => { out.checks.push({ state, title, detail }); if (state === 'fail') out.ok = false; };
  let gltf;
  try { gltf = await loader.parseAsync(buffer.slice(0), ''); }
  catch (e) { add('fail', 'Not a readable .glb', String(e.message || e)); return out; }
  const scene = gltf.scene; scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const mats = new Set();
  scene.traverse((o) => { if (o.isMesh) { out.meshes++; const g = o.geometry; out.tris += (g.index ? g.index.count : g.attributes.position.count) / 3; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m)); } });
  out.tris = Math.round(out.tris); out.materials = mats.size;
  out.box = { min: box.min.toArray().map((v) => +v.toFixed(2)), max: box.max.toArray().map((v) => +v.toFixed(2)), size: size.toArray().map((v) => +v.toFixed(2)) };
  add('pass', 'glTF 2.0 binary', `${kb(buffer.byteLength)} · ${out.meshes} mesh${out.meshes === 1 ? '' : 'es'} · ${out.materials} material${out.materials === 1 ? '' : 's'}`);
  if (!isFinite(size.x) || out.meshes === 0) { add('fail', 'No geometry', 'The file has no meshes.'); return out; }
  const maxLot = Math.max(l.w, l.d, l.h), maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > maxLot * 12) add('fail', 'Scale looks wrong', `It is ${maxDim.toFixed(0)} units across; the lot is ${maxLot} m. Probably centimetres. Export in metres (scale 0.01).`);
  else if (maxDim < maxLot * 0.08) add('fail', 'Scale looks wrong', `Only ${maxDim.toFixed(2)} units across; the lot is ${maxLot} m. Export in metres.`);
  else add('pass', 'Metres', `${size.x.toFixed(1)} × ${size.y.toFixed(1)} × ${size.z.toFixed(1)} m (W × H × D).`);
  if (Math.abs(box.min.y) <= 0.05) add('pass', 'Base sits on y = 0', 'It will stand on the ground.');
  else add('fail', box.min.y > 0 ? 'Floats above the ground' : 'Sinks into the ground', `Lowest point is y = ${box.min.y.toFixed(2)} m. Move the model so its base is at 0.`);
  const tol = 2.5, fitsX = size.x <= l.w + tol, fitsZ = size.z <= l.d + tol;
  if (fitsX && fitsZ) add('pass', 'Fits the lot', `${size.x.toFixed(1)} × ${size.z.toFixed(1)} m on a ${l.w} × ${l.d} m lot (front width × depth).`);
  else add('fail', 'Bigger than the lot', `${size.x.toFixed(1)} × ${size.z.toFixed(1)} m vs a ${l.w} × ${l.d} m lot (+${tol} m pad). ${!fitsX && size.z <= l.w + tol && size.x <= l.d + tol ? 'It fits if rotated 90° — is the front facing +Z?' : ''}`);
  if (Math.abs(ctr.x) <= l.w * 0.15 + 0.5 && Math.abs(ctr.z) <= l.d * 0.15 + 0.5) add('pass', 'Centred on its origin', 'The lot centre is the model’s (0, 0).');
  else add('fail', 'Off-centre', `Centre is at x ${ctr.x.toFixed(1)}, z ${ctr.z.toFixed(1)} m. Put the footprint’s centre at the origin.`);
  if (out.tris <= TRI_BUDGET) add('pass', 'Triangle budget', `${out.tris.toLocaleString()} of ${TRI_BUDGET.toLocaleString()} per building (town total ≤ ${(TOWN_TRI_BUDGET / 1000)}k).`);
  else if (out.tris <= TRI_HARD) add('info', 'Heavy model', `${out.tris.toLocaleString()} triangles; aim for ≤ ${TRI_BUDGET.toLocaleString()} so phones stay smooth.`);
  else add('fail', 'Too many triangles', `${out.tris.toLocaleString()} triangles; keep it under ${TRI_HARD.toLocaleString()} (decimate in Blender/Houdini).`);
  const maxMb = S.backend?.status?.limits?.maxModelMb || 20;
  if (buffer.byteLength > maxMb * 1048576) add('fail', 'File too large', `${kb(buffer.byteLength)}; the server accepts up to ${maxMb} MB.`);
  add('info', 'Front faces +Z, Y is up', 'The side facing +Z is placed toward the street. Check it in the preview.');
  return out;
}
function modelState(id) {
  const b = bd(id), was = S.baseline.buildings?.[id]?.model;
  if (!b.model) return { kind: 'blockout', text: was ? 'Blockout (the uploaded model will be removed when you publish)' : 'Blockout (the built-in model)' };
  if (S.pending[id] && (!was || was.v !== b.model.v)) return { kind: 'new', text: `New model, not published yet · ${kb(S.pending[id].size)}` };
  return { kind: 'live', text: `Uploaded model · models/${id}.glb${b.model.bytes ? ' · ' + kb(b.model.bytes) : ''}` };
}
function renderModels() {
  const box = $('tab-models'); box.textContent = '';
  const id = S.selected;
  const town = [h('h3', {}, 'Whole town'),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', id: 'dl-town', onclick: async (e) => { const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Exporting…'; try { const buf = await exportFromPreview('town'); download('village-layout.glb', buf, 'model/gltf-binary'); toast('Town .glb downloaded (' + kb(buf.byteLength) + ').'); } catch (x) { toast(x.message, true); } btn.disabled = false; btn.textContent = 'Download town .glb'; } }, 'Download town .glb'),
      h('button', { class: 'ghost', id: 'dl-layout', onclick: () => download('village-layout-reference.json', JSON.stringify(layoutReference(), null, 1), 'application/json') }, 'Layout reference (.json)')),
    h('p', { class: 'note' }, 'The layout reference lists every lot (centre, footprint, height, facing, rotation) and the roads, in metres, +X east, +Z south, Y up.')];
  if (!id) { box.append(h('p', { class: 'empty' }, 'Pick a building to download its blockout or upload a replacement.'), ...town); return; }
  const l = lot(id), ms = modelState(id), p = S.pending[id], live = S.preview.models[id];
  const file = h('input', { type: 'file', accept: '.glb,model/gltf-binary', id: 'up-file', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await useModel(id, await f.arrayBuffer(), f.name); } });
  fill(box, ...header(id),
    h('h3', {}, 'Model frame'),
    h('p', { class: 'note' }, `Build the replacement centred on the lot with its base at y = 0, in metres, Y-up, with the front facing +Z. Lot: ${l.w} m wide × ${l.d} m deep; the blockout is ${l.h} m tall.`),
    h('div', { class: 'status' + (ms.kind === 'new' ? '' : '') }, h('b', {}, ms.text), live && live.state === 'error' ? h('div', { class: 'err-text' }, 'The preview could not load it, so it shows the blockout: ' + live.error) : null, live && live.state === 'ready' ? h('div', { class: 'note' }, `In the preview: ${live.tris.toLocaleString()} triangles, ${live.meshes} meshes.`) : null),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', id: 'dl-blockout', onclick: async () => { try { const buf = await exportFromPreview('building', id); download(id + '-blockout.glb', buf, 'model/gltf-binary'); toast('Blockout downloaded (' + kb(buf.byteLength) + ').'); } catch (x) { toast(x.message, true); } } }, 'Download blockout .glb'),
      h('button', { class: 'glow', id: 'up-btn', disabled: !canEdit(), onclick: () => file.click() }, 'Upload replacement .glb'), file),
    bd(id).model ? h('div', { class: 'row' }, h('button', { class: 'ghost danger', id: 'revert-btn', disabled: !canEdit(), onclick: () => commit(() => { bd(id).model = null; }) }, 'Revert to blockout')) : null,
    p && p.fit ? [h('h3', {}, 'Fit check · ' + p.name), h('ul', { class: 'fit', id: 'fit-list' }, p.fit.checks.map((c) => h('li', { class: c.state }, h('span', { class: 'ic' }, c.state === 'pass' ? '✓' : c.state === 'fail' ? '✕' : 'i'), h('div', {}, h('b', {}, c.title), h('small', {}, c.detail)))))] : null,
    ...town);
}
async function useModel(id, buffer, name) {
  if (!canEdit()) return;
  const fit = await fitCheck(id, buffer);
  S.pending[id] = { buffer, name, size: buffer.byteLength, fit };
  const v = await sha10(buffer);
  commit(() => { bd(id).model = { url: 'models/' + id + '.glb', v, tris: fit.tris, bytes: buffer.byteLength }; });
  renderModels();
  toast(fit.ok ? 'Looks good. It’s in the preview; publish when ready.' : 'Uploaded to the preview, but the fit check found problems.', !fit.ok);
}
function layoutReference() {
  return { units: 'metres', axes: '+X east, +Z south (front of a S-facing lot), Y up; roundabout at the origin',
    modelFrame: 'Each replacement model: centred on its lot, base at y=0, front facing +Z. The town rotates it by rotationY.',
    buildings: ids().map((id) => { const l = lot(id), b = bd(id); return { id, name: b.name, category: b.category, x: l.x, z: l.z, width: l.w, depth: l.d, height: l.h, facing: l.facing, rotationY: { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 }[l.facing], status: b.status || 'active', model: b.model ? b.model.url : null }; }),
    roads: L.ROADS.map((r) => ({ id: r.id, name: r.name, kind: r.kind, width: r.width, points: r.points || null, cx: r.cx, cz: r.cz, r: r.r })), bounds: L.BOUNDS };
}

// ---------------------------------------------------------------------------------------------------------------------
// Town tab
const TH = () => V.theme.resolve(S.draft);
const thBase = () => V.theme.resolve({ theme: { preset: (S.draft.theme && S.draft.theme.preset) || V.theme.DEFAULT_ID } });
/** The draft's sparse theme overrides (created on demand), and one overlay's override object. */
function thSecOf(d) { if (!d.theme || typeof d.theme !== 'object' || Array.isArray(d.theme)) d.theme = { preset: V.theme.DEFAULT_ID }; return d.theme; }
function thLayer(id, d = S.draft) { const t = thSecOf(d); t.layers = t.layers || {}; return (t.layers[id] = t.layers[id] || {}); }
function thText(group, key, label, ph, max) {
  return field(label, text(S.draft.theme?.[group]?.[key], (v) => { const t = thSecOf(S.draft); t[group] = t[group] || {}; if (v.trim()) t[group][key] = v.trim(); else delete t[group][key]; }, { max, attrs: { id: `th-${group}-${key}`, placeholder: ph || '' } }));
}
function renderTown() {
  const box = $('tab-town'); box.textContent = '';
  const c = S.draft;
  const sec = (k) => (c[k] = c[k] || {});
  const n = (secName, key, label, o) => field(label, num(sec(secName)[key], (v) => { if (v == null || isNaN(v)) delete sec(secName)[key]; else sec(secName)[key] = v; }, o || {}));
  fill(box, 
    h('h3', {}, 'Town'),
    field('Town name', text(c.town?.name, (v) => { sec('town').name = v; }, { max: 60, attrs: { id: 'town-name' } }), 'Used in greetings and messages.'),
    field('Tagline', text(c.town?.tagline, (v) => { sec('town').tagline = v; }, { max: 140 })),
    h('h3', {}, 'Wording'),
    h('p', { class: 'note' }, 'The town can talk about sales and support, or keep its original small-town wording. Changing it swaps the stat labels, overlay names, quests and sales numbers for that preset (Undo brings them back). Everything below can then be edited per preset.'),
    field('Base wording', (() => { const e = h('select', { id: 'th-preset', disabled: !canEdit(), onchange: () => { const id = e.value; if (id === TH().preset) return; if (!confirm('Switch to “' + V.theme.PRESETS[id].name + '”? It replaces your wording, quests and sales numbers with that preset (Undo brings them back).')) { e.value = TH().preset; return; } commit((d) => { Object.assign(d, V.theme.apply(d, id)); }); renderTown(); } }, Object.values(V.theme.PRESETS).map((p) => h('option', { value: p.id, selected: p.id === TH().preset }, p.name + (p.id === V.theme.DEFAULT_ID ? ' (default)' : '')))); return e; })(), V.theme.PRESETS[TH().preset].blurb),
    h('h3', {}, 'Stat labels'),
    h('p', { class: 'note' }, 'The words on the stats bar. Leave a box empty for this preset’s default.'),
    h('div', { class: 'grid2' }, ...['population', 'happiness', 'budget', 'modules'].map((k) => field({ population: 'Top stat 1', happiness: 'Top stat 2', budget: 'Top stat 3', modules: 'Course counter' }[k], text(c.labels?.[k], (v) => { const l = sec('labels'); if (v.trim()) l[k] = v.trim(); else delete l[k]; }, { max: 24, attrs: { id: 'lbl-' + k, placeholder: thBase().labels[k] } })))),
    h('h3', {}, TH().stats.budget?.mode === 'goal' ? 'Sales' : 'Budget'),
    h('div', { class: 'grid2', id: 'ed-economy' }, ...['startingBalance', 'taxPerResident', 'taxPerWorker', 'upkeepPerRoadMetre', 'upkeepPerUtility', 'visitBonus', 'monthlyGoal'].filter((k) => TH().economyLabels[k]).map((k) => n('economy', k, TH().economyLabels[k], { step: k === 'monthlyGoal' ? 1000 : k === 'startingBalance' ? 100 : 1 }))),
    h('h3', {}, 'Customers & mood'),
    h('p', { class: 'note' }, 'Scales apply to the whole simulated town; per-building numbers on the Building tab win.'),
    h('div', { class: 'grid2' }, n('overlay', 'residentsScale', (TH().fields.residents || 'Residents') + ' ×', { step: 0.05, min: 0 }), n('overlay', 'workersScale', (TH().fields.workers || 'Workers') + ' ×', { step: 0.05, min: 0 }), n('overlay', 'happinessBias', (TH().fields.happiness || 'Happiness').replace(/ \(.*\)/, '') + ' ± points', { step: 1 }), n('overlay', 'valueBias', (TH().fields.value || 'Property value').replace(/ \(.*\)/, '') + ' ± points', { step: 1 }), n('happiness', 'visitBoost', 'Satisfaction boost from exploring', { step: 0.05, min: 0 })),
    h('h3', {}, 'Data layers'),
    h('div', { class: 'grid2' }, n('overlay', 'trafficScale', ((TH().layers.traffic || {}).label || 'Traffic') + ' ×', { step: 0.05, min: 0, max: 3 }), n('overlay', 'seed', 'Simulation seed', { step: 1 })),
    h('h3', {}, 'Overlay names, legends and units'),
    h('p', { class: 'note' }, 'Each overlay’s name, description, legend ends, note and unit. Empty boxes keep the preset’s words. Tick Hide to take an overlay out of the panel.'),
    ...V.theme.LAYER_IDS.map((lid) => {
      const eff = TH().layers[lid] || {}, def = thBase().layers[lid] || {}, bt = V.theme.BASE_TEXT[lid] || {}, ph = (k) => def[k] || bt[k] || '';
      const lf = (k, label, max) => field(label, text(c.theme?.layers?.[lid]?.[k], (v) => { const L2 = thLayer(lid); if (v.trim()) L2[k] = v.trim(); else delete L2[k]; }, { max, attrs: { id: `th-${lid}-${k}`, placeholder: ph(k) } }));
      const items = bt.items ? field('Legend entries (comma separated)', text((c.theme?.layers?.[lid]?.items || []).join(', '), (v) => { const L2 = thLayer(lid); const arr = v.split(',').map((x) => x.trim()).filter(Boolean); if (arr.length) L2.items = arr.slice(0, 6); else delete L2.items; }, { max: 160, attrs: { id: `th-${lid}-items`, placeholder: (def.items || bt.items).join(', ') } })) : null;
      return h('details', { class: 'wording', id: 'th-d-' + lid }, h('summary', {}, (eff.label || bt.label) + (eff.hidden ? ' (hidden)' : '')),
        h('div', { class: 'grid2' }, lf('label', 'Name', 32), lf('unit', 'Unit', 16), lf('low', 'Legend: low end', 24), lf('high', 'Legend: high end', 24)),
        lf('desc', 'Description', 120), lf('note', 'Legend note', 80), items,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `th-${lid}-hidden`, checked: !!eff.hidden, disabled: !canEdit(), onchange: (e) => { commit((d) => { thLayer(lid, d).hidden = e.target.checked; }); renderTown(); } }), h('span', {}, 'Hide this overlay')));
    }),
    h('h3', {}, 'Layer groups & segments'),
    h('div', { class: 'grid2' }, ...['utilities', 'people', 'movement', 'sales'].map((k) => thText('groups', k, 'Group · ' + (thBase().groups[k] || k), thBase().groups[k], 40)),
      ...['residential', 'commercial', 'civic', 'industrial'].map((k) => thText('zones', k, 'Segment · ' + (thBase().zones[k] || k), thBase().zones[k] || '', 40))),
    h('h3', {}, 'Building stat labels'),
    h('p', { class: 'note' }, 'The names of the per-building numbers on the Building tab and the info card.'),
    h('div', { class: 'grid2' }, ...V.theme.FIELD_KEYS.filter((k) => thBase().fields[k] || c.theme?.fields?.[k]).map((k) => thText('fields', k, k, thBase().fields[k] || '', 48))),
    h('h3', {}, 'Progress'),
    h('div', { class: 'grid2' }, n('progress', 'xpPerBuilding', 'XP per building explored', { step: 10, min: 0 })),
    h('h3', {}, 'Training scenarios'),
    field('Links open', sel(c.scenarios?.open || 'iframe', [['iframe', 'Inside the town (iframe)'], ['tab', 'In a new tab']], (v) => { sec('scenarios').open = v; })));
}

// ---------------------------------------------------------------------------------------------------------------------
// Quests tab
const QTYPES = [['visit', 'Visit a building'], ['visitCount', 'Visit any N buildings'], ['visitCategory', 'Visit N of a category'], ['layer', 'Turn on a data layer'], ['night', 'View after dark'], ['weather', 'Pick a weather'], ['hotspot', 'Click a hot spot in the delivery / traffic legend']];
function renderQuests() {
  const box = $('tab-quests'); box.textContent = '';
  const qs = S.draft.quests = S.draft.quests || [];
  box.append(h('p', { class: 'note' }, 'Quests run in this order. Each one points visitors somewhere and pays XP.'));
  qs.forEach((q, i) => {
    const set = (k) => (v) => { q[k] = v; };
    const extra = [];
    if (q.type === 'visit') extra.push(field('Building', sel(q.target || '', [['', '— pick —'], ...ids().map((id) => [id, bd(id).name])], (v) => { S.draft.quests[i].target = v; })));
    if (q.type === 'visitCount' || q.type === 'visitCategory') extra.push(field('How many', num(q.count, (v) => { q.count = v; }, { min: 1, step: 1 })));
    if (q.type === 'visitCategory') extra.push(field('Category', sel(q.category || '', [['', '— pick —'], ...Object.entries(L.CATEGORIES).map(([k, c]) => [k, c.label])], (v) => { S.draft.quests[i].category = v; })));
    if (q.type === 'layer') extra.push(field('Layer', sel(q.layer || '', [['', '— pick —'], ...V.theme.LAYER_IDS.map((lid) => [lid, (TH().layers[lid] || {}).label || V.theme.BASE_TEXT[lid].label])], (v) => { S.draft.quests[i].layer = v; })));
    if (q.type === 'weather') extra.push(field('Weather', sel(q.weather || 'rain', [['rain', 'Rain'], ['snow', 'Snow'], ['fog', 'Fog'], ['clear', 'Clear']], (v) => { S.draft.quests[i].weather = v; })));
    const mv = (d) => commit((c) => { const a = c.quests, j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; }), rm = () => commit((c) => { c.quests.splice(i, 1); });
    box.append(h('div', { class: 'qcard' },
      h('div', { class: 'qh' }, h('b', {}, (i + 1) + '. ' + (q.title || 'Untitled')), h('button', { class: 'ghost', disabled: !canEdit() || i === 0, onclick: () => { mv(-1); renderQuests(); }, title: 'Move up' }, '↑'), h('button', { class: 'ghost', disabled: !canEdit() || i === qs.length - 1, onclick: () => { mv(1); renderQuests(); }, title: 'Move down' }, '↓'), h('button', { class: 'ghost danger', disabled: !canEdit(), onclick: () => { rm(); renderQuests(); } }, 'Remove')),
      field('Title', text(q.title, set('title'), { max: 80 })),
      h('div', { class: 'grid2' }, field('Type', sel(q.type, QTYPES, (v) => { S.draft.quests[i].type = v; renderQuests(); })), field('XP', num(q.xp, set('xp'), { min: 0, step: 10 }))),
      ...extra,
      field('Intro (what to do)', text(q.intro, set('intro'), { area: true, max: 300 })),
      field('When done', text(q.done, set('done'), { area: true, max: 300 }))));
  });
  box.append(h('div', { class: 'row' }, h('button', { class: 'glow', id: 'q-add', disabled: !canEdit(), onclick: () => { commit((c) => { let n = 1; while (c.quests.some((q) => q.id === 'quest-' + n)) n++; c.quests.push({ id: 'quest-' + n, title: 'New quest', type: 'visitCount', count: 2, xp: 100, intro: 'Say hello to two more places.', done: 'Nicely done.' }); }); renderQuests(); } }, '+ Add a quest')));
}

// ---------------------------------------------------------------------------------------------------------------------
// Course tab: the whole town is one SCORM course; each Active building is a module inside it
const activeIds = (c = S.draft) => ids().filter((id) => (bd(id, c).status || 'active') === 'active');
function courseOf() { const C = S.draft.course || (S.draft.course = COURSE_DEFAULTS()); if (!C.prereqs || Array.isArray(C.prereqs)) C.prereqs = {}; return C; }
function requiredOf(C) { const act = activeIds(); return (Array.isArray(C.required) ? C.required : act).filter((id) => act.includes(id)); }
function orderOf(C) { const req = requiredOf(C); const o = (C.order || []).filter((id) => req.includes(id)); return o.concat(req.filter((id) => !o.includes(id))); }
function courseSummary(C) {
  const req = requiredOf(C), n = C.rule === 'count' ? Math.min(Math.max(1, C.count || 1), req.length) : req.length;
  if (!req.length) return 'No modules yet: mark at least one building Active and required.';
  return `Learners finish the course after ${n === req.length ? 'all ' + n : 'any ' + n + ' of the ' + req.length} required module${req.length === 1 ? '' : 's'}` + (C.masteryScore != null ? `, with an average score of at least ${C.masteryScore}%.` : '.') + (C.freeRoam === false ? ' Modules open one after another.' : ' They can explore in any order.');
}
function renderCourse() {
  const box = $('tab-course'); box.textContent = '';
  const C = courseOf(), act = activeIds(), req = requiredOf(C), all = !Array.isArray(C.required);
  const soon = ids().filter((id) => bd(id).status === 'soon').length;
  const chk = (id) => h('label', { class: 'check mod' }, h('input', { type: 'checkbox', checked: req.includes(id), disabled: !canEdit() || all, 'data-id': id, onchange: (e) => commit(() => { const c = courseOf(); const cur = requiredOf(c); c.required = e.target.checked ? cur.concat(id).filter((x, i, a) => a.indexOf(x) === i) : cur.filter((x) => x !== id); c.order = orderOf(c); }) || renderCourse() }), h('span', {}, bd(id).name), h('small', { class: 'note' }, catOf(id).label));
  fill(box,
    h('p', { class: 'lead', id: 'course-summary' }, courseSummary(C)),
    h('h3', {}, 'Course'),
    field('Course title', text(C.title, (v) => { courseOf().title = v; }, { max: 120, attrs: { id: 'course-title', placeholder: 'Welcome to ' + (S.draft.town?.name || 'Maplewood') } }), 'What the LMS shows. Empty = “Welcome to ' + (S.draft.town?.name || 'Maplewood') + '”.'),
    h('div', { class: 'grid2' },
      field('SCORM version', withId(sel(C.scormVersion || '1.2', [['1.2', 'SCORM 1.2 (works almost everywhere)'], ['2004', 'SCORM 2004 4th Edition']], (v) => { courseOf().scormVersion = v; setTimeout(renderCourse); }), 'course-version')),
      field('Mastery score (%)', withId(num(C.masteryScore, (v) => { const c = courseOf(); c.masteryScore = v == null || isNaN(v) ? null : Math.max(0, Math.min(100, Math.round(v))); }, { min: 0, max: 100, step: 1, placeholder: 'none' }), 'course-mastery'), 'Empty = finishing is enough; no pass mark.')),
    h('h3', {}, 'Required modules'),
    h('p', { class: 'note' }, `${act.length} active building${act.length === 1 ? '' : 's'}${soon ? ` · ${soon} coming soon (never counted)` : ''}. Empty lots are left out.`),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'course-all', checked: all, disabled: !canEdit(), onchange: (e) => { commit(() => { const c = courseOf(); if (e.target.checked) delete c.required; else c.required = activeIds().slice(); c.order = orderOf(c); }); renderCourse(); } }), h('span', {}, 'Every active building is required')),
    h('div', { class: 'mods', id: 'course-mods' }, act.map(chk)),
    h('div', { class: 'grid2' },
      field('Completion rule', withId(sel(C.rule || 'all', [['all', 'All required modules'], ['count', 'Any N of them']], (v) => { courseOf().rule = v; setTimeout(renderCourse); }), 'course-rule')),
      C.rule === 'count' ? field('How many (N)', withId(num(C.count, (v) => { courseOf().count = Math.max(1, Math.round(v || 1)); }, { min: 1, step: 1, max: Math.max(1, req.length) }), 'course-count'), `Out of ${req.length}.`) : h('span')),
    h('h3', {}, 'Learning path'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'course-free', checked: C.freeRoam !== false, disabled: !canEdit(), onchange: (e) => { commit(() => { const c = courseOf(); c.freeRoam = e.target.checked; c.order = orderOf(c); }); renderCourse(); } }), h('span', {}, 'Free roam: any module, any order')),
    C.freeRoam === false ? pathEditor(C) : h('p', { class: 'note' }, 'Turn free roam off to set an order. Locked modules then say “Finish … first” and the next one glows.'),
    h('h3', {}, 'Export for your LMS'),
    scormBlock(C));
}
function pathEditor(C) {
  const order = orderOf(C), wrap = h('ol', { class: 'path', id: 'course-path' });
  order.forEach((id, i) => {
    const pre = C.prereqs?.[id], val = Array.isArray(pre) ? (pre.length ? pre[0] : '_any') : '';
    const mv = (d) => { commit(() => { const c = courseOf(), o = orderOf(c), j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; c.order = o; }); renderCourse(); };
    const opts = [['', i ? 'After ' + bd(order[i - 1]).name : 'Open from the start'], ['_any', 'Any time'], ...order.filter((x) => x !== id).map((x) => [x, 'After ' + bd(x).name])];
    wrap.append(h('li', {}, h('b', {}, bd(id).name),
      sel(val, opts, (v) => { const c = courseOf(); if (!c.prereqs || Array.isArray(c.prereqs)) c.prereqs = {}; if (v === '') delete c.prereqs[id]; else c.prereqs[id] = v === '_any' ? [] : [v]; c.order = orderOf(c); }),
      h('button', { class: 'ghost', disabled: !canEdit() || i === 0, title: 'Earlier', 'aria-label': 'Move ' + bd(id).name + ' earlier', onclick: () => mv(-1) }, '↑'),
      h('button', { class: 'ghost', disabled: !canEdit() || i === order.length - 1, title: 'Later', 'aria-label': 'Move ' + bd(id).name + ' later', onclick: () => mv(1) }, '↓')));
  });
  return [h('p', { class: 'note' }, 'Modules open in this order; each one waits for the step above unless you pick something else.'), wrap];
}
function scormBlock(C) {
  const ver = C.scormVersion || '1.2';
  const vend = h('input', { type: 'checkbox', id: 'scorm-vendor', checked: S.scormVendor !== false, onchange: (e) => { S.scormVendor = e.target.checked; } });
  const out = h('div', { class: 'status', id: 'scorm-status', hidden: !S.scormStatus }, S.scormStatus ? [h('b', {}, S.scormStatus.title), h('div', {}, S.scormStatus.text)] : null);
  const php = S.backend?.kind === 'php' && S.backend.status?.features?.scormZip;
  return [
    h('p', { class: 'note' }, `One course with one launch page (a single SCO). Every active building is a module inside it, and the course reports to the LMS: progress, completion${C.masteryScore != null ? ', pass/fail' : ''}, the score and where the learner left off. Uses SCORM ${ver}; the package is built from your current draft, unsaved changes included.`),
    h('label', { class: 'check' }, vend, h('span', {}, 'Bundle three.js inside the package (works offline and in strict LMSs; about 1.3 MB more)')),
    h('div', { class: 'row' },
      h('button', { class: 'glow', id: 'scorm-export', onclick: () => exportScorm('browser') }, 'Export SCORM package'),
      php ? h('button', { class: 'ghost', id: 'scorm-server', disabled: !canEdit(), onclick: () => exportScorm('server') }, 'Build on the server') : null),
    out,
    h('p', { class: 'note' }, 'Upload the .zip to your LMS as a SCORM package. Buildings with a link report back when the learner finishes (see the README); placeholder scenarios get a “Mark complete” button.')];
}
let fflateP = null;
async function exportScorm(where) {
  const C = courseOf(), ver = C.scormVersion || '1.2', btn = $(where === 'server' ? 'scorm-server' : 'scorm-export');
  const say = (title, text, state) => { S.scormStatus = { title, text }; const o = $('scorm-status'); if (o) { o.hidden = false; o.className = 'status ' + (state || ''); o.textContent = ''; o.append(h('b', {}, title), h('div', {}, text)); } };
  if (!requiredOf(C).length) { say('Nothing to export yet', 'Mark at least one building Active and required first.', 'bad'); return; }
  if (btn) btn.disabled = true;
  try {
    say('Building the package…', 'Collecting the town files' + (S.scormVendor !== false ? ' and three.js' : '') + '.');
    const city = clone(S.draft), vendor = S.scormVendor !== false;
    let buf, name, n = 0, vendored = vendor;
    if (where === 'server') { const r = await S.backend.scormZip(ver, city, vendor); buf = r.buffer; name = r.name; vendored = r.vendored; }
    else {
      const [mod, ff] = await Promise.all([import('./scorm-export.js'), fflateP || (fflateP = import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js'))]);
      const site = new URL('../', location.href);
      const get = async (p, kind) => { const r = await fetch(/^https:/.test(p) ? p : new URL(p, site).href, { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not read ' + p + ' (' + r.status + ')'); return kind === 'text' ? r.text() : r.arrayBuffer(); };
      const extra = {}; for (const [id, p] of Object.entries(S.pending)) if (city.buildings?.[id]?.model) extra['models/' + id + '.glb'] = p.buffer;
      const siteBase = S.backend?.kind === 'php' && location.protocol === 'https:' ? site.href : '';
      const r = await mod.buildPackage({ city, version: ver, vendor, siteBase, extraBytes: extra, fetchText: (p) => get(p, 'text'), fetchBytes: (p) => get(p, 'bytes'), zipSync: ff.zipSync });
      buf = r.zip; n = r.files.length; name = 'village-' + mod.slug(city.town?.name || 'course') + '-scorm' + (ver === '2004' ? '2004' : '12') + '.zip';
      window.VillageAdmin.lastScorm = { files: r.files, manifest: r.manifest, bytes: buf.byteLength };
    }
    download(name || 'village-scorm.zip', buf, 'application/zip');
    say('SCORM package ready ✓', `${name} · ${kb(buf.byteLength)}${n ? ' · ' + n + ' files' : ''} · SCORM ${ver}${vendored ? ' · three.js bundled' : ' · three.js from the CDN'}. Upload it to your LMS.`, 'ok');
  } catch (x) { say('Could not build the package', x.message, 'bad'); }
  if (btn) btn.disabled = false;
}

// ---------------------------------------------------------------------------------------------------------------------
// Presets tab: named copies of the whole town (same backend as publishing)
async function renderPresets() {
  const box = $('tab-presets'); box.textContent = '';
  const nameIn = h('input', { type: 'text', id: 'preset-name', maxLength: 80, placeholder: 'e.g. “Spring onboarding”', disabled: !canEdit() });
  const imp = h('input', { type: 'file', id: 'preset-file', accept: '.json,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const raw = JSON.parse(await f.text()); const city = raw && raw.type === 'village-preset' ? raw.city : raw; if (!city || typeof city.buildings !== 'object') throw new Error('That file has no town in it.'); migrate(city); const nm = (raw.name || f.name.replace(/\.json$/i, '')).slice(0, 80); await S.backend.presets.save(nm, city); toast('Imported as the preset “' + nm + '”.'); renderPresets(); } catch (x) { toast('Could not import: ' + x.message, true); } } });
  fill(box,
    h('p', { class: 'note' }, 'A preset is a saved copy of the whole town: buildings, course, quests and settings. Loading one puts it in your draft as unsaved changes, so nothing goes live until you publish.' + (S.backend?.kind === 'github' ? ' On GitHub, presets are files in data/presets/ (public, like the rest of the repository).' : '')),
    h('h3', {}, 'Save the current draft'),
    h('div', { class: 'row' }, nameIn, h('button', { class: 'glow', id: 'preset-save', disabled: !canEdit(), onclick: async () => { const nm = nameIn.value.trim(); if (!nm) { nameIn.focus(); return toast('Give the preset a name first.', true); } try { await S.backend.presets.save(nm, clone(S.draft)); toast('Saved “' + nm + '”.'); renderPresets(); } catch (x) { toast(x.message, true); } } }, 'Save as preset')),
    h('div', { class: 'row' }, h('button', { class: 'ghost', id: 'preset-import', disabled: !canEdit(), onclick: () => imp.click() }, 'Import preset (.json)'), imp),
    h('h3', {}, 'Built-in wording presets'),
    h('p', { class: 'note' }, 'Ready-made wording for the whole town: stat labels, overlay names, quests and sales numbers. Your buildings, course and models stay as they are. Loading one only changes your draft.'),
    h('ul', { class: 'hist', id: 'presets-builtin' }, ...Object.values(V.theme.PRESETS).map((p) => h('li', { 'data-builtin': p.id }, h('div', {}, h('b', {}, p.name), h('small', {}, 'Built-in · ' + p.blurb)),
      h('span', { class: 'acts' }, h('button', { class: 'ghost', 'data-act': 'load wording', disabled: !canEdit(), onclick: () => { if (dirtyList().length && !confirm('Load the “' + p.name + '” wording? It replaces your unsaved wording, quests and sales numbers (Undo brings them back).')) return; commit((d) => { Object.assign(d, V.theme.apply(d, p.id)); }); toast('Loaded the “' + p.name + '” wording into your draft. Publish to make it live.'); if (S.tab === 'presets') renderPresets(); } }, 'Load wording'))))),
    h('h3', {}, 'Saved presets'));
  if (!canEdit()) { box.append(h('p', { class: 'note' }, 'Sign in to see and use presets.')); return; }
  const list = h('ul', { class: 'hist', id: 'presets' }, h('li', {}, h('span', { class: 'note' }, 'Loading…'))); box.append(list);
  let items;
  try { items = await S.backend.presets.list(); } catch (x) { list.textContent = ''; list.append(h('li', {}, h('span', { class: 'err-text' }, x.message))); return; }
  if (S.tab !== 'presets') return;
  list.textContent = '';
  if (!items.length) { list.append(h('li', {}, h('span', { class: 'note' }, 'No presets yet. Save one above.'))); return; }
  for (const p of items) {
    const act = (label, fn, cls) => h('button', { class: 'ghost' + (cls ? ' ' + cls : ''), 'data-act': label.toLowerCase(), onclick: async (e) => { e.currentTarget.disabled = true; try { await fn(); } catch (x) { toast(x.message, true); } renderPresets(); } }, label);
    list.append(h('li', { 'data-slug': p.slug }, h('div', {}, h('b', {}, p.name), h('small', {}, (p.saved_at ? new Date(p.saved_at).toLocaleString() : '') + (p.user ? ' · ' + p.user : '') + ' · ' + p.buildings + ' buildings')),
      h('span', { class: 'acts' },
        act('Load', async () => { if (dirtyList().length && !confirm('Load “' + p.name + '”? It replaces your unsaved changes (Undo brings them back).')) return; const g = await S.backend.presets.get(p.slug); const c = migrate(g.city); for (const [bid, b] of Object.entries(c.buildings)) if (b && b.model && !S.baseline.buildings?.[bid]?.model && !S.pending[bid]) b.model = null; commit((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, c); }); renderList(); toast('Loaded “' + p.name + '” into your draft. Publish to make it live.'); }),
        act('Duplicate', async () => { await S.backend.presets.duplicate(p.slug, p.name + ' (copy)'); toast('Duplicated.'); }),
        act('Export', async () => { const g = await S.backend.presets.get(p.slug); download(p.slug + '.preset.json', JSON.stringify({ type: 'village-preset', version: 1, name: g.name || p.name, city: g.city }, null, 1) + '\n', 'application/json'); }),
        act('Delete', async () => { if (!confirm('Delete the preset “' + p.name + '”? This can’t be undone.')) return; await S.backend.presets.remove(p.slug); toast('Deleted.'); }, 'danger'))));
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Usage tab: anonymous counts from api/events.php (only on your own server)
const isoDay = (d) => d.toISOString().slice(0, 10);
async function renderUsage() {
  const box = $('tab-usage'); box.textContent = '';
  const A = S.draft.analytics || (S.draft.analytics = { enabled: false, includeLearnerId: false });
  fill(box,
    h('p', { class: 'note' }, 'Anonymous counts: which buildings people visit, where they start training, and how far they get. No names, emails or IP addresses are stored; each visit gets a random id so drop-off can be counted.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'usage-on', checked: !!A.enabled, disabled: !canEdit(), onchange: (e) => { commit(() => { S.draft.analytics.enabled = e.target.checked; }, { preview: 'none' }); renderUsage(); } }), h('span', {}, 'Count visits (opt-in; takes effect when you publish)')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'usage-learner', checked: !!A.includeLearnerId, disabled: !canEdit() || !A.enabled, onchange: (e) => commit(() => { S.draft.analytics.includeLearnerId = e.target.checked; }, { preview: 'none' }) }), h('span', {}, 'Inside an LMS, include the learner id (stored only as a salted hash)')));
  if (S.backend?.kind !== 'php') { box.append(h('div', { class: 'status', id: 'usage-pages' }, h('b', {}, 'Usage counts will be available once the town is hosted on your server.'), h('div', {}, 'GitHub Pages has no server to collect them. On DreamHost, api/events.php records them and this tab shows the numbers.'))); return; }
  if (!canEdit()) { box.append(h('p', { class: 'note' }, 'Sign in to see the numbers.')); return; }
  const to = S.usageTo || isoDay(new Date()), from = S.usageFrom || isoDay(new Date(Date.now() - 29 * 86400000));
  const fIn = h('input', { type: 'date', id: 'usage-from', value: from, max: to }), tIn = h('input', { type: 'date', id: 'usage-to', value: to });
  const go = () => { S.usageFrom = fIn.value || from; S.usageTo = tIn.value || to; renderUsage(); };
  fIn.onchange = go; tIn.onchange = go;
  const quick = (n, label) => h('button', { class: 'ghost', onclick: () => { S.usageTo = isoDay(new Date()); S.usageFrom = isoDay(new Date(Date.now() - (n - 1) * 86400000)); renderUsage(); } }, label);
  const out = h('div', { id: 'usage-out' }, h('p', { class: 'note' }, 'Loading…'));
  fill(box, h('h3', {}, 'Date range'), h('div', { class: 'row' }, h('label', { class: 'f inline' }, h('span', {}, 'From'), fIn), h('label', { class: 'f inline' }, h('span', {}, 'To'), tIn)), h('div', { class: 'row' }, quick(7, 'Last 7 days'), quick(30, 'Last 30 days'), quick(90, 'Last 90 days')), out);
  let d;
  try { d = await S.backend.usage(from, to); } catch (x) { out.textContent = ''; out.append(h('p', { class: 'err-text' }, x.message)); return; }
  if (S.tab !== 'usage') return;
  out.textContent = '';
  if (!d.masterSwitch) out.append(h('p', { class: 'err-text' }, 'config.php has usage counting switched off (analytics => false).'));
  else if (!d.collecting) out.append(h('p', { class: 'note' }, 'Not collecting right now: turn on “Count visits” above and publish.'));
  const top = d.funnel[0]?.sessions || 0;
  out.append(h('h3', {}, 'Funnel · ' + d.sessions + ' visit' + (d.sessions === 1 ? '' : 's')),
    h('ul', { class: 'funnel', id: 'usage-funnel' }, d.funnel.map((f, i) => { const pct = top ? Math.round(f.sessions / top * 100) : 0, prev = i ? d.funnel[i - 1].sessions : 0, drop = i && prev ? Math.round((1 - f.sessions / prev) * 100) : null; return h('li', {}, h('span', {}, f.label), h('i', { class: 'bar' }, h('u', { style: 'width:' + pct + '%' })), h('b', {}, String(f.sessions)), drop != null && drop > 0 ? h('small', {}, '−' + drop + '%') : h('small', {}, '')); })));
  const rows = Object.entries(d.buildings || {}).map(([id, x]) => ({ id, name: bd(id).name || id, ...x })).sort((a, b) => b.visit - a.visit || a.name.localeCompare(b.name));
  out.append(h('h3', {}, 'By building'), rows.length ? h('table', { class: 'usage', id: 'usage-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Building'), h('th', {}, 'Visits'), h('th', {}, 'Started'), h('th', {}, 'Completed'), h('th', {}, 'Avg score'))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, String(r.visit)), h('td', {}, String(r.scenario_start)), h('td', {}, String(r.module_complete)), h('td', {}, r.avgScore == null ? '—' : r.avgScore + '%'))))) : h('p', { class: 'note' }, 'Nothing recorded in this range yet.'));
  if (d.days.length) { const mx = Math.max(1, ...d.days.map((x) => x.visit)); out.append(h('h3', {}, 'Visits per day'), h('div', { class: 'spark', id: 'usage-days', role: 'img', 'aria-label': 'Visits per day' }, d.days.map((x) => h('i', { title: x.day + ': ' + x.visit + ' visits, ' + x.module_complete + ' modules completed', style: 'height:' + Math.max(4, Math.round(x.visit / mx * 100)) + '%' })))); }
  out.append(h('div', { class: 'row' }, h('button', { class: 'ghost danger', id: 'usage-clear', onclick: async () => { if (!confirm('Delete every usage count? This can’t be undone.')) return; try { await S.backend.clearUsage(); toast('Usage counts cleared.'); renderUsage(); } catch (x) { toast(x.message, true); } } }, 'Clear all usage data')));
}

// ---------------------------------------------------------------------------------------------------------------------
// Publish tab
let pubStatus = null;
function renderPublish() {
  const box = $('tab-publish'); box.textContent = '';
  const changes = dirtyList();
  const msg = h('input', { type: 'text', id: 'pub-msg', maxLength: 200, value: S.pubMsg || '', placeholder: 'What changed? e.g. “Renamed the pizza place”', disabled: !canEdit(), oninput: (e) => { S.pubMsg = e.target.value; } });
  const fails = Object.entries(S.pending).filter(([id, p]) => S.draft.buildings?.[id]?.model && p.fit && !p.fit.ok).map(([id]) => bd(id).name);
  fill(box, 
    h('h3', {}, 'Changes since the last publish'),
    changes.length ? h('ul', { class: 'diff', id: 'diff' }, changes.map((c) => h('li', {}, c))) : h('p', { class: 'note', id: 'diff' }, 'Nothing to publish. Everything matches the live town.'),
    fails.length ? h('p', { class: 'err-text' }, 'Fit check problems: ' + fails.join(', ') + '. You can still publish, but have a look first.') : null,
    field('Note for the history', msg),
    h('div', { class: 'row' }, h('button', { class: 'glow', id: 'pub-go', disabled: !canEdit() || !changes.length, onclick: () => publish() }, S.backend?.kind === 'github' ? 'Publish to GitHub' : 'Publish to the live site')),
    pubStatus ? h('div', { class: 'status ' + (pubStatus.state || ''), id: 'pub-status' }, h('b', {}, pubStatus.title), pubStatus.text ? h('div', {}, pubStatus.text) : null, pubStatus.link ? h('div', {}, h('a', { href: pubStatus.link, target: '_blank', rel: 'noopener' }, pubStatus.linkText || pubStatus.link)) : null) : null,
    h('h3', {}, 'Backup'),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', id: 'exp-json', onclick: () => download('city-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(S.draft, null, 1) + '\n', 'application/json') }, 'Export city.json'),
      h('button', { class: 'ghost', id: 'imp-json', disabled: !canEdit(), onclick: () => $('imp-file').click() }, 'Import city.json'),
      h('input', { type: 'file', id: 'imp-file', accept: '.json,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const raw = JSON.parse(await f.text()); const c = raw && raw.type === 'village-preset' ? raw.city : raw; if (!c || typeof c.buildings !== 'object') throw new Error('That file has no buildings.'); migrate(c); for (const [bid, b] of Object.entries(c.buildings)) if (b && b.model && !S.baseline.buildings?.[bid]?.model && !S.pending[bid]) b.model = null; commit((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, c); }); renderTab(); toast('Imported. Review the changes, then publish.'); } catch (x) { toast('Could not import: ' + x.message, true); } } })),
    h('p', { class: 'note' }, 'Export saves your current draft (unsaved changes included) to this device. Import loads one back as unsaved changes; Undo reverses it.'),
    S.backend?.kind === 'php' && canEdit() ? historyBlock() : null);
}
function historyBlock() {
  const wrap = h('div', {}, h('h3', {}, 'History'), h('p', { class: 'note' }, 'Loading…'));
  S.backend.history().then((d) => {
    wrap.textContent = ''; wrap.append(h('h3', {}, 'History'));
    const list = h('ul', { class: 'hist', id: 'hist' });
    for (const r of d.revisions) list.append(h('li', {}, h('div', {}, h('b', {}, r.message || 'Update'), h('small', {}, new Date(r.saved_at).toLocaleString() + ' · ' + (r.user || '—') + ' · ' + r.rev)),
      r.rev === d.current ? h('span', { class: 'chip on' }, 'Live') : h('button', { class: 'ghost', disabled: !canEdit(), onclick: async () => { if (dirtyList().length && !confirm('You have unsaved changes. Restore anyway? They will be lost.')) return; try { await S.backend.restore(r.rev); await loadCity(); toast('Restored. The live site shows it now.'); } catch (x) { toast(x.message, true); } } }, 'Restore')));
    wrap.append(list);
  }).catch((x) => { wrap.textContent = ''; wrap.append(h('h3', {}, 'History'), h('p', { class: 'err-text' }, x.message)); });
  return wrap;
}
async function publish(force) {
  if (!canEdit()) return toast('Sign in first.', true);
  const changes = dirtyList(); if (!changes.length) return;
  const city = clone(S.draft); const { uploads, removals } = uploadsAndRemovals(city);
  const message = (S.pubMsg || '').trim() || (changes.length === 1 ? changes[0] : `Update the city (${changes.length} changes)`);
  const step = (t) => { pubStatus = { title: 'Publishing…', text: t }; renderPublish(); };
  $('pub-go') && ($('pub-go').disabled = true);
  try {
    const r = await S.backend.publish({ city, message, uploads, removals, force }, step);
    S.lastPublish = { updatedAt: city.updatedAt, rev: r.rev, sha: r.sha };
    for (const id of Object.keys(uploads)) delete S.pending[id];
    S.baseline = clone(city); S.draft = clone(city); S.baseRev = r.rev; S.undo = []; S.pubMsg = '';
    const live = new URL('../', location.href).href;
    pubStatus = { state: r.live ? 'ok' : '', title: r.live ? 'Published ✓' : 'Committed ✓', text: r.text, link: r.url || live, linkText: r.url ? 'See the commit on GitHub' : 'Open the live site' };
    afterChange('rebuild'); renderPublish();
    if (S.backend.watch && r.sha) S.backend.watch(r.sha, (state, url) => {
      const T = { queued: ['Waiting for GitHub Pages…', ''], deploying: ['Deploying to GitHub Pages…', ''], live: ['Live ✓', 'ok'], failed: ['The Pages deploy failed', 'bad'], slow: ['Still deploying — check GitHub', ''] }[state];
      pubStatus = { state: T[1], title: T[0], text: state === 'live' ? 'The phone link shows the new town now (give it a refresh).' : r.text, link: state === 'live' ? live : (url || r.url), linkText: state === 'live' ? 'Open the live site' : 'Watch the deploy on GitHub' };
      if (S.tab === 'publish') renderPublish();
    });
  } catch (x) {
    if (x.status === 409 && confirm(x.message + '\n\nPublish anyway and overwrite?')) { S.forceNext = true; try { return await publish(true); } finally { S.forceNext = false; } }
    pubStatus = { state: 'bad', title: 'Not published', text: x.message }; renderPublish();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// sign in / out
function openSignin() {
  const m = $('signin'), body = $('signin-body'); body.textContent = ''; $('signin-title').textContent = 'Sign in';
  body.append(S.backend.signinForm(async (user) => { S.user = user; m.hidden = true; await loadCity(); toast('Signed in. Changes stay unsaved until you publish.'); }));
  m.hidden = false; const first = body.querySelector('input'); if (first) first.focus();
}
function openPassword() {
  if (!S.user || S.backend.kind !== 'php') return;
  const m = $('signin'), body = $('signin-body'); body.textContent = ''; $('signin-title').textContent = 'Change password';
  const err = h('div', { class: 'err-text', hidden: true });
  const cur = h('input', { type: 'password', id: 'pw-current', autocomplete: 'current-password', required: true }), nx = h('input', { type: 'password', id: 'pw-next', autocomplete: 'new-password', minLength: 10, required: true });
  body.append(h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true;
    try { await S.backend.call('auth.php', { method: 'POST', json: { action: 'password', current: cur.value, next: nx.value } }); m.hidden = true; toast('Password changed.'); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
  } }, h('p', { class: 'note' }, 'Change the password for ' + S.user + '. At least 10 characters.'),
    h('label', { class: 'f' }, h('span', {}, 'Current password'), cur), h('label', { class: 'f' }, h('span', {}, 'New password'), nx), err,
    h('div', { class: 'row' }, h('button', { class: 'glow', type: 'submit', id: 'pw-go' }, 'Change password'))));
  m.hidden = false; cur.focus();
}
$('who').onclick = openPassword;
$('signin-close').onclick = () => { $('signin').hidden = true; };
$('btn-signin').onclick = openSignin;
$('btn-signout').onclick = async () => { if (dirtyList().length && !confirm('Sign out? Unsaved changes stay in this tab, but you cannot publish them until you sign in again.')) return; await S.backend.signout(); S.user = null; renderChrome(); renderTab(); toast(S.backend.kind === 'github' ? 'Signed out. The token was removed from this browser.' : 'Signed out.'); };
$('btn-undo').onclick = () => undo();
$('btn-discard').onclick = () => discard();
$('q').oninput = () => renderList();
document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
addEventListener('beforeunload', (e) => { if (dirtyList().length) { e.preventDefault(); e.returnValue = ''; } });

async function loadCity() {
  const { city, rev } = await S.backend.load();
  migrate(city);
  S.baseline = clone(city); S.draft = clone(city); S.baseRev = rev; S.undo = []; S.pending = {};
  renderChrome(); renderList(); renderTab(); reloadPreview();
}

(async function boot() {
  const { a, user } = await detectBackend();
  S.backend = a; S.user = user || null;
  await loadCity();
  const first = new URLSearchParams(location.search).get('b'); if (first && lot(first)) select(first);
  if (!S.user && new URLSearchParams(location.search).has('signin')) openSignin();
})();
