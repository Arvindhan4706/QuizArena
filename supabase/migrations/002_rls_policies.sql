-- ============================================================================
-- Quiz Arena — Row Level Security (RLS) Policies for Guest & Linked Players
-- Migration: 002_rls_policies.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), '')::uuid,
    NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
  );
$$;

CREATE OR REPLACE FUNCTION public.is_app_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = public.current_app_user_id()
      AND role = 'admin'
      AND suspended_at IS NULL
  );
$$;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_xp ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_achievements ENABLE ROW LEVEL SECURITY;

-- Players can read only their own identity profile (never others' email/hashes)
CREATE POLICY profiles_select ON profiles FOR SELECT USING (id = public.current_app_user_id() OR public.is_app_admin());
-- Players may update only permitted non-privileged fields on their own row
CREATE POLICY profiles_update ON profiles FOR UPDATE
  USING (id = public.current_app_user_id())
  WITH CHECK (
    id = public.current_app_user_id()
    AND role = (SELECT p.role FROM profiles p WHERE p.id = id)
    AND is_guest = (SELECT p.is_guest FROM profiles p WHERE p.id = id)
    AND account_linked = (SELECT p.account_linked FROM profiles p WHERE p.id = id)
  );

CREATE POLICY user_settings_own ON user_settings FOR ALL USING (user_id = public.current_app_user_id()) WITH CHECK (user_id = public.current_app_user_id());
CREATE POLICY user_prefs_own ON user_preferences FOR ALL USING (user_id = public.current_app_user_id()) WITH CHECK (user_id = public.current_app_user_id());
CREATE POLICY user_sessions_own ON user_sessions FOR SELECT USING (user_id = public.current_app_user_id() OR public.is_app_admin());
CREATE POLICY auth_tokens_admin_only ON auth_tokens FOR ALL USING (public.is_app_admin());

-- Private progression: players read ONLY their own XP/points/level/rewards/streaks/achievements.
-- Direct client-side INSERT/UPDATE/DELETE is prohibited (no write policy granted).
CREATE POLICY user_xp_own_read ON user_xp FOR SELECT USING (user_id = public.current_app_user_id() OR public.is_app_admin());
CREATE POLICY user_streaks_own_read ON user_streaks FOR SELECT USING (user_id = public.current_app_user_id() OR public.is_app_admin());
CREATE POLICY achievements_catalog_read ON achievements FOR SELECT USING (true);
CREATE POLICY user_achievements_own_read ON user_achievements FOR SELECT USING (user_id = public.current_app_user_id() OR public.is_app_admin());

INSERT INTO schema_migrations (version) VALUES ('002_rls_policies') ON CONFLICT (version) DO NOTHING;
