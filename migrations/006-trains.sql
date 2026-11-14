-- Extend the category constraint without changing existing ideas or references.
CREATE TABLE ideas_next (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), title TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('stay','flight','train','activity','tour','hike','food','other')),
 url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]',
 contributor_id TEXT NOT NULL REFERENCES user(id), origin TEXT NOT NULL DEFAULT 'human' CHECK(origin IN ('human','ai')),
 enriched INTEGER NOT NULL DEFAULT 0, candidate_id TEXT UNIQUE, booked INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
INSERT INTO ideas_next SELECT * FROM ideas;
DROP TABLE ideas;
ALTER TABLE ideas_next RENAME TO ideas;
CREATE INDEX ideas_trip ON ideas(trip_id);
