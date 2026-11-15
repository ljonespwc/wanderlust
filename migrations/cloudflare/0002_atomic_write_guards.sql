-- Successful guarded batches delete their rows; failed batches roll back.
-- This table is cloud-only infrastructure, not user or trip data.
CREATE TABLE cloudflare_write_guards (
 id TEXT PRIMARY KEY,
 valid INTEGER NOT NULL CONSTRAINT wanderlust_write_guard CHECK (valid=1)
);
