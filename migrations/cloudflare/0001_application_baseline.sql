-- Empty D1 baseline: Better Auth 1.7.19 plus application migrations 001-008.
-- Apply only to an empty target. Existing imports require explicit adoption.
-- Do not edit after applying; add a numbered D1 migration instead.
PRAGMA defer_foreign_keys = ON;
CREATE TABLE "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE activity (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 trip_id TEXT NOT NULL REFERENCES trips(id), actor_id TEXT REFERENCES user(id), recipient_id TEXT NOT NULL REFERENCES user(id),
 kind TEXT NOT NULL, entity_id TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
 baseline TEXT NOT NULL DEFAULT '', latest TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, read_at INTEGER,
 push_done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE ai_candidates (
 id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES ai_jobs(id), trip_id TEXT NOT NULL REFERENCES trips(id),
 title TEXT NOT NULL, category TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
 reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]', gaps TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','dismissed')),
 idea_id TEXT REFERENCES ideas(id), target_idea_id TEXT REFERENCES ideas(id), evidence_date TEXT NOT NULL, position INTEGER NOT NULL
, target_revision INTEGER, existing_idea_id TEXT REFERENCES ideas(id));
CREATE TABLE ai_jobs (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), user_id TEXT NOT NULL REFERENCES user(id),
 kind TEXT NOT NULL CHECK(kind IN ('extract','similar','research','compare','day')),
 brief TEXT NOT NULL, selected_ids TEXT NOT NULL DEFAULT '[]', parent_id TEXT,
 trip_revision INTEGER NOT NULL, context TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','researching','ready','failed','cancelled')),
 summary TEXT NOT NULL DEFAULT '', sources TEXT NOT NULL DEFAULT '[]', error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 claimed_at TEXT, attempt INTEGER NOT NULL DEFAULT 0, usage TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE candidate_photos (
  candidate_id TEXT PRIMARY KEY REFERENCES ai_candidates(id) ON DELETE CASCADE,
  media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  attempted_at TEXT NOT NULL
, status TEXT NOT NULL DEFAULT 'error', source_url TEXT NOT NULL DEFAULT '', attempts INTEGER NOT NULL DEFAULT 1);
CREATE TABLE comments (
 id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id), user_id TEXT NOT NULL REFERENCES user(id),
 body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE companion_preferences (
 user_id TEXT PRIMARY KEY REFERENCES user(id),
 timezone TEXT NOT NULL DEFAULT 'America/Vancouver',
 quiet_start TEXT NOT NULL DEFAULT '22:00', quiet_end TEXT NOT NULL DEFAULT '08:00',
 categories TEXT NOT NULL DEFAULT '["ideas","comments","priorities","plan"]',
 muted_trips TEXT NOT NULL DEFAULT '[]', dismissed_cards TEXT NOT NULL DEFAULT '{}',
 guide TEXT NOT NULL DEFAULT '{"mode":"new","step":0,"reacted":false,"added":false,"starSeen":false,"planSeen":false,"scoutSeen":false,"notificationsAsked":false}'
);
CREATE TABLE creation_receipts (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 action TEXT NOT NULL CHECK(action IN ('createIdea','addDay')),
 entry_id TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 PRIMARY KEY(user_id,trip_id,action,entry_id)
);
CREATE TABLE day_items (
 id TEXT PRIMARY KEY, day_id TEXT NOT NULL REFERENCES trip_days(id), idea_id TEXT NOT NULL REFERENCES ideas(id),
 timing TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL, UNIQUE(idea_id)
);
CREATE TABLE enrollments (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES user(id), expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE "ideas" (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), title TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('stay','flight','train','activity','tour','hike','food','other')),
 url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '{}', sources TEXT NOT NULL DEFAULT '[]',
 contributor_id TEXT NOT NULL REFERENCES user(id), origin TEXT NOT NULL DEFAULT 'human' CHECK(origin IN ('human','ai')),
 enriched INTEGER NOT NULL DEFAULT 0, candidate_id TEXT UNIQUE, booked INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE media (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), idea_id TEXT REFERENCES ideas(id),
 filename TEXT NOT NULL, thumbnail TEXT NOT NULL, mime TEXT NOT NULL, alt TEXT NOT NULL DEFAULT '',
 source_url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE push_deliveries (
 id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
 activity_ids TEXT NOT NULL, trip_id TEXT NOT NULL, tag TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, available_at INTEGER NOT NULL,
 done INTEGER NOT NULL DEFAULT 0, outcome TEXT NOT NULL DEFAULT ''
);
CREATE TABLE push_subscriptions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id), session_id TEXT NOT NULL,
 endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
 created_at INTEGER NOT NULL, start_activity_id INTEGER NOT NULL DEFAULT 0, last_test_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
CREATE TABLE reactions (
 idea_id TEXT NOT NULL REFERENCES ideas(id), user_id TEXT NOT NULL REFERENCES user(id),
 response TEXT CHECK(response IN ('love','interested','pass')), must_do INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(idea_id,user_id)
);
CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
CREATE TABLE trip_days (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), title TEXT NOT NULL, date TEXT, position INTEGER NOT NULL
);
CREATE TABLE trip_invitations (
 id TEXT PRIMARY KEY,
 trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 invited_by TEXT NOT NULL REFERENCES user(id),
 token_hash TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL,
 accepted_at TEXT,
 revoked_at TEXT,
 created_at TEXT NOT NULL
);
CREATE TABLE trip_members (
 trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES user(id),
 role TEXT NOT NULL CHECK(role IN ('owner','editor')),
 PRIMARY KEY(trip_id,user_id)
);
CREATE TABLE trip_pages (
 trip_id TEXT PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 options TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);
CREATE TABLE trips (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, destination TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
 start_date TEXT, end_date TEXT, cover_id TEXT, archived INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null, profile_group TEXT);
CREATE TABLE "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
INSERT INTO "app_settings" ("rowid","key","value") VALUES (1,'maintenance','0');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (1,'001-initial.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (2,'002-proposal-references.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (3,'003-companion.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (4,'004-trip-sharing.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (5,'005-trip-pages.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (6,'006-trains.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (7,'007-scout-photos.sql','1970-01-01T00:00:00.000Z');
INSERT INTO "schema_migrations" ("rowid","name","applied_at") VALUES (8,'008-data-flow-reliability.sql','1970-01-01T00:00:00.000Z');
CREATE INDEX "account_userId_idx" on "account" ("userId");
CREATE INDEX activity_pending ON activity(push_done, updated_at);
CREATE INDEX activity_recipient ON activity(recipient_id, updated_at DESC);
CREATE INDEX candidates_trip ON ai_candidates(trip_id,status);
CREATE INDEX ideas_trip ON ideas(trip_id);
CREATE INDEX jobs_queue ON ai_jobs(status,created_at);
CREATE INDEX push_due ON push_deliveries(done,available_at);
CREATE INDEX "session_userId_idx" on "session" ("userId");
CREATE INDEX trip_invitations_trip ON trip_invitations(trip_id,created_at);
CREATE INDEX trip_members_user ON trip_members(user_id,trip_id);
CREATE INDEX "verification_identifier_idx" on "verification" ("identifier");
