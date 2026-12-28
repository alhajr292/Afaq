// يجمع الواجهة العامة في ملف preview.html واحد لعرض التصميم دون خادم.
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const css = read('public/site.css').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(new URL('../public/' + f, import.meta.url)).toString('base64')})`);
const js = read('public/art.js').replaceAll('export ', '') + read('public/site.js').replace(/^import .*\n/, '');
const issues = JSON.parse(read('data/issues.json')).filter(i => i.published).map(i => ({ ...i,
  pdf: i.pdf && `https://www.utas.edu.om/Portals/19/pdf/Afaq-${i.number}.pdf`,
  cover: i.cover && 'data:image/jpeg;base64,' + fs.readFileSync(new URL('../data/issues/' + i.cover.split('/').pop(), import.meta.url)).toString('base64') }));
const data = JSON.stringify(issues).replace(/</g, '\\u003c');
fs.writeFileSync(new URL('../preview.html', import.meta.url), read('public/index.html')
  .replace('<link rel="stylesheet" href="site.css">', () => `<style>${css}</style>`)
  .replace('<script type="module" src="site.js"></script>', () => `<script>window.AFAQ_PREVIEW=${data}</script><script type="module">${js}</script>`));
console.log('preview.html');
