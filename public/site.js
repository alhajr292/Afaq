import { MAST, scene } from './art.js';
import { openBook, closeBook } from './book.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PREVIEW = window.AFAQ_PREVIEW; // نسخة المراجعة تعمل من ملفات ثابتة دون خادم
const MAX = 24 * 1024 * 1024;
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const when = d => { const [y, m] = d.split('-'); return `${MONTHS[m - 1]} ${y}`; };
// توحيد الحروف حتى يجد البحث «الاستدامة» و«الإستدامة» و«استدامه»
const norm = s => String(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660);

let issues = [], theme = '', all = false, active = 0;

const src = u => PREVIEW ? PREVIEW.src(u) : u;
const pageUrl = (i, n, small) => PREVIEW ? PREVIEW.thumb(i.number, n) : `/pages/${i.number}/${small ? 't/' : ''}${n}.webp`;
const cover = i => `<span class="cover ${i.cover ? '' : 'gen'}">${i.cover ? `<img src="${esc(src(i.cover))}" alt="غلاف ${esc(i.title)}" draggable="false">`
  : `${scene(i.number)}${MAST}<i>${esc(i.headline)}</i><span><span>${esc(i.title)}</span><span>${when(i.date)}</span></span>`}</span>`;
// يُفتح في القارئ كل عدد له صفحات جاهزة أو ملف PDF على هذا الموقع؛ وما عداه يُفتح رابطه الخارجي
const readable = i => i.sheets > 0 || i.pdf.startsWith('/files/');
const at = (i, page) => +page + (i.shift || 0);
const readHref = (i, page) => readable(i) ? `#read-${i.number}-${page ? at(i, page) : 1}` : i.pdf || `#issue-${i.number}`;
const readLink = (i, text, cls) => readable(i) || i.pdf ? `<a class="${cls}" href="${esc(readHref(i))}" ${readable(i) ? '' : 'target="_blank" rel="noopener"'}>${text}</a>` : '';
const span = i => i.pages ? `${i.pages} صفحة بالعربية والإنجليزية` : '';

/* الواجهة: أغلفة الأعداد في عرض دائري، يُفتح المتوسط منها بالنقر */
function drawFlow() {
  $('flow').innerHTML = issues.map((i, n) => `<a href="${esc(readHref(i))}" data-n="${n}" draggable="false">${cover(i)}</a>`).join('');
  $('dots').innerHTML = issues.map((i, n) => `<button type="button" data-n="${n}" aria-label="${esc(i.title)}">${i.number}</button>`).join('');
  $('flow').onclick = e => {
    const a = e.target.closest('a'); if (!a) return;
    if (swiped || +a.dataset.n !== active) { e.preventDefault(); if (!swiped) focusIssue(+a.dataset.n); }
  };
  $('dots').onclick = e => { const b = e.target.closest('button'); if (b) focusIssue(+b.dataset.n); };
  $('newer').onclick = () => focusIssue(active - 1); $('older').onclick = () => focusIssue(active + 1);
  let x0 = null, swiped = false;
  $('flow').onpointerdown = e => { x0 = e.clientX; swiped = false; };
  addEventListener('pointerup', e => { if (x0 === null) return; const d = e.clientX - x0; x0 = null; if (Math.abs(d) > 40) { swiped = true; focusIssue(active + (d > 0 ? 1 : -1)); } });
  addEventListener('pointercancel', () => { x0 = null; });
  focusIssue(0);
}
function focusIssue(n) {
  const N = issues.length, round = N > 2; // العرض دائري: بعد أقدم عدد يعود إلى الأحدث
  n = round ? (n + N) % N : Math.max(0, Math.min(N - 1, n));
  active = n; const i = issues[n];
  for (const a of $('flow').children) {
    let d = a.dataset.n - n; if (round) d = ((d + N + (N >> 1)) % N) - (N >> 1);
    const s = Math.sign(d), k = Math.abs(d); // الأقدم إلى اليسار
    a.style.transform = `translateX(${-(s * 46 + (d - s) * 26)}%) translateZ(${-k * 130 - (k ? 60 : 0)}px) rotateY(${s * 38}deg)`;
    a.style.zIndex = 20 - k; a.style.opacity = k > 2 ? 0 : 1; a.style.pointerEvents = k > 2 ? 'none' : ''; a.tabIndex = k ? -1 : 0;
    a.setAttribute('aria-label', k ? issues[a.dataset.n].title : `اقرأ ${i.title}`);
  }
  for (const b of $('dots').children) b.setAttribute('aria-pressed', +b.dataset.n === n);
  $('newer').disabled = !round && n === 0; $('older').disabled = !round && n === N - 1;
  $('glow').style.backgroundImage = i.cover ? `url("${src(i.cover)}")` : '';
  $('lead').innerHTML = `<p class="meta">${esc(i.title)}، ${when(i.date)}</p><h2>${esc(i.headline || i.title)}</h2>
    <div class="acts">${readLink(i, 'اقرأ العدد', 'btn gold')}<a class="btn line" href="#issue-${i.number}">محتويات العدد</a></div>`;
}

const storyLink = (i, t, body, cls = '') => `<a class="${cls}" href="${esc(readHref(i, t[2]))}">${body}</a>`;
function drawStories() {
  const list = issues.flatMap(i => i.topics.filter(t => t[3]).map(t => ({ i, t }))).slice(0, 8);
  $('stories').hidden = !list.length;
  $('mosaic').innerHTML = list.map(({ i, t }) => storyLink(i, t, `<img src="${esc(src(t[3]))}" alt="" loading="lazy"><span><small>${esc(t[0])}</small><b>${esc(t[1])}</b><small>${esc(i.title)}، ص ${+t[2]}</small></span>`)).join('');
}
function drawShelf() {
  $('shelf').innerHTML = issues.map(i => `<li><a href="#issue-${i.number}">${cover(i)}<h3>${esc(i.title)}</h3><small>${when(i.date)}</small></a></li>`).join('');
}

function drawRows() {
  const words = norm($('q').value).split(/\s+/).filter(Boolean);
  const list = issues.flatMap(i => i.topics.filter(([t, x]) => (!theme || t === theme) && words.every(w => norm(`${t} ${x} ${i.title} ${when(i.date)}`).includes(w))).map(t => ({ i, t })));
  const cut = !all && !theme && !words.length ? 10 : list.length;
  $('rows').innerHTML = list.slice(0, cut).map(({ i, t }) => {
    const p = t[2] && at(i, t[2]), sheet = p && (p >> 1) + 1;
    return `<li>${storyLink(i, t, `<span class="th">${i.sheets && p ? `<img src="${esc(pageUrl(i, sheet, true))}" alt="" loading="lazy">` : ''}</span><span><small>${esc(t[0])}</small><b>${esc(t[1])}</b><small>${esc(i.title)}${t[2] ? `، ص ${+t[2]}` : ''}</small></span>`)}</li>`;
  }).join('');
  $('empty').hidden = list.length > 0; $('more').hidden = cut >= list.length;
  $('tally').textContent = `${list.length} موضوعًا${theme ? ` في «${theme}»` : ''}، يفتح كل منها على صفحته في العدد.`;
  for (const b of $('chips').children) b.setAttribute('aria-pressed', b.dataset.t === theme);
}

function showIssue(i) {
  const n = issues.indexOf(i), newer = issues[n - 1], older = issues[n + 1], numbered = i.topics.some(t => t[2]);
  const strip = i.sheets ? Array.from({ length: i.sheets }, (_, k) => { const s = k + 1, p = s === 1 ? 1 : 2 * s - 2; return `<a href="#read-${i.number}-${p}"><img src="${esc(pageUrl(i, s, true))}" alt="${s === 1 ? 'الغلاف' : `الصفحتان ${p} و${p + 1} من الملف`}" loading="lazy" height="210"></a>`; }).join('') : '';
  $('issue').innerHTML = `<div class="top"><div class="glow" style="${i.cover ? `background-image:url(&quot;${esc(src(i.cover))}&quot;)` : ''}"></div><div class="wrap">
    <a class="back" href="#archive">كل الأعداد</a>
    <a class="front" href="${esc(readHref(i))}" aria-label="اقرأ ${esc(i.title)}">${cover(i)}</a>
    <div><p class="meta">${[i.title, when(i.date), span(i)].filter(Boolean).map(esc).join('، ')}</p><h1>${esc(i.headline || i.title)}</h1>
      <div class="acts">${readLink(i, 'اقرأ العدد', 'btn gold')}${i.pdf ? `<a class="btn line" href="${esc(i.pdf)}" ${i.pdf.startsWith('/') ? 'download' : 'target="_blank" rel="noopener"'}>تنزيل PDF</a>` : ''}${i.pdf || i.sheets ? '' : '<p class="note">لم تُرفع النسخة الإلكترونية من هذا العدد بعد.</p>'}</div>
      ${i.cover ? '' : '<p>الغلاف المعروض تصميم مؤقت، وليس غلاف العدد المطبوع.</p>'}</div></div></div>
    ${strip ? `<div class="strip" tabindex="0" role="group" aria-label="صفحات العدد">${strip}</div>` : ''}
    <div class="band"><div class="wrap">${i.topics.length ? `<h2>${numbered ? 'المحتويات' : 'من موضوعات العدد'}</h2>
      <ul class="contents">${i.topics.map(t => `<li>${t[2] ? storyLink(i, t, `<i>${String(+t[2]).padStart(2, '0')}</i><small>${esc(t[0])}</small><b>${esc(t[1])}</b>`) : `<small>${esc(t[0])}</small><b>${esc(t[1])}</b>`}</li>`).join('')}</ul>` : ''}
    <nav class="turn" aria-label="التنقل بين الأعداد"><span>${newer ? `<a href="#issue-${newer.number}">الأحدث: ${esc(newer.title)}</a>` : ''}</span><span>${older ? `<a href="#issue-${older.number}">الأقدم: ${esc(older.title)}</a>` : ''}</span></nav></div></div>`;
}

let shown = null, inBook = null;
function route() {
  const read = /^#read-(\d+)(?:-(\d+))?$/.exec(location.hash), m = read || /^#issue-(\d+)$/.exec(location.hash), i = m && issues.find(x => x.number === +m[1]);
  if (read && i && readable(i)) {
    const from = shown !== null; // هل جاء القارئ من صفحة في الموقع أم من رابط مباشر
    inBook = i.number;
    openBook(i, +read[2] || 1, { url: (n, small) => PREVIEW ? PREVIEW.page(i.number, n, small) : pageUrl(i, n, small),
      onPage: p => history.replaceState(history.state, '', `#read-${i.number}-${p}`),
      onExit: () => { if (from) history.back(); else location.hash = `issue-${i.number}`; } });
    document.title = `${i.title} | مجلة آفاق`;
    if (shown === null) paintPage(i); // فُتح الرابط مباشرة على القارئ
    return;
  }
  const page = location.hash === '#privacy' ? 'privacy' : i ? i.number : 0, back = inBook !== null; closeBook(); inBook = null;
  if (back && (shown || 0) === page) return; // عودة من القارئ إلى المكان نفسه
  paintPage(i, page === 'privacy');
  if (!page && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
}
function paintPage(i, privacy = false) {
  shown = privacy ? 'privacy' : i ? i.number : 0;
  $('home').hidden = !!i || privacy; $('issue').hidden = !i; $('privacy').hidden = !privacy;
  document.title = privacy ? 'الخصوصية | مجلة آفاق' : i ? `${i.title} | مجلة آفاق` : 'مجلة آفاق';
  if (privacy) { scrollTo({ top: 0, behavior: 'instant' }); $('privacy').focus({ preventScroll: true }); }
  if (i) { showIssue(i); scrollTo({ top: 0, behavior: 'instant' }); if (!inBook) $('issue').focus({ preventScroll: true }); }
}

async function start() {
  try {
    if (PREVIEW) issues = PREVIEW.issues;
    else { const r = await fetch('/api/issues'); if (!r.ok) throw 0; issues = await r.json(); }
    if (!issues.length) throw 1;
  } catch (e) {
    for (const id of ['top', 'stories', 'archive', 'index']) $(id).hidden = true;
    $('failed').hidden = false; $('failed').textContent = e === 1 ? 'لم يُنشر أي عدد بعد.' : 'تعذّر تحميل الأعداد. حدّث الصفحة وأعد المحاولة.'; route(); addEventListener('hashchange', route); return;
  }
  const themes = [...new Set(issues.flatMap(i => i.topics.map(t => t[0])))];
  $('chips').innerHTML = ['', ...themes].map(t => `<button type="button" data-t="${esc(t)}">${esc(t || 'كل الموضوعات')}</button>`).join('');
  $('chips').onclick = e => { const b = e.target.closest('button'); if (b) { theme = b.dataset.t; drawRows(); } };
  $('q').oninput = drawRows; $('more').onclick = () => { all = true; drawRows(); };
  drawFlow(); drawStories(); drawShelf(); drawRows(); route();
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
  if (PREVIEW) { $('err').textContent = 'هذه نسخة مراجعة، ولم يُرسل شيء. يعمل الإرسال عند تشغيل الموقع على الخادم.'; return; }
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
