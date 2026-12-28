import { MAST, scene } from './art.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PREVIEW = window.AFAQ_PREVIEW; // نسخة المعاينة تعمل من ملف واحد دون خادم
const MAX = 24 * 1024 * 1024;
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const when = d => { const [y, m] = d.split('-'); return `${MONTHS[m - 1]} ${y}`; };
// توحيد الحروف حتى يجد البحث «الاستدامة» و«الإستدامة» و«استدامه»
const norm = s => String(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);

let issues = [], theme = '';

const cover = i => `<span class="cover ${i.cover ? '' : 'gen'}">${i.cover ? `<img src="${esc(i.cover)}" alt="غلاف ${esc(i.title)}">`
  : `${scene(i.number)}${MAST}<i>${esc(i.headline)}</i><span><span>${esc(i.title)}</span><span>${when(i.date)}</span></span>`}</span>`;
// ملفات هذا الموقع تُفتح في القارئ المدمج، والروابط الخارجية في صفحة مستقلة
const readUrl = i => i.pdf.startsWith('/files/') ? `/reader?issue=${i.number}` : i.pdf;

const topic = (i, [, text, page]) => page && i.pdf.startsWith('/files/') ? `<a href="/reader?issue=${i.number}&page=${+page}">${esc(text)}<bdi>ص ${+page}</bdi></a>` : esc(text);

function draw() {
  const words = norm($('q').value).split(/\s+/).filter(Boolean), active = theme || words.length;
  const rows = issues.map(i => {
    const own = norm(`${i.title} ${when(i.date)} ${i.headline}`);
    const topics = i.topics.filter(([t, x]) => (!theme || t === theme) && words.every(w => norm(t + ' ' + x).includes(w)));
    return { i, topics, hit: !active || topics.length || (!theme && words.every(w => own.includes(w))) };
  }).filter(r => r.hit);
  $('shelf').innerHTML = rows.map(({ i, topics }) => `<li><a href="#issue-${i.number}">${cover(i)}<h3>${esc(i.title)}</h3><small>${when(i.date)}</small>
    ${active && topics.length ? `<ul class="found">${topics.map(t => `<li><mark>${esc(t[1])}</mark></li>`).join('')}</ul>` : ''}</a></li>`).join('');
  $('empty').hidden = rows.length > 0;
  $('empty').textContent = issues.length ? 'لا توجد نتائج. جرّب كلمة أخرى أو اختر «كل الموضوعات».' : 'لم يُنشر أي عدد بعد.';
  for (const b of $('chips').children) b.setAttribute('aria-pressed', b.dataset.t === theme);
}

function showIssue(i) {
  const at = issues.indexOf(i), newer = issues[at - 1], older = issues[at + 1];
  const local = i.pdf.startsWith('/files/');
  $('issue').innerHTML = `<div class="wrap"><a class="back" href="#archive">كل الأعداد</a>${cover(i)}<div>
    <p class="meta">${esc(i.title)}، ${when(i.date)}${i.pages ? `، ${i.pages} صفحة بالعربية والإنجليزية` : ''}</p><h1>${esc(i.headline || i.title)}</h1>
    <div class="acts">${i.pdf ? `<a class="btn" href="${esc(readUrl(i))}" ${local ? '' : 'target="_blank" rel="noopener"'}>تصفّح العدد</a>${local ? `<a class="btn line" href="${esc(i.pdf)}" download>تنزيل PDF</a>` : ''}`
      : '<p class="note">لم تُرفع النسخة الإلكترونية من هذا العدد بعد.</p>'}</div>
    ${i.cover ? '' : '<p class="hint" style="margin-bottom:24px">الغلاف المعروض تصميم مؤقت، وليس غلاف العدد المطبوع.</p>'}
    ${i.topics.length ? `<h2 style="font-size:24px">${i.topics.some(t => t[2]) ? 'محتويات العدد' : 'من موضوعات العدد'}</h2><dl class="topics">${i.topics.map(t => `<dt>${esc(t[0])}</dt><dd>${topic(i, t)}</dd>`).join('')}</dl>` : ''}</div>
    <nav class="turn" aria-label="التنقل بين الأعداد"><span>${older ? `<a href="#issue-${older.number}">السابق: ${esc(older.title)}</a>` : ''}</span><span>${newer ? `<a href="#issue-${newer.number}">التالي: ${esc(newer.title)}</a>` : ''}</span></nav></div>`;
}

function route() {
  const m = /^#issue-(\d+)$/.exec(location.hash), i = m && issues.find(x => x.number === +m[1]);
  $('home').hidden = !!i; $('issue').hidden = !i;
  document.title = i ? `${i.title} | مجلة آفاق` : 'مجلة آفاق';
  if (i) { showIssue(i); scrollTo({ top: 0, behavior: 'instant' }); $('issue').focus({ preventScroll: true }); }
  else if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
}

async function start() {
  $('sky').outerHTML = scene(1, 1440, 640);
  try {
    if (PREVIEW) issues = PREVIEW.filter(i => i.published).sort((a, b) => b.number - a.number);
    else { const r = await fetch('/api/issues'); if (!r.ok) throw 0; issues = await r.json(); }
  } catch { $('empty').hidden = false; $('empty').textContent = 'تعذّر تحميل الأعداد. حدّث الصفحة وأعد المحاولة.'; $('latest').hidden = true; return; }
  const last = issues[0];
  if (last) {
    $('latest').innerHTML = cover(last); $('latest').href = `#issue-${last.number}`;
    $('latest').setAttribute('aria-label', `أحدث عدد: ${last.title}`); if (last.pdf) { $('latest-link').href = `#issue-${last.number}`; $('latest-link').textContent = `تصفّح ${last.title}`; }
  } else $('latest').hidden = true;
  const themes = [...new Set(issues.flatMap(i => i.topics.map(t => t[0])))];
  $('chips').innerHTML = ['', ...themes].map(t => `<button type="button" data-t="${esc(t)}">${esc(t || 'كل الموضوعات')}</button>`).join('');
  $('chips').onclick = e => { const b = e.target.closest('button'); if (b) { theme = b.dataset.t; draw(); } };
  $('q').oninput = draw;
  draw(); route();
  addEventListener('hashchange', route);
}

/* نموذج المساهمة */
const form = $('form'), DRAFT = 'afaq-draft';
const TYPES = ['مقال رأي', 'دراسة أو بحث', 'موهبة جامعية', 'ابتكار أو مشروع', 'قصة من مجتمع الجامعة', 'صور', 'رسالة أو فكرة'];
$('types').innerHTML = TYPES.map((t, n) => `<label><input id="f-type-${n}" type="radio" name="type" value="${t}" ${n ? '' : 'checked'}><span>${t}</span></label>`).join('');
const SAVED = ['title', 'body', 'name', 'email', 'relation', 'branch', 'phone', 'bio', 'ai', 'type'];
let files = [];
const count = () => { const n = form.elements.body.value.trim().split(/\s+/).filter(Boolean).length; $('count').textContent = `${n.toLocaleString('en')} كلمة`; };
try { const d = JSON.parse(localStorage.getItem(DRAFT)); for (const k of SAVED) if (d?.[k]) form.elements[k].value = d[k]; } catch {}
count();
form.addEventListener('input', () => {
  count();
  try { localStorage.setItem(DRAFT, JSON.stringify(Object.fromEntries(SAVED.map(k => [k, form.elements[k].value])))); } catch {}
});
function drawFiles() {
  $('files').innerHTML = files.map((f, n) => `<li><span>${esc(f.name)} <span class="hint">${(f.size / 1048576).toFixed(1)} م.ب</span></span><button class="txt" type="button" data-n="${n}" aria-label="حذف ${esc(f.name)}">حذف</button></li>`).join('');
}
function addFiles(list) {
  $('err').textContent = '';
  for (const f of list) {
    if (!/\.(pdf|docx?|jpe?g|png|webp)$/i.test(f.name)) $('err').textContent = `نوع الملف «${f.name}» غير مدعوم.`;
    else if (files.length >= 5) $('err').textContent = 'الحد الأقصى 5 ملفات.';
    else if (files.reduce((s, x) => s + x.size, f.size) > MAX) $('err').textContent = 'مجموع المرفقات يتجاوز 24 ميجابايت.';
    else files.push(f);
  }
  drawFiles();
}
$('f-files').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('files').onclick = e => { const b = e.target.closest('button'); if (b) { files.splice(+b.dataset.n, 1); drawFiles(); } };
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('on'); };
drop.ondragleave = () => drop.classList.remove('on');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('on'); addFiles([...e.dataTransfer.files]); };

form.onsubmit = async e => {
  e.preventDefault();
  const v = k => form.elements[k].value.trim();
  const bad = !v('title') ? ['title', 'اكتب عنوان المساهمة.'] : !v('body') && !files.length ? ['body', 'أضف نص المساهمة أو أرفق ملفًا.']
    : !v('name') ? ['name', 'اكتب اسمك.'] : !v('email') || !form.elements.email.validity.valid ? ['email', 'اكتب بريدًا إلكترونيًا صحيحًا.']
    : !v('relation') ? ['relation', 'اختر صفتك.'] : !form.elements.consent.checked ? ['consent', 'يلزم الإقرار بملكية المادة قبل الإرسال.'] : null;
  $('err').textContent = bad?.[1] || '';
  if (bad) return form.elements[bad[0]].focus();
  if (PREVIEW) { $('err').textContent = 'هذه نسخة معاينة، ولم يُرسل شيء. يعمل الإرسال عند تشغيل الموقع على الخادم.'; return; }
  const body = new FormData(form);
  for (const f of files) body.append('files', f);
  const btn = $('submit'); btn.disabled = true; btn.textContent = 'جارٍ الإرسال…';
  try {
    const r = await fetch('/api/contributions', { method: 'POST', body }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || (r.status === 413 ? 'حجم المرفقات أكبر من المسموح.' : ''));
    $('ref').textContent = d.ref; form.hidden = true; $('done').hidden = false; $('done').focus();
    try { localStorage.removeItem(DRAFT); } catch {}
    form.reset(); files = []; drawFiles(); count();
  } catch (x) { $('err').textContent = (!(x instanceof TypeError) && x.message) || 'تعذّر الإرسال. نصك محفوظ في هذا المتصفح، فأعد المحاولة.'; }
  btn.disabled = false; btn.textContent = 'أرسل المساهمة';
};
$('again').onclick = () => { $('done').hidden = true; form.hidden = false; $('f-title').focus(); };
start();
