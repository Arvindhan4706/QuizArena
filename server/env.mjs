/**
 * Open-source Quiz Arena environment validator.
 * Never logs secret values.
 */

export function getAppBaseUrl() {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim();
  if (raw) return raw.replace(/\/+$/, '');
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
