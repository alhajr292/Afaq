// نسخة احتياطية متسقة من قاعدة البيانات والملفات المرفوعة، دون إيقاف الموقع: node scripts/backup.js [المجلد] [عدد النسخ المحفوظة]
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
const storage = process.env.STORAGE_DIR || path.join(import.meta.dirname, '../storage'), out = process.argv[2] || process.env.BACKUP_DIR || './backups', keep = Math.max(1, +(process.argv[3] || 14) || 14);
if (!fs.existsSync(path.join(storage, 'afaq.db'))) { console.error('لا توجد قاعدة بيانات في ' + storage); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(out, '.tmp-')), name = `afaq-${new Date().toISOString().slice(0, 19).replaceAll(':', '')}.tar.gz`;
try {
  const db = new DatabaseSync(path.join(storage, 'afaq.db'));
  db.prepare('VACUUM INTO ?').run(path.join(tmp, 'afaq.db')); db.close();
  execFileSync('tar', ['-czf', path.join(tmp, name), '-C', path.resolve(tmp), 'afaq.db', '-C', path.resolve(storage), 'contributions', 'issues']);
  fs.chmodSync(path.join(tmp, name), 0o600);
  fs.renameSync(path.join(tmp, name), path.join(out, name));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
for (const f of fs.readdirSync(out).filter(f => /^afaq-\d{4}-\d\d-\d\dT\d{6}\.tar\.gz$/.test(f)).sort().slice(0, -keep)) fs.rmSync(path.join(out, f));
console.log(path.join(out, name));
