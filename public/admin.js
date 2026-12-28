const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let S, view = 'inbox', cid = null, inum = null;

async function api(path, method = 'GET', body) {
  const raw = body instanceof Blob;
  const r = await fetch('/api/admin/' + path, { method, headers: { 'x-afaq': '1', ...(raw ? { 'content-type': 'application/octet-stream' } : { 'content-type': 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && path !== 'login') signedOut(); throw new Error(d.error || 'تعذّر تنفيذ الطلب.'); }
  return d;
}
const say = (ok, err = '') => { $('ok').textContent = ok; $('err').textContent = err; };
const run = fn => async e => { e?.preventDefault?.(); say(''); try { await fn(e); } catch (x) { say('', x instanceof TypeError ? 'تعذّر الاتصال بالخادم.' : x.message); } };
function signedOut() { S = null; $('login').hidden = false; $('nav').hidden = $('inbox').hidden = $('issues').hidden = true; }
async function load() {
  S = await api('state');
  if (!$('status').options.length) $('status').innerHTML = ['كل الحالات', ...S.statuses].map(s => `<option>${s}</option>`).join('');
  inum ??= S.issues[0]?.number; $('login').hidden = true; $('nav').hidden = false; show(view);
}
function show(v) {
  view = v; $('inbox').hidden = v !== 'inbox'; $('issues').hidden = v !== 'issues';
  for (const b of $('nav').querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === v);
  if (v === 'inbox') { drawList(); drawOne(); } else { drawIssues(); fillIssue(); }
}
function drawList() {
  const st = $('status').value, q = $('find').value.trim();
  const rows = S.contributions.filter(c => (st === 'كل الحالات' || c.status === st) && (!q || [c.ref, c.title, c.name, c.email, c.type].join(' ').includes(q)));
  $('clist').innerHTML = rows.map(c => `<button data-id="${c.id}" aria-current="${c.id === cid}"><b>${esc(c.title)}</b><small>${esc(c.type)}، ${esc(c.name)}</small><small>${esc(c.status)}، ${new Date(c.created).toLocaleDateString('ar-OM-u-nu-latn', { dateStyle: 'medium' })}</small></button>`).join('')
    || `<p>${S.contributions.length ? 'لا توجد مساهمات مطابقة.' : 'لم تصل أي مساهمة بعد.'}</p>`;
}
function drawOne() {
  const c = S.contributions.find(x => x.id === cid);
  if (!c) { $('cview').innerHTML = '<p>اختر مساهمة من القائمة لقراءتها.</p>'; return; }
  const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
  $('cview').innerHTML = `<h2 style="font-size:26px">${esc(c.title)}</h2><dl>${row('المرجع', `<bdi>${esc(c.ref)}</bdi>`)}${row('النوع', esc(c.type))}${row('الاسم', esc(c.name))}${row('الصفة', esc(c.relation))}${row('الفرع', esc(c.branch))}
    ${row('البريد', `<a href="mailto:${esc(encodeURIComponent(c.email))}"><bdi>${esc(c.email)}</bdi></a>`)}${row('الهاتف', c.phone && `<bdi>${esc(c.phone)}</bdi>`)}${row('نبذة', esc(c.bio))}${row('الذكاء الاصطناعي', esc(c.ai))}
    ${row('المرفقات', c.files.map(f => `<a href="/api/admin/files/${f.id}">${esc(f.name)}</a> (${(f.size / 1048576).toFixed(1)} م.ب)`).join('<br>'))}</dl>
    ${c.body ? `<div class="text">${esc(c.body)}</div>` : ''}
    <label><b>الحالة</b><select id="c-status">${S.statuses.map(s => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label><b>ملاحظة التحرير</b><span class="hint">تظهر لفريق التحرير فقط.</span><textarea class="s" id="c-note">${esc(c.note)}</textarea></label>
    <div><button class="btn" id="c-save">حفظ</button> <button class="txt del" id="c-del">حذف المساهمة نهائيًا</button></div>`;
  $('c-save').onclick = run(async () => { await api('contributions/' + c.id, 'PATCH', { status: $('c-status').value, note: $('c-note').value }); await load(); say('حُفظت المساهمة.'); });
  $('c-del').onclick = run(async e => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'اضغط مرة أخرى لتأكيد الحذف'; return; }
    await api('contributions/' + c.id, 'DELETE'); cid = null; await load(); say('حُذفت المساهمة.');
  });
}
function drawIssues() {
  $('ilist').innerHTML = S.issues.map(i => `<button type="button" data-n="${i.number}" aria-current="${i.number === inum}"><b>${esc(i.title)}</b><small>${esc(i.date)}، ${i.published ? 'منشور' : 'مسودة غير ظاهرة'}${i.pdf ? '' : '، بلا ملف PDF'}</small></button>`).join('');
}
function fillIssue() {
  const i = S.issues.find(x => x.number === inum) || { number: Math.max(0, ...S.issues.map(x => x.number)) + 1, topics: [] };
  for (const k of ['number', 'title', 'date', 'pages', 'headline', 'pdf', 'shift']) $('i-' + k).value = i[k] ?? '';
  $('i-topics').value = i.topics.map(t => t.join(' | ')).join('\n');
  $('i-published').checked = !!i.published; $('i-number').readOnly = !!inum; $('i-pdf-file').value = $('i-cover-file').value = $('i-photo-file').value = $('i-photo-page').value = '';
}
$('iform').onsubmit = run(async () => {
  const btn = $('i-save'), lines = $('i-topics').value.split('\n').map(l => l.trim()).filter(Boolean), bad = lines.find(l => !l.includes('|'));
  if (bad) throw new Error(`ينقص التصنيف في السطر: ${bad}`);
  const number = +$('i-number').value;
  if (!Number.isInteger(number) || number < 1) throw new Error('رقم العدد غير صالح.');
  const pdf = $('i-pdf-file').files[0], cover = $('i-cover-file').files[0];
  const photo = $('i-photo-file').files[0], topics = lines.map(l => l.split('|').map(x => x.trim())), story = photo && topics.find(t => +t[2] === +$('i-photo-page').value);
  if (photo && !story) throw new Error('اكتب رقم صفحة موجودًا في قائمة الموضوعات لربط الصورة به.');
  btn.disabled = true; btn.textContent = 'جارٍ الحفظ…';
  try {
    const save = create => api('issues/' + number, 'PUT', { create, title: $('i-title').value, date: $('i-date').value, pages: $('i-pages').value, headline: $('i-headline').value, pdf: $('i-pdf').value.trim(), shift: $('i-shift').value,
      published: $('i-published').checked, topics });
    await save(!inum);
    inum = number;
    if (photo) { story[3] = (await api(`issues/${number}/photo`, 'PUT', photo)).url; await save(false); }
    if (pdf) await api(`issues/${number}/pdf`, 'PUT', pdf);
    if (cover) await api(`issues/${number}/cover`, 'PUT', cover);
  } finally { btn.disabled = false; btn.textContent = 'حفظ العدد'; }
  await load(); say('حُفظ العدد.');
});
$('login').onsubmit = run(async () => { await api('login', 'POST', { password: $('pw').value }); $('pw').value = ''; await load(); });
$('logout').onclick = run(async () => { await api('logout', 'POST'); signedOut(); });
$('nav').onclick = e => { if (e.target.dataset.v) { say(''); show(e.target.dataset.v); } };
$('clist').onclick = e => { const b = e.target.closest('button'); if (b) { cid = +b.dataset.id; say(''); show('inbox'); } };
$('ilist').onclick = e => { const b = e.target.closest('button'); if (b) { inum = +b.dataset.n; say(''); show('issues'); } };
$('add').onclick = () => { inum = null; say(''); show('issues'); $('i-title').focus(); };
$('status').onchange = $('find').oninput = drawList;
load().catch(x => { signedOut(); if (!/سجّل الدخول/.test(x.message)) say('', x.message); });
