// يبني نسخة مراجعة ثابتة في مجلد preview لعرضها على الفريق برابط، دون خادم ولا إدارة ولا إرسال (يلزم Pillow).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const ROOT = path.join(import.meta.dirname, '..'), OUT = path.join(ROOT, 'preview'), run = promisify(execFile), PER = 8;
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), uri = (type, b) => `data:${type};base64,${b.toString('base64')}`;
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT);
const PY = 'import io,sys\nfrom PIL import Image\ni=Image.open(sys.argv[1]);i.thumbnail((9999,int(sys.argv[2])));i.save(sys.stdout.buffer,"WEBP",quality=int(sys.argv[3]),method=4)';
const image = async (f, h, q) => (await run('python3', ['-c', PY, f, h, q].map(String), { encoding: 'buffer', maxBuffer: 1e8 })).stdout;
const issues = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/issues.json'), 'utf8')).filter(i => i.published).sort((a, b) => b.number - a.number), jobs = [];
const pack = (name, dir, list, h, q) => jobs.push(async () => {
  const o = {}; for (const n of list) o[n] = uri('image/webp', h ? await image(path.join(dir, n + '.webp'), h, q) : fs.readFileSync(path.join(dir, n + '.webp')));
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(o));
});
for (const i of issues) {
  const dir = path.join(ROOT, 'data/pages', String(i.number));
  i.sheets = fs.readdirSync(dir).filter(f => f.endsWith('.webp')).length;
  if (i.pdf.startsWith('/')) i.pdf = `https://www.utas.edu.om/Portals/19/pdf/Afaq-${i.number}.pdf`;
  const all = Array.from({ length: i.sheets }, (_, k) => k + 1);
  pack(`thumbs-${i.number}.json`, path.join(dir, 't'), all);
  for (let k = 0; k < all.length; k += PER) pack(`pages-${i.number}-${k / PER}.json`, dir, all.slice(k, k + PER), 1080, 46);
  jobs.push(async () => fs.writeFileSync(path.join(OUT, `cover-${i.number}.webp`), await image(path.join(dir, '1.webp'), 1000, 72)));
  i.cover = `cover-${i.number}.webp`;
  for (const t of i.topics) if (t[3]) { const f = path.basename(t[3]); fs.copyFileSync(path.join(ROOT, 'public', t[3]), path.join(OUT, f)); t[3] = f; }
}
await Promise.all(Array.from({ length: 3 }, async () => { for (let j; (j = jobs.pop());) await j(); }));
// تُحمَّل الصفحات في حزم صغيرة عند الحاجة، والمصغّرات عند ظهورها على الشاشة
const boot = `{
const packs = {}, pack = f => packs[f] ??= fetch(f).then(r => { if (!r.ok) throw Error(f); return r.json(); }).catch(e => { delete packs[f]; throw e; });
const page = async (i, n, small) => (await pack(small ? 'thumbs-' + i + '.json' : 'pages-' + i + '-' + Math.floor((n - 1) / ${PER}) + '.json'))[n];
window.AFAQ_PREVIEW = { src: u => u, page, thumb: (i, n) => 'data:,' + i + '/' + n, issues: ${JSON.stringify(issues).replace(/</g, '\\u003c')} };
const near = new IntersectionObserver(list => { for (const x of list) if (x.isIntersecting) { near.unobserve(x.target); page(...x.target.getAttribute('src').slice(6).split('/'), true).then(s => { x.target.src = s; }, () => {}); } }, { rootMargin: '300px' });
new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) for (const g of n.querySelectorAll('img[src^="data:,"]')) near.observe(g); }).observe(document, { childList: true, subtree: true });
addEventListener('click', e => { if (e.target.closest('[href="#admin"]')) { e.preventDefault(); scrollTo(0, 0); document.getElementById('review').textContent = 'لوحة الإدارة متوقفة في نسخة المراجعة، وتعمل عند تشغيل الموقع على خادم الجامعة.'; } });
}`;
const drop = /<(?:link rel="(?:canonical|icon)"|meta (?:property|name)="(?:og|twitter):)[^>]*>\n/g;
fs.writeFileSync(path.join(OUT, 'site.css'), read('site.css').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(${uri('font/woff2', fs.readFileSync(path.join(ROOT, 'public', f)))})`) + '[data-a=link]{display:none!important}');
for (const f of ['book.css', 'site.js', 'book.js', 'art.js']) fs.copyFileSync(path.join(ROOT, 'public', f), path.join(OUT, f));
fs.writeFileSync(path.join(OUT, 'preview.js'), boot);
fs.writeFileSync(path.join(OUT, 'index.html'), read('index.html').replace(drop, '').replaceAll('href="/admin"', 'href="#admin"')
  .replace(/<title>.*<\/title>/, `<title>آفاق: نسخة مراجعة</title>\n<meta name="claude:search" content="نسخة مراجعة داخلية من موقع مجلة آفاق. أغلفة الأعداد الخمسة، وقارئ تُقلَّب صفحاته كالمجلة المطبوعة، وقصص مصورة، وفهرس موضوعات، ونموذج مساهمات غير مفعّل، وصفحة خصوصية.">`)
  .replace('<header>', '<p class="review" id="review" role="status">نسخة مراجعة داخلية قبل الإطلاق. إرسال المساهمات والإدارة غير مفعّلين هنا.</p>\n<header>')
  .replace('<script type="module"', '<script src="preview.js"></script>\n<script type="module"'));
const files = fs.readdirSync(OUT), size = f => fs.statSync(path.join(OUT, f)).size;
console.log(files.length + ' ملفًا', (files.reduce((s, f) => s + size(f), 0) / 1048576).toFixed(1) + ' MB', 'أكبرها', (Math.max(...files.map(size)) / 1048576).toFixed(1));
