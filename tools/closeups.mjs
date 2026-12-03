// Dev helper: select each building id given on the command line and save a close-up screenshot (default /tmp/village-shots).
// Usage: node tools/closeups.mjs hospital hotel law
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
let pw; for (const p of ['playwright-core', '/tmp/pw/node_modules/playwright-core']) { try { pw = require(p); break; } catch {} }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '/tmp/village-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
const b = await pw.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 760 } });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[console]', m.text()); }); p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto('file://' + path.join(ROOT, 'index.html'));
await p.waitForFunction(() => window.VillageApp && window.VillageApp.frames() >= 1, null, { timeout: 90000 }); await p.waitForTimeout(1500);
for (const id of process.argv.slice(2)) {
  await p.evaluate((id) => { document.getElementById('sidebar').classList.remove('open'); window.VillageApp.select(id); }, id);
  await p.waitForTimeout(1800); await p.screenshot({ path: path.join(SHOTS, `closeup-${id}.png`) });
}
await b.close();
