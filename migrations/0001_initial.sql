CREATE TABLE IF NOT EXISTS codes (
  slug TEXT PRIMARY KEY,
  destination TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  scans INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_scan_at TEXT,
  last_checked_at TEXT,
  health_status TEXT,
  http_status INTEGER,
  health_detail TEXT
);
CREATE INDEX IF NOT EXISTS codes_checks ON codes(enabled, last_checked_at);
