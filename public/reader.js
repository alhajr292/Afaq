import * as pdfjs from '/vendor/pdfjs/legacy/build/pdf.min.mjs';
const V = '/vendor/pdfjs/';
pdfjs.GlobalWorkerOptions.workerSrc = V + 'legacy/build/pdf.worker.min.mjs';

const $ = id => document.getElementById(id);
const n = +new URLSearchParams(location.search).get('issue'), KEY = 'afaq-page-' + n;
const phone = () => $('stage').clientWidth < 700;
let doc, page = 1, zoom = 1, turn = 0, joined = false; // joined: كل صفحة في الملف تضم صفحتين متقابلتين من المطبوع

// على الشاشات العريضة: الغلاف وحده، ثم كل صفحتين متقابلتين
const wide = () => $('stage').clientWidth > $('stage').clientHeight * 1.1;
const spread = p => joined || !wide() || p === 1 ? [p] : [p - p % 2, p - p % 2 + 1].filter(x => x <= doc.numPages);

async function draw() {
  const mine = ++turn, list = spread(page), stage = $('stage');
  const loaded = await Promise.all(list.map(p => doc.getPage(p)));
  const sizes = loaded.map(p => p.getViewport({ scale: 1 }));
  const fit = Math.min((stage.clientWidth - 32) / sizes.reduce((s, v) => s + v.width, 0), (stage.clientHeight - 32) / Math.max(...sizes.map(v => v.height)));
  // على الهاتف تملأ الصفحة المطبوعة الواحدة عرض الشاشة، ويُسحب أفقيًا إلى الصفحة المقابلة
  const base = phone() ? (stage.clientWidth - 32) / (sizes[0].width / (sizes[0].width > sizes[0].height ? 2 : 1)) : fit, dpr = Math.min(devicePixelRatio || 1, 2);
  const canvases = await Promise.all(loaded.map(async p => {
    const v = p.getViewport({ scale: base * zoom * dpr }), c = document.createElement('canvas');
    c.width = v.width; c.height = v.height; c.style.width = v.width / dpr + 'px'; c.style.height = v.height / dpr + 'px';
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `صفحة ${p.pageNumber}`);
    await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
    return c;
  }));
  if (mine !== turn) return; // انتقل القارئ إلى صفحة أخرى أثناء الرسم
  $('pages').replaceChildren(...canvases);
  $('num').value = page; $('prev').disabled = list[0] === 1; $('next').disabled = list.at(-1) === doc.numPages;
  try { localStorage.setItem(KEY, page); } catch {}
}
function go(p) { page = Math.min(doc.numPages, Math.max(1, Math.round(p) || 1)); draw().then(() => $('stage').scrollTo(0, 0)); }
// على الهاتف: ينتقل أولًا إلى النصف الآخر من الصفحة المزدوجة قبل مغادرتها
function half(to) {
  const s = $('stage'), max = s.scrollWidth - s.clientWidth;
  if (!phone() || !joined || max < 20 || Math.abs(Math.abs(s.scrollLeft) - to * max) < 20) return false;
  s.scrollTo({ left: -to * max, top: 0, behavior: 'smooth' }); return true;
}
const next = () => { if (half(1)) return; const l = spread(page).at(-1); if (l < doc.numPages) go(l + 1); };
const prev = () => { if (half(0)) return; const f = spread(page)[0]; if (f > 1) go(f - 1); };

try {
  const issue = (await (await fetch('/api/issues')).json()).find(i => i.number === n);
  if (!issue?.pdf.startsWith('/files/')) throw new Error('missing');
  $('name').textContent = `آفاق، ${issue.title}`; document.title = `${issue.title} | قارئ آفاق`; $('back').href = `/#issue-${n}`; $('back').textContent = 'صفحة العدد';
  const task = pdfjs.getDocument({ url: issue.pdf, cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/', iccUrl: V + 'iccs/' });
  task.onProgress = ({ loaded, total }) => { if (total) $('msg').textContent = `جارٍ فتح العدد… ${Math.min(100, Math.round(loaded / total * 100))}%`; };
  doc = await task.promise;
  $('of').textContent = `من ${doc.numPages}`;
  $('next').onclick = next; $('prev').onclick = prev; $('num').onchange = e => go(+e.target.value);
  $('in').onclick = () => { zoom = Math.min(4, zoom * 1.25); draw(); }; $('out').onclick = () => { zoom = Math.max(.5, zoom / 1.25); draw(); };
  $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
  // اتجاه القراءة العربي: السهم الأيسر يتقدّم
  addEventListener('keydown', e => { if (e.target.matches('input')) return; if (e.key === 'ArrowLeft' || e.key === 'PageDown') next(); if (e.key === 'ArrowRight' || e.key === 'PageUp') prev(); });
  let x0 = null;
  $('stage').addEventListener('touchstart', e => { x0 = e.touches.length === 1 && $('stage').scrollWidth <= $('stage').clientWidth + 1 ? e.touches[0].clientX : null; }, { passive: true });
  $('stage').addEventListener('touchend', e => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 60) d > 0 ? next() : prev(); });
  let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 200); });
  let saved = 1; try { saved = +localStorage.getItem(KEY) || 1; } catch {}
  const printed = +new URLSearchParams(location.search).get('page');
  if (doc.numPages > 2) { const v = (await doc.getPage(2)).getViewport({ scale: 1 }); joined = v.width > v.height; }
  if (printed > 0) saved = joined ? Math.floor(printed / 2) + 1 : printed;
  $('en').onclick = () => go(doc.numPages); // الغلاف الإنجليزي هو آخر صفحة في الملف
  $('pages').hidden = false; page = Math.min(saved, doc.numPages); await draw(); $('msg').hidden = true;
} catch (e) {
  console.error(e); $('pages').hidden = true; $('msg').hidden = false; $('msg').textContent = 'تعذّر فتح هذا العدد. عُد إلى صفحة الأعداد وأعد المحاولة.';
  for (const b of document.querySelectorAll('.bar button')) b.disabled = true;
}
