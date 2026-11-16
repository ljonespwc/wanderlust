-- Derived names never overwrite trip_days.title (the user's name).
INSERT INTO schema_migrations VALUES('009-day-names.sql','1970-01-01T00:00:00.000Z');
CREATE TABLE day_name_work (
 day_id TEXT PRIMARY KEY REFERENCES trip_days(id) ON DELETE CASCADE,
 version INTEGER NOT NULL DEFAULT 1,
 due_at INTEGER NOT NULL,
 claimed_at INTEGER,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','done'))
);
CREATE INDEX day_name_work_due ON day_name_work(status,due_at);
CREATE TABLE day_name_cache (
 day_id TEXT NOT NULL REFERENCES trip_days(id) ON DELETE CASCADE,
 fingerprint TEXT NOT NULL,
 title TEXT NOT NULL,
 model TEXT NOT NULL DEFAULT '',
 usage TEXT NOT NULL DEFAULT '{}',
 created_at INTEGER NOT NULL,
 PRIMARY KEY(day_id,fingerprint)
);

CREATE TRIGGER day_name_day_created AFTER INSERT ON trip_days
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id=NEW.id ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_custom_changed AFTER UPDATE OF title ON trip_days WHEN OLD.title IS NOT NEW.title
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id=NEW.id ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_item_added AFTER INSERT ON day_items
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id=NEW.day_id ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_item_removed AFTER DELETE ON day_items
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id=OLD.day_id ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_item_moved AFTER UPDATE OF day_id,idea_id ON day_items WHEN OLD.day_id IS NOT NEW.day_id OR OLD.idea_id IS NOT NEW.idea_id
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (OLD.day_id,NEW.day_id) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_idea_edited AFTER UPDATE OF title,category,location ON ideas WHEN OLD.title IS NOT NEW.title OR OLD.category IS NOT NEW.category OR OLD.location IS NOT NEW.location
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.id) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_veto_added AFTER INSERT ON reactions WHEN NEW.response='pass'
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_veto_changed AFTER UPDATE OF response ON reactions WHEN OLD.response IS NOT NEW.response AND (OLD.response='pass' OR NEW.response='pass')
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_veto_removed AFTER DELETE ON reactions WHEN OLD.response='pass'
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=OLD.idea_id) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

-- Bootstrap existing plans; custom titles are skipped without an AI call.
INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
