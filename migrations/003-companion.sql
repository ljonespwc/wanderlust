CREATE TABLE companion_preferences (
 user_id TEXT PRIMARY KEY REFERENCES user(id),
 timezone TEXT NOT NULL DEFAULT 'America/Vancouver',
 quiet_start TEXT NOT NULL DEFAULT '22:00', quiet_end TEXT NOT NULL DEFAULT '08:00',
 categories TEXT NOT NULL DEFAULT '["ideas","comments","priorities","plan"]',
 muted_trips TEXT NOT NULL DEFAULT '[]', dismissed_cards TEXT NOT NULL DEFAULT '{}',
 guide TEXT NOT NULL DEFAULT '{"mode":"new","step":0,"reacted":false,"added":false,"starSeen":false,"planSeen":false,"scoutSeen":false,"notificationsAsked":false}'
);
CREATE TABLE activity (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 trip_id TEXT NOT NULL REFERENCES trips(id), actor_id TEXT REFERENCES user(id), recipient_id TEXT NOT NULL REFERENCES user(id),
 kind TEXT NOT NULL, entity_id TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
 baseline TEXT NOT NULL DEFAULT '', latest TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, read_at INTEGER,
 push_done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX activity_recipient ON activity(recipient_id, updated_at DESC);
CREATE INDEX activity_pending ON activity(push_done, updated_at);
CREATE TABLE push_subscriptions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id), session_id TEXT NOT NULL,
 endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
 created_at INTEGER NOT NULL, start_activity_id INTEGER NOT NULL DEFAULT 0, last_test_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE push_deliveries (
 id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
 activity_ids TEXT NOT NULL, trip_id TEXT NOT NULL, tag TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, available_at INTEGER NOT NULL,
 done INTEGER NOT NULL DEFAULT 0, outcome TEXT NOT NULL DEFAULT ''
);
CREATE INDEX push_due ON push_deliveries(done,available_at);
