import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const filename = process.argv[2];
if (!filename || !/^quizarena-backup-[A-Za-z0-9._-]+\.json$/.test(filename)) {
  console.error('Usage: node scripts/restore-db.mjs <quizarena-backup-TIMESTAMP.json>');
  process.exit(1);
}

const DATA_FILE = path.resolve(process.cwd(), 'data', 'local-quiz-arena.json');
const BACKUP_FILE = path.resolve(process.cwd(), 'data', 'backups', filename);

if (!fs.existsSync(BACKUP_FILE)) {
  console.error('Backup file not found:', BACKUP_FILE);
  process.exit(1);
}

const envelope = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
const computed = createHash('sha256').update(JSON.stringify(envelope.payload)).digest('hex');
if (!envelope.sha256 || envelope.sha256 !== computed) {
  console.error('Integrity check FAILED (SHA-256 mismatch). Aborting restore.');
  process.exit(1);
}

fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
fs.writeFileSync(`${DATA_FILE}.tmp`, JSON.stringify(envelope.payload, null, 2), 'utf8');
fs.renameSync(`${DATA_FILE}.tmp`, DATA_FILE);

console.log(`Restored database cleanly from ${filename} (sha256 verified).`);
