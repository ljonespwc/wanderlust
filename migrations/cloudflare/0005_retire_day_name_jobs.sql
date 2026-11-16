-- Retire model-generated day titles. Manual titles in trip_days are untouched.
-- Keep historical cache/work tables for release rollback; neither is used by the app.
DROP TRIGGER IF EXISTS day_name_calendar_changed;
DROP TRIGGER IF EXISTS day_name_custom_changed;
DROP TRIGGER IF EXISTS day_name_day_created;
DROP TRIGGER IF EXISTS day_name_day_deleted;
DROP TRIGGER IF EXISTS day_name_destination_changed;
DROP TRIGGER IF EXISTS day_name_idea_edited;
DROP TRIGGER IF EXISTS day_name_item_added;
DROP TRIGGER IF EXISTS day_name_item_moved;
DROP TRIGGER IF EXISTS day_name_item_removed;
DROP TRIGGER IF EXISTS day_name_veto_added;
DROP TRIGGER IF EXISTS day_name_veto_changed;
DROP TRIGGER IF EXISTS day_name_veto_removed;
UPDATE day_name_work SET status='done',claimed_at=NULL;

INSERT INTO schema_migrations(name,applied_at) VALUES('011-retire-day-name-jobs.sql','1970-01-01T00:00:00.000Z');
