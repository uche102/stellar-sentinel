-- Stellar Sentinel database schema
-- Apply to any Postgres (Supabase, local Docker, RDS, ...):
--   psql "$DATABASE_URL" -f sql/schema.sql
-- On Supabase you can also paste this into the SQL editor.

CREATE TABLE IF NOT EXISTS events (
  id                TEXT PRIMARY KEY,
  contract_id       TEXT NOT NULL,
  transaction_hash  TEXT NOT NULL,
  ledger            BIGINT NOT NULL,
  event_name        TEXT NOT NULL,
  event_type        TEXT NOT NULL,
  topics            JSONB NOT NULL DEFAULT '[]'::jsonb,
  value             JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS events_contract_idx ON events (contract_id);
CREATE INDEX IF NOT EXISTS events_ledger_idx ON events (ledger DESC);
CREATE INDEX IF NOT EXISTS events_tx_idx ON events (transaction_hash);
CREATE INDEX IF NOT EXISTS events_type_idx ON events (event_type);

CREATE TABLE IF NOT EXISTS indexer_state (
  network                TEXT PRIMARY KEY,
  last_processed_ledger  BIGINT NOT NULL,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- If you expose this DB through Supabase PostgREST, lock tables down and
-- only allow public reads of archived events (the indexer connects with
-- the postgres role, which bypasses RLS).
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE indexer_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "events are publicly readable" ON events;
CREATE POLICY "events are publicly readable"
  ON events FOR SELECT
  USING (true);
