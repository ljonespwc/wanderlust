ALTER TABLE user ADD COLUMN profile_group TEXT;
UPDATE user SET profile_group='original-household';
CREATE TABLE trip_members (
 trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES user(id),
 role TEXT NOT NULL CHECK(role IN ('owner','editor')),
 PRIMARY KEY(trip_id,user_id)
);
CREATE INDEX trip_members_user ON trip_members(user_id,trip_id);
INSERT INTO trip_members SELECT t.id,u.id,'owner' FROM trips t CROSS JOIN user u;
INSERT INTO app_settings(key,value)
 SELECT 'travel-style:trip:'||t.id,s.value FROM trips t JOIN app_settings s ON s.key='shared-travel-style';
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
CREATE INDEX trip_invitations_trip ON trip_invitations(trip_id,created_at);
