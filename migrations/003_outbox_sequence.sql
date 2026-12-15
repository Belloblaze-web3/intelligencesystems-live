-- Stable insertion order for the email outbox (UUID ids are random, timestamps can tie).
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS seq bigserial;
CREATE UNIQUE INDEX IF NOT EXISTS notification_outbox_seq_idx ON notification_outbox (seq);
