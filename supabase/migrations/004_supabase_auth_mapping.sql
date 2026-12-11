-- 004_supabase_auth_mapping.sql
-- Maps Supabase Auth user IDs (auth.users.id) to existing Andzee application user IDs
-- and provides PostgreSQL-backed atomic rate limiting for auth endpoints.

CREATE TABLE IF NOT EXISTS auth_identity_mappings (
  app_user_id TEXT PRIMARY KEY,
  supabase_auth_id UUID UNIQUE NOT NULL,
  normalized_email TEXT,
  provider TEXT NOT NULL DEFAULT 'email',
  migration_status TEXT NOT NULL DEFAULT 'migrated',
  migrated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_identity_mappings_email
  ON auth_identity_mappings (normalized_email)
  WHERE normalized_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_auth_identity_mappings_supabase_id
  ON auth_identity_mappings (supabase_auth_id);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 1,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ
);

ALTER TABLE auth_identity_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_rate_limits ENABLE ROW LEVEL SECURITY;
