-- Tracks the content/ hash that was last imported, so boot-time content sync runs only when files change.
CREATE TABLE IF NOT EXISTS content_sync (
  id integer PRIMARY KEY CHECK (id = 1),
  content_hash text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);
