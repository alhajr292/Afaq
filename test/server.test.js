import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server.js';

async function boot(t, password = 'سر-التحرير') {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'afaq-')), app = createApp({ storage, password });
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { app.close(() => { fs.rmSync(storage, { recursive: true }); r(); }); app.closeAllConnections(); }));
  const url = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = (p, o = {}) => fetch(url + p, { ...o, headers: { cookie, 'x-afaq': '1', ...o.headers } });
  const login = async () => { const r = await call('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }); cookie = r.headers.get('set-cookie').split(';')[0]; };
  return { storage, call, login };
}
function form(over = {}, files = []) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ type: 'مقال رأي', title: 'عنوان', body: 'نص', name: 'قارئ', relation: 'طالب أو طالبة', email: 'a@b.om', consent: 'yes', ...over })) f.set(k, v);
  for (const [n, d] of files) f.append('files', new Blob([d]), n);
  return { method: 'POST', body: f };
}

test('المسودات لا تظهر للقراء', async t => {
  const { call } = await boot(t);
  assert.deepEqual((await (await call('/api/issues')).json()).map(i => i.number), [5, 4, 3, 2, 1]);
});
test('المساهمة تصل إلى لوحة التحرير بمرفقها، وتُحذف مع ملفها', async t => {
  const { call, login, storage } = await boot(t);
  const r = await call('/api/contributions', form({ title: '=1+1' }, [['مقال.pdf', '%PDF-1.7 x']]));
  assert.equal(r.status, 201);
  const { ref } = await r.json();
  assert.equal((await call('/api/admin/state')).status, 401);
  await login();
  const [c] = (await (await call('/api/admin/state')).json()).contributions;
  assert.equal(c.ref, ref); assert.equal(c.files[0].name, 'مقال.pdf');
  assert.equal(await (await call('/api/admin/files/' + c.files[0].id)).text(), '%PDF-1.7 x');
  assert.match(await (await call('/api/admin/export.csv')).text(), /"'=1\+1"/);
  assert.equal((await call('/api/admin/contributions/' + c.id, { method: 'PATCH', body: JSON.stringify({ status: 'مقبولة', note: 'جيد' }) })).status, 200);
  assert.equal((await (await call('/api/admin/state')).json()).contributions[0].status, 'مقبولة');
  await call('/api/admin/contributions/' + c.id, { method: 'DELETE' });
  assert.equal(fs.readdirSync(path.join(storage, 'contributions')).length, 0);
});
test('ترفض المدخلات الناقصة والملفات المتنكرة', async t => {
  const { call } = await boot(t);
  for (const o of [{ email: 'x' }, { consent: '' }, { type: 'أخرى' }, { body: '' }]) assert.equal((await call('/api/contributions', form(o))).status, 422);
  assert.equal((await call('/api/contributions', form({}, [['a.pdf', '<script>']]))).status, 422);
  assert.equal((await call('/api/contributions', form({}, [['a.html', '<p>']]))).status, 422);
});
test('إضافة عدد ورفع ملفه وقراءته جزئيًا', async t => {
  const { call, login } = await boot(t); await login();
  const put = b => call('/api/admin/issues/7', { method: 'PUT', body: JSON.stringify({ title: 'العدد السابع', date: '2027-03', published: true, topics: [['آراء', 'مقال']], ...b }) });
  assert.equal((await put({ create: true })).status, 200);
  assert.equal((await put({ create: true })).status, 409);
  assert.equal((await put({ pdf: 'javascript:alert(1)' })).status, 422);
  assert.equal((await call('/api/admin/issues/7/pdf', { method: 'PUT', body: 'not a pdf' })).status, 422);
  const { url } = await (await call('/api/admin/issues/7/pdf', { method: 'PUT', body: '%PDF-1234567890' })).json();
  const part = await call(url, { headers: { range: 'bytes=0-3' } });
  assert.equal(part.status, 206); assert.equal(await part.text(), '%PDF');
  assert.equal((await (await call('/api/issues')).json())[0].pdf, url);
});
test('الحماية: كلمة مرور خاطئة وترويسة ناقصة ومسارات خارجية', async t => {
  const { call, login } = await boot(t);
  assert.equal((await call('/api/admin/login', { method: 'POST', body: '{"password":"x"}' })).status, 401);
  await login();
  assert.equal((await call('/api/admin/contributions/1', { method: 'DELETE', headers: { 'x-afaq': '' } })).status, 403);
  for (const p of ['/files/..%2fafaq.db', '/..%2fserver.js', '/vendor/pdfjs/..%2f..%2fpackage.json']) assert.equal((await call(p)).status, 404);
});
test('اللوحة معطّلة دون كلمة مرور', async t => {
  const { call } = await boot(t, '');
  assert.equal((await call('/api/admin/login', { method: 'POST', body: '{"password":""}' })).status, 503);
});
test('كل موضوع في الأعداد المرفقة يفتح على ورقة موجودة، وصورته موجودة', async t => {
  const { call } = await boot(t);
  for (const i of await (await call('/api/issues')).json()) {
    assert.equal(i.pages, 2 * i.sheets - 2);
    for (const n of [1, i.sheets]) { assert.equal((await call(`/pages/${i.number}/${n}.webp`)).status, 200); assert.equal((await call(`/pages/${i.number}/t/${n}.webp`)).status, 200); }
    for (const x of i.topics) { assert.ok(x[2] + i.shift <= i.pages / 2); if (x[3]) assert.equal((await call(x[3])).status, 200); }
  }
});
test('استبدال ملف العدد يوقف صور صفحاته القديمة، وصورة القصة تُحفظ مع موضوعها', async t => {
  const { call, login } = await boot(t); await login();
  await call('/api/admin/issues/3/pdf', { method: 'PUT', body: '%PDF-1234567890' });
  const { url } = await (await call('/api/admin/issues/3/photo', { method: 'PUT', body: Buffer.from('ffd8ffe000104a464946000101000001', 'hex') })).json();
  const get = async () => (await (await call('/api/issues')).json()).find(i => i.number === 3), i = await get();
  assert.equal(i.sheets, 0);
  await call('/api/admin/issues/3', { method: 'PUT', body: JSON.stringify({ ...i, topics: [['آراء', 'مقال', 6, url], ['آراء', 'آخر', 8, 'https://x.y/z.jpg']] }) });
  const after = await get();
  assert.deepEqual(after.topics, [['آراء', 'مقال', 6, url], ['آراء', 'آخر', 8]]); assert.equal(after.shift, 2);
  assert.equal((await call(url)).status, 200);
});
test('ملفات النشر: الفحص الصحي وخريطة الموقع وصورة المشاركة', async t => {
  const { call } = await boot(t);
  assert.deepEqual(await (await call('/healthz')).json(), { ok: true });
  for (const p of ['/robots.txt', '/sitemap.xml', '/icon.svg', '/og.jpg']) assert.equal((await call(p)).status, 200);
});
test('النسخة الاحتياطية تُستعاد كاملة، وتُحذف القديمة', async t => {
  const { call, storage } = await boot(t);
  const { ref } = await (await call('/api/contributions', form({}, [['مقال.pdf', '%PDF-1.7 x']]))).json();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'afaq-b-')), back = fs.mkdtempSync(path.join(os.tmpdir(), 'afaq-r-'));
  t.after(() => { for (const d of [out, back]) fs.rmSync(d, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(out, 'afaq-2020-01-01T000000.tar.gz'), '');
  const file = execFileSync(process.execPath, ['--no-warnings', 'scripts/backup.js', out, '1'], { env: { ...process.env, STORAGE_DIR: storage }, encoding: 'utf8' }).trim();
  assert.deepEqual(fs.readdirSync(out), [path.basename(file)]);
  execFileSync('tar', ['-xzf', file, '-C', back]);
  const db = new DatabaseSync(path.join(back, 'afaq.db')), row = db.prepare('SELECT ref FROM contributions').get(); db.close();
  assert.equal(row.ref, ref); assert.equal(fs.readdirSync(path.join(back, 'contributions')).length, 1);
});
