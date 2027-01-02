export const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS codes (
  slug TEXT PRIMARY KEY, destination TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  scans INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_scan_at TEXT,
  last_checked_at TEXT, health_status TEXT, http_status INTEGER, health_detail TEXT
)`;
const initialized = new WeakMap();
export async function database(env) {
  if (!env.DB) throw new Error('DB binding missing');
  if (!initialized.has(env.DB)) {
    const pending = (async () => {
      await env.DB.prepare(CREATE_TABLE).run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS codes_checks ON codes(enabled, last_checked_at)').run();
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS admin_login_challenges (nonce_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)').run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS admin_login_challenges_expiry ON admin_login_challenges(expires_at)').run();
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL)').run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions(expires_at)').run();
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS organizer_tv_links (display TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE REFERENCES codes(slug))').run();
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS qr_designs (slug TEXT PRIMARY KEY REFERENCES codes(slug), design_json TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
    })();
    initialized.set(env.DB, pending);
    pending.catch(() => initialized.delete(env.DB));
  }
  await initialized.get(env.DB);
  return env.DB;
}
export const getCode = (db, slug) => db.prepare('SELECT * FROM codes WHERE slug = ?').bind(slug).first();
export async function checkCode(db, record, probe) {
  const result = await probe(record.destination);
  const now = new Date().toISOString();
  // A simultaneous edit must not leave a health result for a stale destination.
  await db.prepare('UPDATE codes SET last_checked_at=?, health_status=?, http_status=?, health_detail=? WHERE slug=? AND destination=? AND updated_at=?')
    .bind(now, result.health_status, result.http_status, result.health_detail, record.slug, record.destination, record.updated_at).run();
  return getCode(db, record.slug);
}
