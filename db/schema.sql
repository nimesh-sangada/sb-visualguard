-- V3 internal pilot: transactional versioned JSONB records, PNGs stay in private Blobs.
CREATE TABLE IF NOT EXISTS vg_records (
 key text PRIMARY KEY,
 value jsonb NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0)
);
