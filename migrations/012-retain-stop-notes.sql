-- A stop's time/note survives being taken out of the plan. While scheduled,
-- day_items.timing is authoritative; this field is cleared when it is re-added.
ALTER TABLE ideas ADD COLUMN unscheduled_timing TEXT NOT NULL DEFAULT '';
