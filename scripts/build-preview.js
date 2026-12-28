// يجمع الواجهة والأعداد كاملة في ملف preview.html واحد يُفتح دون خادم. الصفحات فيه مصغّرة لتخفيف الحجم (يلزم Pillow).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const ROOT = path.join(import.meta.dirname, '..'), run = promisify(execFile);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), uri = (type, b) => `data:${type};base64,${b.toString('base64')}`;
const css = (read('public/site.css') + read('public/book.css')).replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(${uri('font/woff2', fs.readFileSync(path.join(ROOT, 'public', f)))})`);
const book = `const { openBook, closeBook } = (() => {${read('public/book.js').replaceAll('export ', '')}\nreturn { openBook, closeBook };})();\n`;
const js = read('public/art.js').replaceAll('export ', '') + '\n' + book + read('public/site.js').replace(/^import .*\n/gm, '');
const issues = JSON.parse(read('data/issues.json')).filter(i => i.published).sort((a, b) => b.number - a.number), files = {}, jobs = [];
for (const i of issues) {
  const dir = path.join(ROOT, 'data/pages', String(i.number)), pages = fs.readdirSync(dir).filter(f => f.endsWith('.webp'));
  i.sheets = pages.length; if (i.pdf.startsWith('/')) i.pdf = `https://www.utas.edu.om/Portals/19/pdf/Afaq-${i.number}.pdf`;
  for (const f of pages) jobs.push([`/pages/${i.number}/${f}`, path.join(dir, f), 840, 34]);
  for (const t of i.topics) if (t[3]) jobs.push([t[3], path.join(ROOT, 'public', t[3]), 700, 50]);
}
const PY = 'import io,sys\nfrom PIL import Image\ni=Image.open(sys.argv[1]);i.thumbnail((9999,int(sys.argv[2])));i.save(sys.stdout.buffer,"AVIF",quality=int(sys.argv[3]),speed=7)';
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let j; (j = jobs.pop());) files[j[0]] = uri('image/avif', (await run('python3', ['-c', PY, j[1], j[2], j[3]].map(String), { encoding: 'buffer', maxBuffer: 1e8 })).stdout);
}));
const data = JSON.stringify({ issues, files }).replace(/</g, '\\u003c');
fs.writeFileSync(path.join(ROOT, 'preview.html'), read('public/index.html')
  .replace(/<link rel="stylesheet" href="site.css">\s*<link rel="stylesheet" href="book.css">/, () => `<style>${css}</style>`)
  .replaceAll('href="/admin"', 'href="#admin"')
  .replace('<script type="module" src="site.js"></script>', () => `<script>window.AFAQ_PREVIEW=${data};addEventListener('click',e=>{if(e.target.closest('[href="#admin"]')){e.preventDefault();alert('لوحة الإدارة تعمل على الموقع المنشور، لا في ملف المعاينة.')}})</script><script type="module">${js}</script>`));
console.log('preview.html', (fs.statSync(path.join(ROOT, 'preview.html')).size / 1048576).toFixed(1) + ' MB');
