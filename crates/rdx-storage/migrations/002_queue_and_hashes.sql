-- Add queue ordering, hash verification, retry count, and fallback explanation columns
-- Migration: 002_queue_and_hashes

ALTER TABLE downloads ADD COLUMN queue_position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE downloads ADD COLUMN expected_sha256 TEXT;
ALTER TABLE downloads ADD COLUMN computed_sha256 TEXT;
ALTER TABLE downloads ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE downloads ADD COLUMN fallback_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_downloads_queue_pos ON downloads(queue_position, created_at);
