ALTER TABLE candidate_photos ADD COLUMN status TEXT NOT NULL DEFAULT 'error';
ALTER TABLE candidate_photos ADD COLUMN source_url TEXT NOT NULL DEFAULT '';
ALTER TABLE candidate_photos ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
UPDATE candidate_photos SET status=CASE WHEN media_id IS NOT NULL THEN 'ready' ELSE 'error' END,
 source_url=COALESCE((SELECT url FROM ai_candidates WHERE id=candidate_id),'');

-- A form submission can be safely retried after a lost response. Deliberately
-- separate submissions still create separate ideas/days, even with equal names.
CREATE TABLE creation_receipts (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 action TEXT NOT NULL CHECK(action IN ('createIdea','addDay')),
 entry_id TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 PRIMARY KEY(user_id,trip_id,action,entry_id)
);
