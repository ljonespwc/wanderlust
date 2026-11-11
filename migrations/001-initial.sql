CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO app_settings VALUES ('maintenance','0');
CREATE TABLE trips (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, destination TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
 start_date TEXT, end_date TEXT, cover_id TEXT, archived INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE ideas (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), title TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('stay','flight','activity','tour','hike','food','other')),
 url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]',
 contributor_id TEXT NOT NULL REFERENCES user(id), origin TEXT NOT NULL DEFAULT 'human' CHECK(origin IN ('human','ai')),
 enriched INTEGER NOT NULL DEFAULT 0, candidate_id TEXT UNIQUE, booked INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ideas_trip ON ideas(trip_id);
CREATE TABLE media (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), idea_id TEXT REFERENCES ideas(id),
 filename TEXT NOT NULL, thumbnail TEXT NOT NULL, mime TEXT NOT NULL, alt TEXT NOT NULL DEFAULT '',
 source_url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE reactions (
 idea_id TEXT NOT NULL REFERENCES ideas(id), user_id TEXT NOT NULL REFERENCES user(id),
 response TEXT CHECK(response IN ('love','interested','pass')), must_do INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(idea_id,user_id)
);
CREATE TABLE comments (
 id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id), user_id TEXT NOT NULL REFERENCES user(id),
 body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE trip_days (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), title TEXT NOT NULL, date TEXT, position INTEGER NOT NULL
);
CREATE TABLE day_items (
 id TEXT PRIMARY KEY, day_id TEXT NOT NULL REFERENCES trip_days(id), idea_id TEXT NOT NULL REFERENCES ideas(id),
 timing TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL, UNIQUE(idea_id)
);
CREATE TABLE ai_jobs (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), user_id TEXT NOT NULL REFERENCES user(id),
 kind TEXT NOT NULL CHECK(kind IN ('extract','similar','research','compare','day')),
 brief TEXT NOT NULL, selected_ids TEXT NOT NULL DEFAULT '[]', parent_id TEXT,
 trip_revision INTEGER NOT NULL, context TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','researching','ready','failed','cancelled')),
 summary TEXT NOT NULL DEFAULT '', sources TEXT NOT NULL DEFAULT '[]', error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 claimed_at TEXT, attempt INTEGER NOT NULL DEFAULT 0, usage TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX jobs_queue ON ai_jobs(status,created_at);
CREATE TABLE ai_candidates (
 id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES ai_jobs(id), trip_id TEXT NOT NULL REFERENCES trips(id),
 title TEXT NOT NULL, category TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]', gaps TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','dismissed')),
 idea_id TEXT REFERENCES ideas(id), target_idea_id TEXT REFERENCES ideas(id), evidence_date TEXT NOT NULL, position INTEGER NOT NULL
);
CREATE INDEX candidates_trip ON ai_candidates(trip_id,status);
CREATE TABLE enrollments (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES user(id), expires_at TEXT NOT NULL, used_at TEXT
);
