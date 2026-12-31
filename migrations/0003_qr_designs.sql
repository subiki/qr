CREATE TABLE IF NOT EXISTS qr_designs (
  slug TEXT PRIMARY KEY REFERENCES codes(slug),
  design_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
