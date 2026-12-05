# Deploy the Village to DreamHost (PHP + optional MySQL)

The site is plain files. The admin (`/admin/`) talks to the small PHP API in `api/`; no framework, no Composer.
GitHub Pages stays useful for phone testing, but this is the real home.

## 1. Prepare the domain (DreamHost panel, once)
1. **HTTPS:** Websites → Secure Certificates → add the free Let's Encrypt certificate for the domain.
   Sign-in only works over https (`require_https` in config.php).
2. **PHP version:** Websites → Manage Websites → your domain → Settings → PHP → pick **8.1 or newer** (8.2/8.3 are fine).
3. **SFTP user:** Websites → SFTP Users (or Users) → note the user that owns the domain and enable SFTP.
4. **MySQL (optional):** the default stores everything in files, which is fine for one admin.
   If you want MySQL: Websites → MySQL Databases → create a database (e.g. `village`), a user and a hostname
   (something like `mysql.yourdomain.com`). Keep the three values for step 3.

## 2. Upload (SFTP)
Connect with any SFTP app (Cyberduck, FileZilla, Transmit) to your domain's server as that user and upload the
contents of the `village/` folder into the domain's folder (e.g. `/home/USER/yourdomain.com/`), or into a subfolder
such as `/home/USER/yourdomain.com/village/` (everything works from a subfolder too). Include the dotfiles
(`.htaccess`, `api/.htaccess`, `storage/.htaccess`) — turn on "show hidden files" in the SFTP app.
You do not need `tools/`, `reference/`, `README.md`, `HANDOFF.md` or `village-layout.glb` on the server.

Make sure these folders are writable by your user (they are by default on DreamHost): `data/`, `models/`, `storage/`, `js/`
(the admin rewrites `data/city.json` and `js/city-default.js` when you publish).

## 3. Run the setup once
1. Open `https://yourdomain.com/admin/setup.php` (add `/village` if you used a subfolder).
2. It creates `storage/setup-code.txt`. Download that file over SFTP (or open it in the DreamHost file manager)
   and type the code into the page. This proves it's you; the code is never shown on the web.
3. Choose a username and a long password, and choose **Files** (default) or **MySQL** (enter host, database,
   user, password from step 1.4; the page tests the connection and creates the tables — see *Database tables* below).
4. Setup writes `config.php` (blocked from the web by `.htaccess`) and creates the admin user.
5. **Delete `admin/setup.php` from the server.** (It already refuses to run again once a user exists, but delete it anyway.)

Alternative with SSH: `php admin/setup.php --username=todd` (it asks for the password).

## 4. Use it
- Public town: `https://yourdomain.com/` (read-only; no export, no editing).
- Admin: `https://yourdomain.com/admin/` — or add `?admin` to the town URL, or long-press the town title.
- Sign in, edit, then **Publish**. Changes are live immediately (the town reads `api/city.php`).
- History (Publish tab) keeps the last 200 versions; each can be restored. Replaced or deleted models are backed up in `storage/history/models/`.

## 5. Check the locks (takes a minute)
These should all give **403 or 404** in a browser:
`/config.php`, `/storage/users.json`, `/storage/`, `/api/_lib.php`, `/README.md`, `/tools/verify.mjs`.
`/api/city.php` should show the city JSON, and `/api/events.php?ping=1` a small `{"api":"village-events",…}` reply.
`/storage/events/` and `/storage/presets/` must be blocked too (they are, by `storage/.htaccess`).

## 6. Usage counts (optional, anonymous)
- `config.php` has a master switch: `'analytics' => true` (default). `false` turns collecting off everywhere.
- Then in the admin: **Usage → Count visits** and **Publish**. Nothing is collected until you do.
- **Stored per event:** day, time, a random per-visit id, the kind (visit / scenario_start / module_complete /
  course_complete), the building and the score.
- **Never stored:** IP addresses, user agents or names. The per-hour abuse limit (`analytics_max_per_hour`, default 900)
  only uses a hashed file name that is deleted after two hours.
- **Learner id:** only kept with **Include the learner id** ticked, and then only as a salted hash
  (salt in `storage/analytics-salt.txt`).
- **Retention:** `analytics_keep_days` (default 400) for the file store; clear everything from the Usage tab.
- **Files mode:** `storage/events/YYYY-MM-DD.jsonl`.

## 7. Presets
Admin → Presets saves named copies of the whole town (`max_presets`, default 60). Files mode: `storage/presets/<slug>.json`.

## 8. SCORM package for your LMS
1. Admin → **Course**: pick the SCORM version (1.2 works almost everywhere; 2004 4th Edition if your LMS prefers it),
   the required modules, the rule, an optional mastery score and the learning path.
2. Keep **Bundle three.js inside the package** ticked (works offline and in LMSs that block CDNs), then
   **Export SCORM package** (built in your browser) or **Build on the server** (needs PHP's `zip` extension, which
   DreamHost has; bundling three.js from the server also needs outbound https).
3. In the LMS: add a new course / activity → upload the .zip as a **SCORM package** → launch it once as a learner to
   check progress shows ("1 of 5 modules complete") and that it resumes where you left off.
4. **Usage counts from inside the LMS** only work when the package was built from the https site with Count visits
   on (the package then points at `https://yourdomain.com/api/events.php`; `events.php` allows cross-origin posts).
5. Re-export after you change the town. The package is a snapshot of the draft at export time.

## Database tables (MySQL / SQLite)
Created automatically on first use (`CREATE TABLE IF NOT EXISTS`):

| Table | Columns | What |
|---|---|---|
| `village_revisions` | id, rev, saved_at, username, message, body | every published city (history / restore) |
| `village_users` | id, username, pass_hash, created_at | admin sign-ins |
| `village_events` (v7) | id, day (indexed), at, sid, kind, building, score, learner | anonymous usage counts |
| `village_presets` (v7) | id, slug (unique), name, saved_at, username, buildings, body | saved presets |

## Notes
- **Bigger models:** PHP's upload limit may be lower than the admin's 20 MB. If a large .glb upload fails, create
  `/home/USER/.php/8.x/phprc` (8.x = your PHP version) with
  `upload_max_filesize = 24M` and `post_max_size = 26M`, then wait a few minutes. Keep models small anyway (phones).
- **Change your password:** sign in and click “Signed in as …” (top right) → Change password.
- **Forgot the password:** over SSH run `php admin/setup.php --username=todd` (sets a new password), or upload setup.php again,
  delete `storage/users.json` (files mode) and run it.
- **Move private storage outside the web root (optional):** set `'storage_dir' => '/home/USER/village-storage'` in config.php
  and move the `storage/` contents there.
- **Backups:** download `data/`, `models/` and `storage/` (and export the MySQL database in the panel if you use it).
- **Upgrading from v6:** upload the new files over the old ones (keep `config.php`, `data/`, `models/`, `storage/`). Buildings that were hidden become empty lots; the new tables are created on first use.

## Upgrading to v8
- No database change. `api/_lib.php` now accepts schema 3 (a `theme` object of sparse wording overrides, a `modules` label
  and a numeric `economy.monthlyGoal`). Older saved cities still load and are migrated in the browser; the next Publish saves schema 3.
- Upload the new files over the old ones (keep `config.php` and `storage/`). A saved city from v7 will show the Sales & Support
  wording by default; to keep the old town words, open Admin → Presets → Built-in wording presets → Classic town → Load wording, then Publish.
