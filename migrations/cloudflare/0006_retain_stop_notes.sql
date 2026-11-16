-- Same change as the Node migration; no existing trip content is altered.
ALTER TABLE ideas ADD COLUMN unscheduled_timing TEXT NOT NULL DEFAULT '';
INSERT INTO schema_migrations(name,applied_at) VALUES('012-retain-stop-notes.sql','1970-01-01T00:00:00.000Z');
