ALTER TABLE ai_candidates ADD COLUMN target_revision INTEGER;
ALTER TABLE ai_candidates ADD COLUMN existing_idea_id TEXT REFERENCES ideas(id);
