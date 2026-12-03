import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getDatabaseUrl, isPostgresConfigured } from '../server/postgres.mjs';

const BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');

function encryptBuffer(plainBuf, passphrase) {
  const key = createHash('sha256').update(passphrase).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('QABK1'), iv, tag, encrypted]);
}

export function decryptBuffer(encBuf, passphrase) {
  if (encBuf.subarray(0, 5).toString('utf8') !== 'QABK1') throw new Error('Invalid encrypted backup header');
  const key = createHash('sha256').update(passphrase).digest();
  const iv = encBuf.subarray(5, 17);
  const tag = encBuf.subarray(17, 33);
  const payload = encBuf.subarray(33);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(payload), decipher.final()]);
}

function runBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  if (isPostgresConfigured()) {
    const dbUrl = getDatabaseUrl();
    const sqlPath = path.join(BACKUP_DIR, `supabase-pg-${stamp}.sql`);
    try {
      execFileSync('pg_dump', ['--no-owner', '--no-privileges', `--dbname=${dbUrl}`, `--file=${sqlPath}`], { stdio: 'inherit' });
    } catch (err) {
      console.error('pg_dump failed. Ensure PostgreSQL client tools (pg_dump) are installed in PATH.');
      throw err;
    }
    const raw = fs.readFileSync(sqlPath);
    const sha256 = createHash('sha256').update(raw).digest('hex');
    fs.writeFileSync(`${sqlPath}.sha256`, `${sha256}  ${path.basename(sqlPath)}\n`, 'utf8');

    const encKey = process.env.BACKUP_ENCRYPTION_KEY?.trim();
    const offsiteDir = process.env.OFFSITE_BACKUP_DIR?.trim();
    if (encKey && offsiteDir) {
      fs.mkdirSync(offsiteDir, { recursive: true });
      const encPath = path.join(offsiteDir, `${path.basename(sqlPath)}.enc`);
      fs.writeFileSync(encPath, encryptBuffer(raw, encKey));
      console.log(`Encrypted off-device copy saved: ${encPath}`);
    }
    console.log(`PostgreSQL backup complete: ${sqlPath} (sha256=${sha256.slice(0, 12)}...)`);
    return;
  }

  console.log('DATABASE_URL not set; delegating to local backup tool...');
  execFileSync(process.execPath, ['scripts/backup-db.mjs'], { stdio: 'inherit' });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  runBackup();
}
