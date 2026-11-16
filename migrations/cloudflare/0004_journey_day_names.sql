-- Journey context participates in flight-day fingerprints. Refresh affected
-- derived work when routes or trip boundaries change, including return days.
-- No saved/custom day titles or booking data are rewritten.

DROP TRIGGER day_name_day_created;
CREATE TRIGGER day_name_day_created AFTER INSERT ON trip_days
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT NEW.id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT NEW.trip_id)) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_calendar_changed AFTER UPDATE OF date,position ON trip_days WHEN OLD.date IS NOT NEW.date OR OLD.position IS NOT NEW.position
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT NEW.trip_id)) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_day_deleted AFTER DELETE ON trip_days
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT OLD.trip_id)) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

CREATE TRIGGER day_name_destination_changed AFTER UPDATE OF destination ON trips WHEN OLD.destination IS NOT NEW.destination
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT NEW.id)) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_item_added;
CREATE TRIGGER day_name_item_added AFTER INSERT ON day_items
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT NEW.day_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT NEW.day_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_item_removed;
CREATE TRIGGER day_name_item_removed AFTER DELETE ON day_items
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT OLD.day_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT OLD.day_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_item_moved;
CREATE TRIGGER day_name_item_moved AFTER UPDATE OF day_id,idea_id ON day_items WHEN OLD.day_id IS NOT NEW.day_id OR OLD.idea_id IS NOT NEW.idea_id
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT OLD.day_id UNION SELECT NEW.day_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT OLD.day_id UNION SELECT NEW.day_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_idea_edited;
CREATE TRIGGER day_name_idea_edited AFTER UPDATE OF title,category,location,details ON ideas WHEN OLD.title IS NOT NEW.title OR OLD.category IS NOT NEW.category OR OLD.location IS NOT NEW.location OR ((OLD.category='flight' OR NEW.category='flight') AND (json_extract(OLD.details,'$.origin') IS NOT json_extract(NEW.details,'$.origin') OR json_extract(OLD.details,'$.destination') IS NOT json_extract(NEW.details,'$.destination') OR json_extract(OLD.details,'$.departure') IS NOT json_extract(NEW.details,'$.departure') OR json_extract(OLD.details,'$.arrival') IS NOT json_extract(NEW.details,'$.arrival')))
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT NEW.trip_id)) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_veto_added;
CREATE TRIGGER day_name_veto_added AFTER INSERT ON reactions WHEN NEW.response='pass'
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_veto_changed;
CREATE TRIGGER day_name_veto_changed AFTER UPDATE OF response ON reactions WHEN OLD.response IS NOT NEW.response AND (OLD.response='pass' OR NEW.response='pass')
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=NEW.idea_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

DROP TRIGGER day_name_veto_removed;
CREATE TRIGGER day_name_veto_removed AFTER DELETE ON reactions WHEN OLD.response='pass'
BEGIN
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=OLD.idea_id UNION SELECT DISTINCT d.id FROM trip_days d JOIN day_items di ON di.day_id=d.id JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight' AND d.trip_id IN (SELECT trip_id FROM trip_days WHERE id IN (SELECT day_id FROM day_items WHERE idea_id=OLD.idea_id))) ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';
END;

-- Replace old flight summaries once; ordinary activity summaries keep their cache.
 INSERT INTO day_name_work(day_id,due_at) SELECT id,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)+5000 FROM trip_days WHERE id IN (SELECT DISTINCT di.day_id FROM day_items di JOIN ideas i ON i.id=di.idea_id WHERE i.category='flight') ON CONFLICT(day_id) DO UPDATE SET version=version+1,due_at=excluded.due_at,claimed_at=NULL,status='pending';

INSERT INTO schema_migrations(name,applied_at) VALUES('010-journey-day-names.sql','1970-01-01T00:00:00.000Z');
