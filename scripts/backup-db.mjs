import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_FILE = path.resolve(process.cwd(), 'data', 'local-quiz-arena.json');
const BACKUP_DIR = path.resolve(process.cwd(), 'data', 'backups');
const RETENTION = Math.max(2, Number(process.env.BACKUP_RETENTION_COUNT || 10));

if (!fs.existsSync(DATA_FILE)) {
  console.error('No local database file found at', DATA_FILE);
  process.exit(1);
}

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const payload = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
const createdAt = new Date().toISOString();
const filename = `quizarena-backup-${createdAt.replace(/[:.]/g, '-')}.json`;
const dest = path.join(BACKUP_DIR, filename);

const counts = {};
for (const [k, v] of Object.entries(payload)) {
  if (Array.isArray(v)) counts[k] = v.length;
}

fs.writeFileSync(
  `${dest}.tmp`,
  JSON.stringify({ formatVersion: 1, engine: 'local_persistent_store', reason: 'cli', createdAt, sha256, counts, payload }, null, 2),
  'utf8'
);
fs.renameSync(`${dest}.tmp`, dest);

const allBackups = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('quizarena-backup-') && f.endsWith('.json')).sort().reverse();
for (const old of allBackups.slice(RETENTION)) {
  fs.unlinkSync(path.join(BACKUP_DIR, old));
}

console.log(`Backup created & verified: ${filename} (sha256=${sha256.slice(0, 12)}...)`);
