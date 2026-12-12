import { createClient } from '@supabase/supabase-js';
import { getPool, isPostgresConfigured } from './postgres.mjs';
import { parseCookieHeader } from './auth.mjs';

export const SB_ACCESS_COOKIE = 'qa_sb_access';
export const SB_REFRESH_COOKIE = 'qa_sb_refresh';

export function isSupabaseAuthConfigured() {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
    process.env.SUPABASE_ANON_KEY?.trim()
  );
}

export function createAnonSupabaseClient() {
  const url = process.env.SUPABASE_URL?.trim();
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function createAdminSupabaseClient() {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function verifySupabaseAccessToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return null;
  const client = createAnonSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data?.user) return null;
  return data.user;
}

export async function refreshSupabaseSession(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') return null;
  const client = createAnonSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data?.session || !data?.user) return null;
  return { session: data.session, user: data.user };
}

export async function resolveAppUserIdBySupabaseId(supabaseAuthId) {
  if (!supabaseAuthId || !isPostgresConfigured()) return null;
  const pool = getPool();
  if (!pool) return null;
  const res = await pool.query(
    `SELECT app_user_id FROM auth_identity_mappings WHERE supabase_auth_id = $1 LIMIT 1`,
    [supabaseAuthId]
  );
  return res.rows[0]?.app_user_id || null;
}

export async function findAppUserInPostgres(appUserId) {
  if (!appUserId || !isPostgresConfigured()) return null;
  const pool = getPool();
  if (!pool) return null;
  const res = await pool.query(
    `SELECT elem AS user_obj
     FROM serverless_collections, jsonb_array_elements(items) AS elem
     WHERE collection_key = 'users' AND elem->>'id' = $1
     LIMIT 1`,
    [appUserId]
  );
  return res.rows[0]?.user_obj || null;
}

export async function upsertAuthIdentityMapping({
  appUserId,
  supabaseAuthId,
  email = null,
  provider = 'email',
  migrationStatus = 'migrated',
}) {
  if (!isPostgresConfigured()) return null;
  const pool = getPool();
  if (!pool) return null;
  const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
  const res = await pool.query(
    `INSERT INTO auth_identity_mappings (app_user_id, supabase_auth_id, normalized_email, provider, migration_status, migrated_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
     ON CONFLICT (app_user_id) DO UPDATE SET
       supabase_auth_id = EXCLUDED.supabase_auth_id,
       normalized_email = COALESCE(EXCLUDED.normalized_email, auth_identity_mappings.normalized_email),
       provider = EXCLUDED.provider,
       migration_status = EXCLUDED.migration_status,
       migrated_at = NOW(),
       updated_at = NOW()
     RETURNING *`,
    [appUserId, supabaseAuthId, normalizedEmail, provider, migrationStatus]
  );
  return res.rows[0] || null;
}

export function buildSupabaseSessionCookies(session, isSecure = true) {
  if (!session?.access_token || !session?.refresh_token) {
    throw new Error('Cannot set Supabase session cookies without access and refresh tokens');
  }
  const sec = isSecure ? '; Secure' : '';
  const accessMaxAge = Number(session.expires_in) > 0 ? Number(session.expires_in) : 3600;
  const refreshMaxAge = 60 * 60 * 24 * 365;
  return [
    `${SB_ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${accessMaxAge}${sec}`,
    `${SB_REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${refreshMaxAge}${sec}`,
  ];
}

export function clearSupabaseSessionCookies(isSecure = true) {
  const sec = isSecure ? '; Secure' : '';
  return [
    `${SB_ACCESS_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`,
    `${SB_REFRESH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${sec}`,
  ];
}

export function extractSupabaseTokensFromReq(req) {
  const cookies = parseCookieHeader(req?.headers?.cookie || req?.headers?.Cookie || '');
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return {
    accessToken: bearer || cookies[SB_ACCESS_COOKIE] || null,
    refreshToken: cookies[SB_REFRESH_COOKIE] || null,
  };
}

export async function checkPgAuthRateLimit(bucketKey, maxAttempts, windowMs) {
  if (!isPostgresConfigured()) return { allowed: true, remaining: maxAttempts };
  const pool = getPool();
  if (!pool) return { allowed: true, remaining: maxAttempts };
  const windowSec = Math.max(1, Math.floor(windowMs / 1000));
  const res = await pool.query(
    `INSERT INTO auth_rate_limits (bucket_key, attempts, window_started_at)
     VALUES ($1, 1, NOW())
     ON CONFLICT (bucket_key) DO UPDATE SET
       attempts = CASE
         WHEN auth_rate_limits.window_started_at < NOW() - ($2 || ' seconds')::INTERVAL THEN 1
         ELSE auth_rate_limits.attempts + 1
       END,
       window_started_at = CASE
         WHEN auth_rate_limits.window_started_at < NOW() - ($2 || ' seconds')::INTERVAL THEN NOW()
         ELSE auth_rate_limits.window_started_at
       END
     RETURNING attempts`,
    [bucketKey, String(windowSec)]
  );
  const attempts = Number(res.rows[0]?.attempts || 1);
  return {
    allowed: attempts <= maxAttempts,
    remaining: Math.max(0, maxAttempts - attempts),
  };
}

export async function resolveRequestAuth(req, res = null, { localStore, isSecure = true, legacyResolver = null } = {}) {
  const diag = {
    timestamp: new Date().toISOString(),
    level: 'info',
    event: 'AUTH_RESOLUTION_DIAGNOSTIC',
    route: req?.url || '',
    method: req?.method || '',
    hasAccessCookie: false,
    hasRefreshCookie: false,
    accessTokenValidationSucceeded: false,
    refreshAttempted: false,
    refreshSucceeded: false,
    supabaseUserResolved: false,
    mappingQuerySucceeded: false,
    mappingFound: false,
    appUserLookupSucceeded: false,
    appUserFound: false,
    fallbackUsed: false,
    finalAuthenticationResult: 'anonymous',
    failureStage: 'NONE',
  };

  const { accessToken, refreshToken } = isSupabaseAuthConfigured()
    ? extractSupabaseTokensFromReq(req)
    : { accessToken: null, refreshToken: null };
  diag.hasAccessCookie = Boolean(accessToken);
  diag.hasRefreshCookie = Boolean(refreshToken);

  if (isSupabaseAuthConfigured()) {
    let sbUser = null;
    if (accessToken) {
      sbUser = await verifySupabaseAccessToken(accessToken).catch(() => null);
      diag.accessTokenValidationSucceeded = Boolean(sbUser);
      if (!sbUser) diag.failureStage = 'TOKEN_INVALID';
    } else {
      diag.failureStage = 'NO_ACCESS_COOKIE';
    }

    let refreshedCookies = null;
    if (!sbUser && refreshToken) {
      diag.refreshAttempted = true;
      const refreshed = await refreshSupabaseSession(refreshToken).catch(() => null);
      if (refreshed?.user && refreshed?.session) {
        sbUser = refreshed.user;
        refreshedCookies = buildSupabaseSessionCookies(refreshed.session, isSecure);
        diag.refreshSucceeded = true;
        diag.failureStage = 'NONE';
        if (typeof res?.setHeader === 'function') {
          res.setHeader('Set-Cookie', refreshedCookies);
        }
      } else {
        diag.failureStage = 'REFRESH_FAILED';
      }
    }

    diag.supabaseUserResolved = Boolean(sbUser);
    if (sbUser) {
      let appUserId = null;
      try {
        appUserId = await resolveAppUserIdBySupabaseId(sbUser.id);
        diag.mappingQuerySucceeded = true;
      } catch {
        diag.mappingQuerySucceeded = false;
        diag.failureStage = 'DATABASE_QUERY_FAILED';
      }
      diag.mappingFound = Boolean(appUserId);
      if (diag.mappingQuerySucceeded && !appUserId) {
        diag.failureStage = 'MAPPING_NOT_FOUND';
      }

      if (appUserId && localStore) {
        let user = localStore.findUserById(appUserId);
        if (!user) {
          const pgUser = await findAppUserInPostgres(appUserId).catch(() => null);
          if (pgUser) {
            localStore.data.users.push(pgUser);
            user = pgUser;
          }
        }
        diag.appUserLookupSucceeded = true;
        diag.appUserFound = Boolean(user);
        if (!user) diag.failureStage = 'APP_USER_NOT_FOUND';
        if (user) {
          diag.finalAuthenticationResult = 'authenticated';
          diag.failureStage = 'NONE';
          console.log(JSON.stringify(diag));
          return { user, token: accessToken || null, refreshedCookies, source: 'supabase' };
        }
      }
    }
  }

  if ((!isSupabaseAuthConfigured() || (!accessToken && !refreshToken)) && typeof legacyResolver === 'function') {
    const legacy = legacyResolver(req);
    if (legacy?.user) {
      diag.fallbackUsed = true;
      diag.finalAuthenticationResult = 'authenticated';
      console.log(JSON.stringify(diag));
      return { user: legacy.user, token: legacy.token || null, refreshedCookies: null, source: 'legacy' };
    }
  }
  console.log(JSON.stringify(diag));
  return null;
}
