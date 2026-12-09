/**
 * Open-source Quiz Arena environment validator.
 * Never logs secret values.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dotEnvLoaded = false;
export function loadDotEnvIfPresent() {
  if (dotEnvLoaded) return;
  dotEnvLoaded = true;
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore .env read errors in restricted runtimes
  }
}

loadDotEnvIfPresent();

export function isServerlessRuntime() {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

export function getRuntimeDataDir() {
  if (process.env.ANDZEE_DATA_DIR?.trim()) {
    return path.resolve(process.env.ANDZEE_DATA_DIR.trim());
  }
  return isServerlessRuntime()
    ? path.join(os.tmpdir(), 'quizarena-data')
    : path.resolve(process.cwd(), 'data');
}

export function getAppBaseUrl() {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim();
  if (raw) return raw.replace(/\/+$/, '');
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelHost) {
    return vercelHost.startsWith('http') ? vercelHost.replace(/\/+$/, '') : `https://${vercelHost.replace(/\/+$/, '')}`;
  }
  const port = process.env.PORT?.trim() || '3000';
  return `http://localhost:${port}`;
}

export function validateEnvironment() {
  const warnings = [];
  const errors = [];

  const appUrl = getAppBaseUrl();
  try {
    new URL(appUrl);
  } catch {
    errors.push('APP_URL must be a valid HTTP/HTTPS URL');
  }

  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
  const emailProvider = hasResend ? 'resend' : hasSmtp ? 'smtp' : 'dev_outbox';
  const allowDevOutbox = process.env.ALLOW_DEV_OUTBOX === 'true';

  if (process.env.NODE_ENV === 'production' && emailProvider === 'dev_outbox') {
    if (allowDevOutbox) {
      warnings.push('ALLOW_DEV_OUTBOX=true: production email delivery is explicitly disabled (verification/recovery emails write to server outbox).');
    } else {
      errors.push('Production requires SMTP_* or RESEND_API_KEY for email verification and password recovery (or set ALLOW_DEV_OUTBOX=true to explicitly disable live email delivery).');
    }
  }

  const hasPg = Boolean(process.env.SUPABASE_DB_URL?.trim() || process.env.DATABASE_URL?.trim());
  const dbLimitMb = Math.max(50, Number(process.env.DB_STORAGE_LIMIT_MB || 500));
  if (!hasPg && process.env.NODE_ENV === 'production') {
    warnings.push('DATABASE_URL / SUPABASE_DB_URL is not set; using local persistent store fallback.');
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
    databaseEngine: hasPg ? 'supabase_postgres' : 'local_persistent_store',
    supabaseUrlConfigured: Boolean(process.env.SUPABASE_URL?.trim()),
    dbStorageLimitMb: dbLimitMb,
    emailProvider,
    maintenanceMode: process.env.MAINTENANCE_MODE === 'true',
    requireEmailVerification: process.env.REQUIRE_EMAIL_VERIFICATION === 'true',
  };
}
