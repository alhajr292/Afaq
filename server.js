// خادم مجلة آفاق. لا يحتاج إلى إطار عمل؛ البيانات في SQLite والملفات في مجلد storage.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MB = 1024 * 1024;
const LIMITS = { files: 5, contribution: 25 * MB, pdf: 250 * MB, cover: 8 * MB, photo: 8 * MB, json: 256 * 1024 };
const STATUSES = ['جديدة', 'قيد المراجعة', 'مقبولة', 'معتذر عنها', 'منشورة'];
const TYPES = ['مقال رأي', 'دراسة أو بحث', 'موهبة جامعية', 'ابتكار أو مشروع', 'قصة من مجتمع الجامعة', 'صور', 'رسالة أو فكرة'];
const RELATIONS = ['طالب أو طالبة', 'خريج أو خريجة', 'أكاديمي أو باحث', 'موظف', 'قارئ من المجتمع'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};
const zip = b => b.subarray(0, 4).toString('latin1') === 'PK\x03\x04';
// يُتحقق من محتوى الملف نفسه، لا من امتداده فقط.
const SIGNATURES = {
  '.pdf': b => b.subarray(0, 5).toString('latin1') === '%PDF-',
  '.docx': zip,
  '.doc': b => b.subarray(0, 4).toString('hex') === 'd0cf11e0',
  '.jpg': b => b.subarray(0, 3).toString('hex') === 'ffd8ff',
  '.jpeg': b => b.subarray(0, 3).toString('hex') === 'ffd8ff',
  '.png': b => b.subarray(0, 4).toString('hex') === '89504e47',
  '.webp': b => b.subarray(8, 12).toString('latin1') === 'WEBP',
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };

export function createApp({ storage = process.env.STORAGE_DIR || path.join(ROOT, 'storage'),
  password = process.env.ADMIN_PASSWORD || '', trustProxy = process.env.TRUST_PROXY === '1' } = {}) {
  const dirs = { files: path.join(storage, 'contributions'), issues: path.join(storage, 'issues') };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

  const db = new DatabaseSync(path.join(storage, 'afaq.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS issues(number INTEGER PRIMARY KEY, title TEXT, date TEXT, published INTEGER,
      pages INTEGER, headline TEXT, pdf TEXT, cover TEXT, topics TEXT, shift INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS contributions(id INTEGER PRIMARY KEY, ref TEXT UNIQUE, created TEXT, status TEXT, note TEXT DEFAULT '',
      type TEXT, title TEXT, body TEXT, name TEXT, relation TEXT, branch TEXT, email TEXT, phone TEXT, bio TEXT, ai TEXT);
    CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, contribution INTEGER REFERENCES contributions(id) ON DELETE CASCADE,
      name TEXT, stored TEXT, size INTEGER);`);
  if (!db.prepare('PRAGMA table_info(issues)').all().some(c => c.name === 'shift')) db.exec('ALTER TABLE issues ADD COLUMN shift INTEGER DEFAULT 0');
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/issues.json'), 'utf8'));
  if (!db.prepare('SELECT 1 FROM issues LIMIT 1').get()) {
    const add = db.prepare('INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?,?)');
    for (const i of seed) add.run(i.number, i.title, i.date, +i.published, i.pages, i.headline, i.pdf, i.cover || '', JSON.stringify(i.topics), i.shift || 0);
  }
  // صور الصفحات الجاهزة في data/pages تُستخدم ما دام ملف العدد هو الذي استُخرجت منه؛ وإذا استُبدل من اللوحة قُرئ ملف PDF الجديد مباشرة.
  const ready = new Map(seed.flatMap(i => {
    try { return [[i.number, { pdf: i.pdf, count: fs.readdirSync(path.join(ROOT, 'data/pages', String(i.number))).filter(f => /^\d+\.webp$/.test(f)).length }]]; } catch { return []; }
  }));
  const toIssue = r => r && { ...r, published: !!r.published, topics: JSON.parse(r.topics), sheets: ready.get(r.number)?.pdf === r.pdf ? ready.get(r.number).count : 0 };

  const sessions = new Map(), hits = new Map();
  const digest = s => crypto.createHash('sha256').update(s).digest();
  const ipOf = req => (trustProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
  function limit(key, max, windowMs) {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    let h = hits.get(key);
    if (!h || h.until < now) hits.set(key, h = { n: 0, until: now + windowMs });
    if (++h.n > max) fail(429, 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.');
  }

  async function readBody(req, max) {
    if (+req.headers['content-length'] > max) fail(413, 'الحجم أكبر من المسموح.');
    const chunks = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > max) fail(413, 'الحجم أكبر من المسموح.'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function readJson(req) {
    try { return JSON.parse(await readBody(req, LIMITS.json)) || {}; }
    catch (e) { if (e instanceof HttpError) throw e; fail(400, 'طلب غير صالح.'); }
  }
  const send = (res, status, data, headers = {}) => {
    res.writeHead(status, { 'content-type': MIME['.json'], 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };

  function serveFile(req, res, file, headers = {}) {
    let st; try { st = fs.statSync(file); } catch { fail(404, 'الصفحة غير موجودة.'); }
    if (!st.isFile()) fail(404, 'الصفحة غير موجودة.');
    const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
    const h = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'accept-ranges': 'bytes', etag, 'cache-control': 'no-cache', ...headers };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
    let start = 0, end = st.size - 1, status = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], end); } else start = Math.max(0, st.size - +m[2]);
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      status = 206; h['content-range'] = `bytes ${start}-${end}/${st.size}`;
    }
    h['content-length'] = st.size ? end - start + 1 : 0;
    res.writeHead(status, h);
    if (req.method === 'HEAD' || !st.size) return res.end();
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  }
  function within(base, rel) {
    const p = path.normalize(path.join(base, rel));
    return p.startsWith(base + path.sep) ? p : fail(404, 'الصفحة غير موجودة.');
  }

  async function contribute(req, res) {
    const key = 'c:' + ipOf(req);
    limit(key, 10, 3600_000);
    const raw = await readBody(req, LIMITS.contribution);
    let form;
    try { form = await new Response(raw, { headers: { 'content-type': req.headers['content-type'] || '' } }).formData(); }
    catch { fail(400, 'تعذّرت قراءة النموذج.'); }
    const text = (k, max) => { const v = form.get(k); return typeof v === 'string' ? v.trim().slice(0, max) : ''; };
    if (text('website', 100)) return send(res, 201, { ref: 'AFQ-0' }); // حقل مخفي لا يملؤه إلا البرامج الآلية
    const c = { type: text('type', 40), title: text('title', 200), body: text('body', 60000), name: text('name', 120),
      relation: text('relation', 40), branch: text('branch', 60), email: text('email', 160), phone: text('phone', 30),
      bio: text('bio', 600), ai: text('ai', 300) };
    if (!TYPES.includes(c.type)) fail(422, 'اختر نوع المساهمة.');
    if (!c.title) fail(422, 'اكتب عنوان المساهمة.');
    if (!c.name) fail(422, 'اكتب اسمك.');
    if (!RELATIONS.includes(c.relation)) fail(422, 'اختر صفتك.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) fail(422, 'اكتب بريدًا إلكترونيًا صحيحًا.');
    if (form.get('consent') !== 'yes') fail(422, 'يلزم الإقرار بملكية المادة.');
    const files = form.getAll('files').filter(f => typeof f !== 'string' && f.size);
    if (files.length > LIMITS.files) fail(422, `الحد الأقصى ${LIMITS.files} ملفات.`);
    if (!c.body && !files.length) fail(422, 'أضف نص المساهمة أو أرفق ملفًا.');
    const ready = [];
    for (const f of files) {
      const ext = path.extname(f.name).toLowerCase(), buf = Buffer.from(await f.arrayBuffer());
      if (!SIGNATURES[ext]?.(buf)) fail(422, `الملف «${f.name.slice(0, 80)}» غير مدعوم. المقبول: PDF وWord وJPG وPNG وWebP.`);
      ready.push({ name: path.basename(f.name).slice(0, 160), stored: crypto.randomUUID() + ext, buf });
    }
    const created = new Date().toISOString();
    const ref = `AFQ-${created.slice(2, 4)}${created.slice(5, 7)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    try {
      for (const f of ready) fs.writeFileSync(path.join(dirs.files, f.stored), f.buf);
      db.exec('BEGIN');
      const { lastInsertRowid: id } = db.prepare(`INSERT INTO contributions(ref,created,status,type,title,body,name,relation,branch,email,phone,bio,ai)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref, created, STATUSES[0], c.type, c.title, c.body, c.name, c.relation, c.branch, c.email, c.phone, c.bio, c.ai);
      for (const f of ready) db.prepare('INSERT INTO files(contribution,name,stored,size) VALUES(?,?,?,?)').run(id, f.name, f.stored, f.buf.length);
      db.exec('COMMIT');
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      for (const f of ready) fs.rmSync(path.join(dirs.files, f.stored), { force: true });
      throw e;
    }
    send(res, 201, { ref });
  }

  const cookie = req => /(?:^|;\s*)afaq=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  function requireEditor(req) {
    if (!password) fail(503, 'لوحة التحرير معطّلة: لم تُضبط كلمة المرور ADMIN_PASSWORD على الخادم.');
    const s = sessions.get(cookie(req));
    if (!s || s < Date.now()) fail(401, 'سجّل الدخول أولًا.');
    if (req.method !== 'GET' && req.headers['x-afaq'] !== '1') fail(403, 'طلب مرفوض.');
  }
  const listContributions = () => {
    const files = db.prepare('SELECT id,contribution,name,size FROM files').all();
    return db.prepare('SELECT * FROM contributions ORDER BY id DESC').all().map(c => ({ ...c, files: files.filter(f => f.contribution === c.id) }));
  };
  function cleanIssue(b, number) {
    const s = (v, max) => String(v ?? '').trim().slice(0, max);
    const pdf = s(b.pdf, 500), pages = parseInt(b.pages, 10);
    if (pdf && !/^https:\/\//.test(pdf) && !pdf.startsWith('/files/')) fail(422, 'رابط الملف يجب أن يبدأ بـ https://');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.date || '')) fail(422, 'حدّد شهر الصدور وسنته.');
    if (!s(b.title, 100)) fail(422, 'اكتب اسم العدد.');
    const topics = (Array.isArray(b.topics) ? b.topics : []).slice(0, 60).map(t => [s(t?.[0], 60), s(t?.[1], 200), ...(+t?.[2] > 0 ? [Math.floor(+t[2]), ...(/^\/(files|media)\/[\w.-]+$/.test(t[3]) ? [t[3]] : [])] : [])]).filter(t => t[0] && t[1]);
    return [s(b.title, 100), b.date, b.published ? 1 : 0, pages > 0 ? pages : null, s(b.headline, 300), pdf, JSON.stringify(topics), Math.max(-20, Math.min(20, parseInt(b.shift, 10) || 0)), number];
  }
  // رفع الملف تدفقيًا إلى القرص، ثم استبدال النسخة السابقة بعد اكتماله والتحقق منه.
  async function uploadIssueFile(req, res, number, kind) {
    const row = db.prepare('SELECT * FROM issues WHERE number=?').get(number) || fail(404, 'العدد غير موجود.');
    const max = LIMITS[kind], tmp = path.join(dirs.issues, crypto.randomUUID() + '.tmp');
    let size = 0;
    try {
      await pipeline(req, new Transform({ transform(c, _, cb) { (size += c.length) > max ? cb(new HttpError(413, 'الملف أكبر من المسموح.')) : cb(null, c); } }), fs.createWriteStream(tmp));
      const head = Buffer.alloc(16), fd = fs.openSync(tmp); fs.readSync(fd, head); fs.closeSync(fd);
      const ext = (kind === 'pdf' ? ['.pdf'] : ['.jpg', '.png', '.webp']).find(e => SIGNATURES[e](head))
        || fail(422, kind === 'pdf' ? 'الملف ليس PDF.' : 'الصورة يجب أن تكون JPG أو PNG أو WebP.');
      const name = `afaq-${number}-${crypto.randomBytes(3).toString('hex')}${ext}`;
      fs.renameSync(tmp, path.join(dirs.issues, name));
      if (kind !== 'photo') db.prepare(`UPDATE issues SET ${kind}=? WHERE number=?`).run('/files/' + name, number); // صورة القصة تُربط بموضوعها عند حفظ العدد
      if (row[kind]?.startsWith('/files/')) fs.rmSync(path.join(dirs.issues, path.basename(row[kind])), { force: true });
      send(res, 200, { url: '/files/' + name });
    } finally { fs.rmSync(tmp, { force: true }); }
  }

  async function admin(req, res, p) {
    if (p === 'login' && req.method === 'POST') {
      if (!password) requireEditor(req);
      limit('l:' + ipOf(req), 10, 900_000);
      const b = await readJson(req);
      if (!crypto.timingSafeEqual(digest(String(b.password ?? '')), digest(password))) fail(401, 'كلمة المرور غير صحيحة.');
      const token = crypto.randomBytes(32).toString('base64url');
      for (const [k, v] of sessions) if (v < Date.now()) sessions.delete(k);
      sessions.set(token, Date.now() + 12 * 3600_000);
      const secure = trustProxy && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return send(res, 200, { ok: true }, { 'set-cookie': `afaq=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}` });
    }
    requireEditor(req);
    if (p === 'logout' && req.method === 'POST') {
      sessions.delete(cookie(req));
      return send(res, 200, { ok: true }, { 'set-cookie': 'afaq=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (p === 'state' && req.method === 'GET')
      return send(res, 200, { statuses: STATUSES, contributions: listContributions(), issues: db.prepare('SELECT * FROM issues ORDER BY number DESC').all().map(toIssue) });
    if (p === 'export.csv' && req.method === 'GET') {
      const cols = { ref: 'المرجع', created: 'التاريخ', status: 'الحالة', type: 'النوع', title: 'العنوان', name: 'الاسم', relation: 'الصفة', branch: 'الفرع', email: 'البريد', phone: 'الهاتف', ai: 'استخدام الذكاء الاصطناعي', note: 'ملاحظة التحرير', body: 'النص' };
      // علامة ' تمنع برامج الجداول من تنفيذ نص القارئ كمعادلة
      const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replaceAll('"', '""')}"`; };
      const rows = [Object.values(cols), ...listContributions().map(c => Object.keys(cols).map(k => c[k]))];
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="afaq-contributions.csv"', 'cache-control': 'no-store' });
      return res.end('\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n'));
    }
    let m;
    if ((m = /^files\/(\d+)$/.exec(p)) && req.method === 'GET') {
      const f = db.prepare('SELECT * FROM files WHERE id=?').get(+m[1]) || fail(404, 'الملف غير موجود.');
      return serveFile(req, res, path.join(dirs.files, f.stored), { 'cache-control': 'no-store', 'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}` });
    }
    if ((m = /^contributions\/(\d+)$/.exec(p))) {
      const id = +m[1];
      if (!db.prepare('SELECT 1 FROM contributions WHERE id=?').get(id)) fail(404, 'المساهمة غير موجودة.');
      if (req.method === 'PATCH') {
        const b = await readJson(req);
        if (!STATUSES.includes(b.status)) fail(422, 'حالة غير معروفة.');
        db.prepare('UPDATE contributions SET status=?, note=? WHERE id=?').run(b.status, String(b.note ?? '').slice(0, 4000), id);
        return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        const files = db.prepare('SELECT stored FROM files WHERE contribution=?').all(id);
        db.prepare('DELETE FROM contributions WHERE id=?').run(id);
        for (const f of files) fs.rmSync(path.join(dirs.files, f.stored), { force: true });
        return send(res, 200, { ok: true });
      }
    }
    if ((m = /^issues\/(\d{1,4})$/.exec(p)) && req.method === 'PUT') {
      const n = +m[1], b = await readJson(req);
      if (n < 1) fail(422, 'رقم العدد غير صالح.');
      const exists = db.prepare('SELECT 1 FROM issues WHERE number=?').get(n);
      if (b.create && exists) fail(409, 'يوجد عدد بهذا الرقم.');
      const v = cleanIssue(b, n);
      if (!exists) db.prepare("INSERT INTO issues(number,cover,topics) VALUES(?,'','[]')").run(n);
      db.prepare('UPDATE issues SET title=?,date=?,published=?,pages=?,headline=?,pdf=?,topics=?,shift=? WHERE number=?').run(...v);
      return send(res, 200, { ok: true });
    }
    if ((m = /^issues\/(\d{1,4})\/(pdf|cover|photo)$/.exec(p)) && req.method === 'PUT') return uploadIssueFile(req, res, +m[1], m[2]);
    fail(404, 'غير موجود.');
  }

  const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; font-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
  const server = http.createServer(async (req, res) => {
    res.setHeader('content-security-policy', CSP);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
    try {
      let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { fail(400, 'رابط غير صالح.'); }
      if (p.includes('\0')) fail(400, 'رابط غير صالح.');
      if (p === '/healthz') { db.prepare('SELECT 1').get(); return send(res, 200, { ok: true }); }
      if (p.startsWith('/api/admin/')) return await admin(req, res, p.slice(11));
      if (p === '/api/contributions' && req.method === 'POST') return await contribute(req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'طلب غير مدعوم.');
      if (p === '/api/issues') return send(res, 200, db.prepare('SELECT * FROM issues WHERE published=1 ORDER BY number DESC').all().map(toIssue));
      if (p.startsWith('/files/')) { // المرفوع من اللوحة أولًا، ثم الأعداد المرفقة بالمستودع
        const up = within(dirs.issues, p.slice(7));
        return serveFile(req, res, fs.existsSync(up) ? up : within(path.join(ROOT, 'data/issues'), p.slice(7)));
      }
      if (p.startsWith('/pages/')) return serveFile(req, res, within(path.join(ROOT, 'data/pages'), p.slice(7)), { 'cache-control': 'public, max-age=86400' });
      if (p.startsWith('/vendor/pdfjs/')) return serveFile(req, res, within(path.join(ROOT, 'node_modules/pdfjs-dist'), p.slice(14)), { 'cache-control': 'public, max-age=86400' });
      if (p === '/') p = '/index.html';
      if (p === '/admin') p = '/admin.html';
      return serveFile(req, res, within(path.join(ROOT, 'public'), p.slice(1)));
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (res.headersSent) return res.destroy();
      const early = !req.complete; // رُفض الطلب قبل اكتمال وصوله
      send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'حدث خطأ في الخادم. أعد المحاولة.' }, early ? { connection: 'close' } : {});
      if (early) req.resume();
    }
  });
  server.requestTimeout = 45 * 60_000; // رفع عدد كبير على اتصال بطيء يتجاوز الدقائق الخمس الافتراضية
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT || 3000;
  const server = createApp().listen(port, () => {
    console.log(`مجلة آفاق تعمل على http://localhost:${port}`);
    if (!process.env.ADMIN_PASSWORD) console.warn('تنبيه: لوحة التحرير معطّلة حتى تُضبط ADMIN_PASSWORD.');
  });
  // إيقاف نظيف عند تحديث الحاوية: تكتمل الطلبات الجارية ثم تُغلق قاعدة البيانات
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(1), 9000).unref(); });
}
