CREATE TABLE candidate_photos (
  candidate_id TEXT PRIMARY KEY REFERENCES ai_candidates(id) ON DELETE CASCADE,
  media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  attempted_at TEXT NOT NULL
);
