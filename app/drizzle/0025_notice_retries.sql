-- External delivery of a notice is retried with backoff instead of being marked sent before the channels answer.
ALTER TABLE notices ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notices ADD COLUMN next_attempt_at INTEGER;
