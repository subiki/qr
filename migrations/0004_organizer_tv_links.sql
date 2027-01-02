CREATE TABLE IF NOT EXISTS organizer_tv_links (
  display TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE REFERENCES codes(slug)
);
