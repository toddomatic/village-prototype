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
 * postMessage; names, descriptions and scenarios update instantly, other edits rebuild the preview in a couple of seconds. */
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
const bd = (id, c = S.draft) => {
  const b = (c.buildings[id] = c.buildings[id] || { name: lot(id).name, category: lot(id).type, sign: lot(id).sign, description: '', hidden: false, stats: {}, scenario: {}, model: null });
  for (const k of ['stats', 'scenario']) if (!b[k] || typeof b[k] !== 'object' || Array.isArray(b[k])) b[k] = {}; // PHP can hand back [] for {}
  return b;
};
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

async function detectBackend() {
  try {
    const r = await fetch('../api/auth.php', { cache: 'no-store', credentials: 'same-origin' });
    if (r.ok && /json/.test(r.headers.get('content-type') || '')) { const d = await r.json(); if (d && d.api === 'village') return { a: PhpAdapter(d), user: d.user }; }
  } catch { /* no server */ }
  const a = GitHubAdapter(); return { a, user: await a.resume() };
}

// ---------------------------------------------------------------------------------------------------------------------
// draft + undo
function commit(mutate, { preview = 'rebuild' } = {}) {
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
  const qa = a.quests || [], qb = b.quests || [];
  const qIds = new Set([...qa.map((q) => q.id), ...qb.map((q) => q.id)]);
  for (const id of qIds) { const x = qa.find((q) => q.id === id), y = qb.find((q) => q.id === id); if (!x) out.push(`Quest added: ${y.title}`); else if (!y) out.push(`Quest removed: ${x.title}`); else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`Quest edited: ${y.title}`); }
  if (qa.map((q) => q.id).join() !== qb.map((q) => q.id).filter((id) => qa.some((q) => q.id === id)).join() && qa.length === qb.length) out.push('Quest order changed');
  for (const id of ids()) {
    const x = a.buildings?.[id] || {}, y = b.buildings?.[id] || {}, nm = y.name || x.name || id;
    if (fmt(x.name) !== fmt(y.name)) out.push(`Renamed ${fmt(x.name)} → ${fmt(y.name)}`);
    if (fmt(x.category) !== fmt(y.category)) out.push(`${nm}: category ${L.CATEGORIES[x.category]?.label || x.category} → ${L.CATEGORIES[y.category]?.label || y.category}`);
    if (fmt(x.sign) !== fmt(y.sign)) out.push(`${nm}: sign “${fmt(x.sign)}” → “${fmt(y.sign)}”`);
    if (fmt(x.description) !== fmt(y.description)) out.push(`${nm}: description edited`);
    if (!!x.hidden !== !!y.hidden) out.push(`${nm}: ${y.hidden ? 'hidden from the public map' : 'shown on the public map again'}`);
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
function patchPreview(id) { const b = bd(id); post({ type: 'village:patch', id, fields: { name: b.name, description: b.description || '', scenario: b.scenario || {} } }); }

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
    list.append(h('button', { class: 'bitem' + (r.id === S.selected ? ' sel' : '') + (r.b.hidden ? ' hid' : ''), style: '--c:' + r.c.color, 'data-id': r.id, role: 'option', onclick: () => select(r.id) },
      h('i'), h('span', {}, r.b.name), r.b.model ? h('small', {}, '3D') : null, r.b.hidden ? h('small', {}, 'hidden') : null, edited ? h('small', { class: 'ed' }, 'edited') : null));
  }
}
function select(id, { fromPreview } = {}) {
  S.selected = id; renderList();
  if (!fromPreview) post({ type: 'village:select', id });
  if (S.tab !== 'building' && S.tab !== 'models') setTab('building'); else renderTab();
  const el = document.querySelector('.bitem.sel'); if (el) el.scrollIntoView({ block: 'nearest' });
}
function setTab(t) { S.tab = t; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.tab').forEach((x) => { x.hidden = x.id !== 'tab-' + t; }); renderTab(); }
function renderTab() { ({ building: renderBuilding, models: renderModels, town: renderTown, quests: renderQuests, publish: renderPublish })[S.tab](); }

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
    field('Business name', text(b.name, (v) => { b.name = v; }, { max: 80, instant: () => patchPreview(id), attrs: { id: 'ed-name' } }), 'Shows in the list, labels and the info card right away.'),
    field('Category', sel(b.category, Object.entries(L.CATEGORIES).map(([k, c]) => [k, c.label]), (v) => { bd(id).category = v; })),
    field('Sign text', text(b.sign, (v) => { b.sign = v.toUpperCase(); }, { max: 40 }), 'Painted on the building (rebuilds the preview).'),
    field('Description', text(b.description, (v) => { b.description = v; }, { area: true, max: 600, instant: () => patchPreview(id), attrs: { id: 'ed-desc' } }), 'A line or two for the info card.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !b.hidden, disabled: !canEdit(), id: 'ed-visible', onchange: (e) => commit(() => { bd(id).hidden = !e.target.checked; }) }), h('span', {}, 'Visible on the public map')),
    h('h3', {}, 'Town data for this building'),
    h('p', { class: 'note' }, 'Leave a box empty to keep the simulated number.'),
    h('div', { class: 'grid2' }, stat('residents', 'Residents', { min: 0, step: 1 }), stat('workers', 'Staff', { min: 0, step: 1 }), stat('value', 'Property value (0–100)', { min: 0, max: 100 }), stat('happiness', 'Happiness (0–100)', { min: 0, max: 100 })),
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
    buildings: ids().map((id) => { const l = lot(id), b = bd(id); return { id, name: b.name, category: b.category, x: l.x, z: l.z, width: l.w, depth: l.d, height: l.h, facing: l.facing, rotationY: { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 }[l.facing], hidden: !!b.hidden, model: b.model ? b.model.url : null }; }),
    roads: L.ROADS.map((r) => ({ id: r.id, name: r.name, kind: r.kind, width: r.width, points: r.points || null, cx: r.cx, cz: r.cz, r: r.r })), bounds: L.BOUNDS };
}

// ---------------------------------------------------------------------------------------------------------------------
// Town tab
function renderTown() {
  const box = $('tab-town'); box.textContent = '';
  const c = S.draft;
  const sec = (k) => (c[k] = c[k] || {});
  const n = (secName, key, label, o) => field(label, num(sec(secName)[key], (v) => { if (v == null || isNaN(v)) delete sec(secName)[key]; else sec(secName)[key] = v; }, o || {}));
  fill(box, 
    h('h3', {}, 'Town'),
    field('Town name', text(c.town?.name, (v) => { sec('town').name = v; }, { max: 60, attrs: { id: 'town-name' } }), 'Used in greetings and messages.'),
    field('Tagline', text(c.town?.tagline, (v) => { sec('town').tagline = v; }, { max: 140 })),
    h('h3', {}, 'Budget'),
    h('div', { class: 'grid2' }, n('economy', 'startingBalance', 'Starting balance ($)', { step: 100 }), n('economy', 'taxPerResident', 'Tax per resident ($/mo)'), n('economy', 'taxPerWorker', 'Tax per worker ($/mo)'), n('economy', 'upkeepPerRoadMetre', 'Road upkeep ($/m/mo)'), n('economy', 'upkeepPerUtility', 'Utility upkeep ($/mo)'), n('economy', 'visitBonus', 'Community bonus per visit ($)')),
    h('h3', {}, 'Population & mood'),
    h('p', { class: 'note' }, 'Scales apply to the whole simulated town; per-building numbers on the Building tab win.'),
    h('div', { class: 'grid2' }, n('overlay', 'residentsScale', 'Residents ×', { step: 0.05, min: 0 }), n('overlay', 'workersScale', 'Workers ×', { step: 0.05, min: 0 }), n('overlay', 'happinessBias', 'Happiness ± points', { step: 1 }), n('overlay', 'valueBias', 'Property value ± points', { step: 1 }), n('happiness', 'visitBoost', 'Happiness boost from exploring', { step: 0.05, min: 0 })),
    h('h3', {}, 'Data layers'),
    h('div', { class: 'grid2' }, n('overlay', 'trafficScale', 'Traffic ×', { step: 0.05, min: 0, max: 3 }), n('overlay', 'seed', 'Simulation seed', { step: 1 })),
    h('h3', {}, 'Progress'),
    h('div', { class: 'grid2' }, n('progress', 'xpPerBuilding', 'XP per building explored', { step: 10, min: 0 })),
    h('h3', {}, 'Training scenarios'),
    field('Links open', sel(c.scenarios?.open || 'iframe', [['iframe', 'Inside the town (iframe)'], ['tab', 'In a new tab']], (v) => { sec('scenarios').open = v; })));
}

// ---------------------------------------------------------------------------------------------------------------------
// Quests tab
const QTYPES = [['visit', 'Visit a building'], ['visitCount', 'Visit any N buildings'], ['visitCategory', 'Visit N of a category'], ['layer', 'Turn on a data layer'], ['night', 'View after dark'], ['weather', 'Pick a weather'], ['photo', 'Use photo mode'], ['hotspot', 'Click a traffic hot spot']];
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
    if (q.type === 'layer') extra.push(field('Layer', sel(q.layer || '', [['', '— pick —'], ['power', 'Power grid'], ['water', 'Water mains'], ['sewer', 'Sewer'], ['population', 'Population'], ['value', 'Property value'], ['happiness', 'Happiness'], ['traffic', 'Traffic'], ['zoning', 'Land use']], (v) => { S.draft.quests[i].layer = v; })));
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
      h('input', { type: 'file', id: 'imp-file', accept: '.json,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const c = JSON.parse(await f.text()); if (!c || typeof c.buildings !== 'object') throw new Error('That file has no buildings.'); for (const [bid, b] of Object.entries(c.buildings)) if (b && b.model && !S.baseline.buildings?.[bid]?.model && !S.pending[bid]) b.model = null; commit((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, c); }); renderTab(); toast('Imported. Review the changes, then publish.'); } catch (x) { toast('Could not import: ' + x.message, true); } } })),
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
  for (const id of ids()) bd(id, city);
  city.quests = city.quests || [];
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
