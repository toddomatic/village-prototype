/* scorm-export.js — builds the SCORM package for the whole town (one SCO; each Active building is a module inside it).
 * Pure functions + an injected zipper, so the admin (fflate from the CDN) and tools/verify.mjs (fflate from npm) share it.
 *
 *   const zip = await buildPackage({ city, version: '1.2' | '2004', fetchText, fetchBytes, zipSync, vendor: true });
 *
 * What goes in: index.html (marked as a package, import map pointed at the bundled three.js when vendor is on), styles.css,
 * every js/*.js the page loads, data/city.json + js/city-default.js from the draft, models the city uses, relative scenario
 * pages, and imsmanifest.xml. What never goes in: admin/, api/, storage/, tools/, config.php, docs, reference images. */

export const THREE_VERSION = '0.170.0';
export const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@' + THREE_VERSION + '/';
/** three.js files the public page can import (GLTFLoader only when a building has an uploaded model). */
export const THREE_FILES = ['build/three.module.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/BufferGeometryUtils.js'];
export const NEVER = /^(admin|api|storage|tools|reference|node_modules)\/|^config(\.sample)?\.php$|\.md$|\.mjs$|^\.|(^|\/)\.htaccess$/;

const xml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
export const slug = (s) => (String(s || 'village').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'village').slice(0, 48);

/** The js/ files index.html loads (city-default.js + the ordered list in its loader). */
export function scriptList(indexHtml) {
  const out = new Set();
  for (const m of indexHtml.matchAll(/src="(js\/[a-z0-9-]+\.js)/g)) out.add(m[1]);
  const arr = indexHtml.match(/const files = \[([^\]]+)\]/);
  if (arr) for (const m of arr[1].matchAll(/'([a-z0-9-]+)'/g)) out.add('js/' + m[1] + '.js');
  return [...out];
}

/** index.html as it runs inside the LMS: flagged as a package (no admin, no api/ calls) and, optionally, offline three.js. */
export function packageIndex(indexHtml, version, vendor) {
  const tag = '<meta name="village-package" content="' + (version === '2004' ? 'scorm2004' : 'scorm12') + '">';
  let s = indexHtml.replace(/<meta name="village-package"[^>]*>\s*/g, '');
  s = s.replace(/(<meta charset="[^"]*">)/i, '$1\n' + tag);
  if (vendor) s = s.split(THREE_CDN + 'build/three.module.js').join('./vendor/three/build/three.module.js').split(THREE_CDN + 'examples/jsm/').join('./vendor/three/examples/jsm/');
  return s;
}

/** The city as packaged: SCORM version pinned, usage endpoint made absolute (the LMS serves the files from elsewhere). */
export function packageCity(city, version, siteBase) {
  const c = JSON.parse(JSON.stringify(city));
  c.course = Object.assign({}, c.course || {}, { scormVersion: version === '2004' ? '2004' : '1.2' });
  if (c.analytics && c.analytics.enabled) {
    const ep = c.analytics.endpoint || 'api/events.php';
    if (!/^https:\/\//.test(ep) && siteBase && /^https:\/\//.test(siteBase)) c.analytics.endpoint = new URL(ep, siteBase).href;
    else if (!/^https:\/\//.test(ep)) c.analytics.enabled = false; // nowhere to send them from inside an LMS
  }
  c.packagedAt = new Date().toISOString();
  return c;
}
export function cityDefaultJs(city) {
  return '/* city-default.js — GENERATED for this SCORM package. */\nwindow.Village = window.Village || {};\nwindow.Village.CITY_DEFAULT = ' + JSON.stringify(city, null, 1) + ';\n';
}

/** imsmanifest.xml for one SCO that launches index.html. SCORM 1.2, or 2004 4th Edition. */
export function buildManifest({ version, title, identifier, files, masteryScore }) {
  const id = xml(identifier || 'village-course'), t = xml(title || 'Village course');
  const fileTags = files.filter((f) => f !== 'imsmanifest.xml').map((f) => '      <file href="' + xml(f) + '"/>').join('\n');
  if (version === '2004') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${id}" version="1"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 4th Edition</schemaversion>
  </metadata>
  <organizations default="org-${id}">
    <organization identifier="org-${id}">
      <title>${t}</title>
      <item identifier="item-${id}" identifierref="res-${id}">
        <title>${t}</title>${masteryScore != null ? `
        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="course-mastery" satisfiedByMeasure="false">
              <imsss:minNormalizedMeasure>${(masteryScore / 100).toFixed(2)}</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>` : ''}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res-${id}" type="webcontent" adlcp:scormType="sco" href="index.html">
${fileTags}
    </resource>
  </resources>
</manifest>
`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${id}" version="1"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org-${id}">
    <organization identifier="org-${id}">
      <title>${t}</title>
      <item identifier="item-${id}" identifierref="res-${id}" isvisible="true">
        <title>${t}</title>${masteryScore != null ? `
        <adlcp:masteryscore>${Math.round(masteryScore)}</adlcp:masteryscore>` : ''}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res-${id}" type="webcontent" adlcp:scormtype="sco" href="index.html">
${fileTags}
    </resource>
  </resources>
</manifest>
`;
}

/** Relative scenario pages the city links to (single files; anything else should be an https:// link). */
export function scenarioFiles(city) {
  const out = new Set();
  for (const b of Object.values(city.buildings || {})) {
    const u = b && b.scenario && b.scenario.url; if (!u || /^[a-z]+:/i.test(u) || u.startsWith('//')) continue;
    const p = u.replace(/^\.\//, '').split(/[?#]/)[0];
    if (p && !p.startsWith('../') && !p.startsWith('/') && !NEVER.test(p)) out.add(p);
  }
  return [...out];
}

/** Build the zip. fetchText/fetchBytes read a site file by relative path (e.g. 'js/main.js'); extraBytes overrides (unpublished models). */
export async function buildPackage({ city, version, fetchText, fetchBytes, zipSync, vendor = true, siteBase = '', extraBytes = {}, title }) {
  const enc = new TextEncoder(), files = {};
  const put = (p, data) => { if (NEVER.test(p)) throw new Error('Refusing to package ' + p); files[p] = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data); };
  const idx = await fetchText('index.html');
  const c = packageCity(city, version, siteBase);
  put('index.html', packageIndex(idx, version, vendor));
  put('styles.css', await fetchText('styles.css'));
  for (const p of scriptList(idx)) put(p, p === 'js/city-default.js' ? cityDefaultJs(c) : await fetchText(p));
  put('data/city.json', JSON.stringify(c, null, 1) + '\n');
  for (const [id, b] of Object.entries(c.buildings || {})) {
    if (!b || !b.model || !b.model.url || b.status === 'empty') continue;
    const p = 'models/' + id + '.glb'; put(p, extraBytes[p] || await fetchBytes(p));
  }
  for (const p of scenarioFiles(c)) { try { put(p, await fetchBytes(p)); } catch (e) { /* missing page: the town shows Coming soon */ } }
  if (vendor) for (const f of THREE_FILES) put('vendor/three/' + f, await fetchBytes(THREE_CDN + f));
  const list = Object.keys(files).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
  const C = c.course || {};
  const manifest = buildManifest({ version, title: title || C.title || ('Welcome to ' + ((c.town && c.town.name) || 'the village')), identifier: 'village-' + slug((c.town && c.town.name) || 'course'), files: list, masteryScore: typeof C.masteryScore === 'number' ? C.masteryScore : null });
  files['imsmanifest.xml'] = enc.encode(manifest);
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: /\.(glb|png|jpg)$/.test(k) ? 0 : 6 }]])));
  return { zip, files: Object.keys(files), manifest, city: c };
}
