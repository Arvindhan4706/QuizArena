-- ============================================================================
-- Quiz Arena — Guest-First Identity & Persistent Progression Schema
-- Migration: 001_initial_schema.sql
-- Persists ONLY player identity, nickname/name, avatar, XP, total points,
-- level, achievement unlocks, unlocked rewards, account-linking & timestamps.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Player Identity (Guest-First + Optional Account Linking) ────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  password_hash TEXT,
  nickname TEXT NOT NULL CHECK (char_length(trim(nickname)) BETWEEN 2 AND 60),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
  avatar TEXT NOT NULL DEFAULT 'kaelen',
  is_guest BOOLEAN NOT NULL DEFAULT TRUE,
  account_linked BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at TIMESTAMPTZ,
  linked_from_guest_id UUID,
  recovery_code_hash TEXT UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  suspended_at TIMESTAMPTZ,
  suspension_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  analytics_opt_out BOOLEAN NOT NULL DEFAULT FALSE,
  region TEXT NOT NULL DEFAULT 'global',
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi', 'es')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
  low_bandwidth BOOLEAN NOT NULL DEFAULT FALSE,
  sound_pack TEXT NOT NULL DEFAULT 'default',
  aura_frame TEXT NOT NULL DEFAULT 'lime'
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('email_verify', 'password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user_type ON auth_tokens(user_id, token_type);

-- ── Player Progression: Total XP, Total Points, Level, Rewards & Achievements ─
CREATE TABLE IF NOT EXISTS user_xp (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  unlocked_rewards JSONB NOT NULL DEFAULT '[]'::jsonb,
  games_played INTEGER NOT NULL DEFAULT 0 CHECK (games_played >= 0),
  games_won INTEGER NOT NULL DEFAULT 0 CHECK (games_won >= 0),
  mode_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_xp_leaderboard ON user_xp(xp DESC);

CREATE TABLE IF NOT EXISTS user_streaks (
  user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  highest_streak INTEGER NOT NULL DEFAULT 0 CHECK (highest_streak >= 0),
  last_activity_date DATE
);

CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  badge_icon TEXT NOT NULL DEFAULT '🏆',
  xp_reward INTEGER NOT NULL DEFAULT 50 CHECK (xp_reward >= 0)
);

CREATE TABLE IF NOT EXISTS user_achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, achievement_id)
);

INSERT INTO achievements (id, title, description, badge_icon, xp_reward) VALUES
  ('first-game', 'First Flight', 'Complete your first multiplayer match.', '🚀', 50),
  ('five-games', 'Arena Regular', 'Complete five multiplayer matches.', '🎮', 100),
  ('first-win', 'Victory Lap', 'Win your first multiplayer match.', '🏆', 75),
  ('speed-champion', 'Speed Champion', 'Win a Speed Rush match.', '⚡', 100),
  ('team-player', 'Team Player', 'Complete a Team Clash match.', '🤝', 75)
ON CONFLICT (id) DO NOTHING;

INSERT INTO schema_migrations (version) VALUES ('001_initial_schema') ON CONFLICT (version) DO NOTHING;
