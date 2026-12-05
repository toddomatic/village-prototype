<?php
/* config.sample.php — copy to config.php (admin/setup.php does this for you) and adjust.
 * config.php is blocked from the web by .htaccess and is never committed. */
return [
    // Flat files (default, simplest on DreamHost): leave 'db' => null.
    // MySQL (optional): create the database in the DreamHost panel (Goodies -> MySQL Databases), then fill this in.
    // The city data, admin users and the revision history then live in MySQL; models stay in models/.
    'db' => null,
    // 'db' => ['dsn' => 'mysql:host=mysql.example.com;dbname=village;charset=utf8mb4', 'user' => 'village_admin', 'pass' => 'change-me'],

    'require_https' => true,          // sign-in and saving only over https (keep this on in production)
    'max_model_mb' => 20,             // largest .glb accepted (PHP's upload_max_filesize must be at least this)
    'history_keep' => 200,            // how many city revisions to keep
    'session_minutes' => 120,         // idle sign-out
    'login_max_failures' => 5,        // wrong passwords per IP before a 15-minute pause
    'login_window_minutes' => 15,
    // Usage counts (admin -> Usage). Nothing is collected until the admin also turns "Count visits" on there.
    // Set to false to switch api/events.php off for good. No IP addresses or names are ever stored.
    'analytics' => true,
    'analytics_keep_days' => 400,     // older usage rows are deleted
    'max_presets' => 60,              // saved town presets (admin -> Presets)
    // Optional: move private storage outside the web root, e.g. '/home/USERNAME/village-storage'
    // 'storage_dir' => __DIR__ . '/storage',
];
