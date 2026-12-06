-- =====================================================================
-- 003_vercel_serverless.sql
-- Shared state & live multiplayer room tables for stateless Vercel
-- Serverless Functions. RLS enabled with zero anon policies so public
-- PostgREST clients cannot read internal state or quiz answer keys.
-- =====================================================================

CREATE TABLE IF NOT EXISTS serverless_collections (
  collection_key TEXT PRIMARY KEY,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE serverless_collections ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS serverless_live_rooms (
  code TEXT PRIMARY KEY,
  state JSONB NOT NULL,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  latest_seq BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'lobby',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_serverless_live_rooms_updated_at
  ON serverless_live_rooms (updated_at);

ALTER TABLE serverless_live_rooms ENABLE ROW LEVEL SECURITY;
