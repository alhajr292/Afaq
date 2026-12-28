// كتاب آفاق: يعرض العدد مجلةً مفتوحة تُقلَّب صفحاتها ثلاثيَّ الأبعاد من اليمين إلى اليسار، بالسحب أو النقر أو لوحة المفاتيح.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ICON = {
  close: 'M6 6l12 12M18 6L6 18', list: 'M4 6h16M4 12h16M4 18h10', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  zoom: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', fwd: 'M15 5l-7 7 7 7', back: 'M9 5l7 7-7 7',
};
const ico = k => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;
const still = matchMedia('(prefers-reduced-motion: reduce)');

// مصدران للصفحات: ملف PDF على الخادم، أو صور جاهزة في نسخة المعاينة. كلاهما يعيد عدد الأوراق ودالة رسم.
async function pdfSource(url, progress) {
  const base = '/vendor/pdfjs/', lib = await import(base + 'legacy/build/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = base + 'legacy/build/pdf.worker.min.mjs';
  const task = lib.getDocument({ url, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/' });
  task.onProgress = ({ loaded, total }) => total && progress(loaded / total);
  const doc = await task.promise;
  const size = async n => { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return [v.width, v.height]; };
  return { count: doc.numPages, size, destroy: () => task.destroy(),
    async draw(n, h) {
      const p = await doc.getPage(n), v = p.getViewport({ scale: h / p.getViewport({ scale: 1 }).height }), c = document.createElement('canvas');
      c.width = Math.round(v.width); c.height = Math.round(v.height);
      await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
      return c;
    } };
}
function imageSource(count, url) {
  const load = async (n, small) => { const i = new Image(); i.src = await url(n, small); await i.decode(); return i; };
  return { count, size: async n => { const i = await load(n, true); return [i.naturalWidth, i.naturalHeight]; }, destroy() {}, draw: (n, h) => load(n, h < 400) };
}

let close = null;
export const closeBook = () => close?.();

export async function openBook(issue, start, { url, onPage, onExit }) {
  closeBook();
  const el = document.createElement('div');
  el.className = 'bk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', `قراءة ${issue.title}`);
  const btn = (k, label, cls = '') => `<button type="button" data-a="${k}" class="${cls}" aria-label="${label}" title="${label}">${ico(k)}</button>`;
  el.innerHTML = `<div class="bk-top">${btn('close', 'إغلاق القارئ')}<strong>${esc(issue.title)}</strong><span class="bk-gap"></span>
      <button type="button" data-a="en" class="bk-en">English</button>${issue.topics.some(t => t[2]) ? btn('list', 'محتويات العدد') : ''}${btn('grid', 'كل الصفحات')}${btn('zoom', 'تكبير الصفحة')}${btn('link', 'نسخ رابط هذه الصفحة')}${btn('full', 'ملء الشاشة', 'bk-full')}</div>
    <div class="bk-stage"><div class="bk-msg" role="status"><span>جارٍ فتح العدد</span><i><b></b></i></div>
      <div class="bk-book" hidden><div class="bk-edge r"></div><div class="bk-edge l"></div><div class="bk-pg r"></div><div class="bk-pg l"></div>
        <div class="bk-leaf" hidden><div class="bk-f"></div><div class="bk-f b"></div></div></div>
      ${btn('fwd', 'الصفحة التالية', 'bk-side fwd')}${btn('back', 'الصفحة السابقة', 'bk-side back')}
      <div class="bk-zoom" hidden tabindex="0"></div></div>
    <div class="bk-bar"><input id="bk-range" type="range" min="1" value="1" aria-label="الانتقال إلى صفحة"><output></output></div>
    <aside class="bk-panel" hidden></aside><p class="bk-toast" role="status"></p>`;
  const $ = s => el.querySelector(s), before = document.activeElement;
  document.body.append(el); document.documentElement.classList.add('bk-open');
  const [book, leaf, stage, zoomBox, panel, range] = ['.bk-book', '.bk-leaf', '.bk-stage', '.bk-zoom', '.bk-panel', 'input'].map($);
  const [front, back] = leaf.children, right = $('.bk-pg.r'), left = $('.bk-pg.l');
  let src, N = 0, joined = false, ratio = .77, single = false, view = 0, W = 0, H = 0, busy = false, dead = false, watcher, raw = new Map();

  const ac = new AbortController(), on = (t, k, f, o = {}) => t.addEventListener(k, f, { signal: ac.signal, ...o });
  close = () => { dead = true; close = null; ac.abort(); watcher?.disconnect(); src?.destroy(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); el.remove(); document.documentElement.classList.remove('bk-open'); before?.focus?.({ preventScroll: true }); };
  const toast = t => { const p = $('.bk-toast'); p.textContent = t; p.classList.add('on'); setTimeout(() => p.classList.remove('on'), 2200); };

  /* الصفحة المطبوعة ← ورقة الملف. ملفات آفاق تضم كل صفحتين متقابلتين في ورقة واحدة عدا الغلافين. */
  const sheet = i => !joined ? [i] : i === 1 ? [1] : i === N ? [src.count] : [(i >> 1) + 1, i % 2 ? 'l' : 'r'];
  // الرقم كما طُبع على الصفحة: القسم العربي من أول الملف، والإنجليزي مرقّم من آخره
  const label = list => {
    const [a] = list, en = joined && a > N / 2, no = i => (joined && i > N / 2 ? N + 1 - i : i) - (issue.shift || 0);
    if (a === 1) return 'الغلاف'; if (joined && a === N) return 'English cover';
    const s = list.map(no).filter(n => n > 0);
    return s.length ? (en ? 'English ' : 'صفحة ') + s.sort((x, y) => x - y).join('–') : 'صفحات الافتتاح';
  };
  const at = t => +t[2] + (issue.shift || 0);
  const views = () => single ? N : (N >> 1) + 1;
  const pagesOf = v => single ? [null, v + 1] : [v ? 2 * v : null, 2 * v + 1]; // [يمين، يسار]
  const toView = i => single ? i - 1 : i >> 1;
  const current = () => { const [r, l] = pagesOf(view); return single ? l : r || l; };

  function rawSheet(n, h) {
    const key = n + '@' + h;
    if (!raw.has(key)) { raw.set(key, src.draw(n, h).catch(e => { raw.delete(key); throw e; })); if (raw.size > 10) raw.delete(raw.keys().next().value); }
    return raw.get(key);
  }
  async function paint(i, h = Math.round(H * Math.min(devicePixelRatio || 1, 2))) {
    if (!i || i < 1 || i > N) return null;
    const [n, half] = sheet(i), s = await rawSheet(n, h), sw = s.naturalWidth || s.width, sh = s.naturalHeight || s.height, w = half ? sw / 2 : sw;
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = sh;
    c.getContext('2d').drawImage(s, half === 'r' ? w : 0, 0, w, sh, 0, 0, c.width, sh);
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `صفحة ${i}`);
    return c;
  }
  const put = (box, c) => { box.replaceChildren(...(c ? [c] : [])); box.classList.toggle('none', !c); };

  function measure() {
    const pad = innerWidth < 760 ? 12 : 76, aw = stage.clientWidth - pad * 2, ah = stage.clientHeight - (innerWidth < 760 ? 16 : 36);
    const was = N && current();
    single = aw < ah * ratio * 1.25;
    const across = single ? 1 : 2;
    H = Math.floor(Math.min(ah, aw / across / ratio)); W = Math.floor(H * ratio);
    if (was) view = toView(was);
    el.classList.toggle('single', single);
    book.style.width = W * across + 'px'; book.style.height = H + 'px'; el.style.setProperty('--w', W + 'px');
  }
  function settle() {
    const last = views() - 1, k = view / last;
    // المجلة المغلقة تتوسط الشاشة، والمفتوحة تنزاح إلى موضعها
    book.style.transform = single ? '' : view === 0 ? 'translateX(25%)' : view === last && N % 2 === 0 ? 'translateX(-25%)' : '';
    $('.bk-edge.r').style.width = single || !view ? 0 : 2 + 9 * k + 'px'; $('.bk-edge.l').style.width = single || view === last ? 0 : 2 + 9 * (1 - k) + 'px';
    const [r, l] = pagesOf(view), shown = [r, l].filter(i => i && i <= N);
    range.value = current(); $('output').textContent = label(shown);
    $('[data-a=back]').disabled = view === 0; $('[data-a=fwd]').disabled = view === last;
    for (const b of panel.querySelectorAll('[data-p]')) b.toggleAttribute('aria-current', shown.includes(+b.dataset.p));
    onPage(current());
    for (const v of [view + 1, view - 1]) if (v >= 0 && v <= last) for (const i of pagesOf(v)) if (i && i <= N) rawSheet(sheet(i)[0], Math.round(H * Math.min(devicePixelRatio || 1, 2))).catch(() => {});
  }
  async function show() {
    const [r, l] = await Promise.all(pagesOf(view).map(i => paint(i)));
    if (dead) return;
    put(right, r); put(left, l); leaf.hidden = true; settle();
    if (!zoomBox.hidden) drawZoom();
  }

  /* التقليب: الورقة تدور حول الكعب. a هي الزاوية: 0 على اليسار (لم تُقلب)، و180 على اليمين (قُلبت). */
  const angle = a => { leaf.style.transform = `rotateY(${a}deg)`; const s = Math.sin(a * Math.PI / 180); leaf.style.setProperty('--sh', s.toFixed(3)); book.style.setProperty('--cast', (s * .5).toFixed(3)); };
  async function prepare(a, b) { // a < b: الورقة الفاصلة بين العرضين
    const [ar, al] = pagesOf(a), [br, bl] = pagesOf(b);
    const [f, k, r, l] = await Promise.all([paint(al), single ? null : paint(br), paint(ar), paint(bl)]);
    return () => { put(front, f); put(back, k); back.classList.toggle('blank', single); put(right, r); put(left, l); leaf.hidden = false; };
  }
  const run = (from, to, ms) => new Promise(done => {
    const t0 = performance.now(), ease = x => x < .5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    const step = t => { if (dead) return done(); const x = Math.min(1, (t - t0) / ms); angle(from + (to - from) * ease(x)); x < 1 ? requestAnimationFrame(step) : done(); };
    requestAnimationFrame(step);
  });
  async function goView(t) {
    t = Math.max(0, Math.min(views() - 1, t));
    if (busy || t === view) return;
    if (still.matches || !zoomBox.hidden) { view = t; return show(); }
    busy = true;
    try {
      const fwd = t > view, place = await prepare(Math.min(t, view), Math.max(t, view));
      angle(fwd ? 0 : 180); place();
      view = t; settle();
      await run(fwd ? 0 : 180, fwd ? 180 : 0, 720);
      await show();
    } catch (e) { console.error(e); toast('تعذّر عرض الصفحة.'); } finally { busy = false; }
  }
  const go = i => goView(toView(Math.max(1, Math.min(N, i))));

  let drag = null;
  on(book, 'pointerdown', e => {
    if (busy || e.button || !zoomBox.hidden) return;
    const b = book.getBoundingClientRect();
    drag = { x: e.clientX, id: e.pointerId, half: (e.clientX - b.left) / b.width, dir: 0, a: 0 };
  });
  on(window, 'pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.dir) {
      if (Math.abs(dx) < 8) return;
      const dir = dx > 0 ? 1 : -1, t = view + dir; // السحب إلى اليمين يتقدّم في مجلة عربية
      if (t < 0 || t >= views() || still.matches) { drag = null; return; }
      drag.dir = dir; busy = true;
      const d = drag; prepare(Math.min(t, view), Math.max(t, view)).then(place => { d.ready = true; angle(d.a = dir > 0 ? 0 : 180); place(); }).catch(() => { d.failed = true; });
    }
    if (drag.ready) angle(drag.a = Math.max(0, Math.min(180, (drag.dir > 0 ? 0 : 180) + dx / (single ? W : 2 * W) * 180)));
  });
  const drop = async e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.dir) { if (e.type === 'pointerup') goView(view + (d.half < .5 ? 1 : -1)); return; }
    while (!d.ready && !d.failed && !dead) await new Promise(r => setTimeout(r, 30));
    const quick = e.type === 'pointerup' && Math.sign(e.clientX - d.x) === d.dir && Math.abs(e.clientX - d.x) > 30;
    const turned = d.ready && quick && (d.dir > 0 ? d.a > 25 : d.a < 155), end = (d.dir > 0) === turned ? 180 : 0;
    if (d.ready) { if (turned) { view += d.dir; settle(); } await run(d.a, end, 120 + 3 * Math.abs(end - d.a)); }
    await show().catch(console.error); busy = false;
  };
  on(window, 'pointerup', drop); on(window, 'pointercancel', drop);

  async function drawZoom() {
    const h = Math.round(Math.max(H * 2, 1500)), list = pagesOf(view).filter(i => i && i <= N), cs = await Promise.all(list.map(i => paint(i, h)));
    for (const c of cs) c.style.height = h + 'px';
    const d = document.createElement('div'); d.append(...cs); zoomBox.replaceChildren(d); zoomBox.scrollTo(0, 0);
  }
  async function zoom(flag) { zoomBox.hidden = !flag; $('[data-a=zoom]').setAttribute('aria-pressed', flag); if (flag) { await drawZoom(); zoomBox.focus(); } else zoomBox.replaceChildren(); }
  let grab = null;
  on(zoomBox, 'pointerdown', e => { if (e.pointerType === 'mouse') grab = [e.clientX, e.clientY, zoomBox.scrollLeft, zoomBox.scrollTop]; });
  on(window, 'pointermove', e => { if (grab) { zoomBox.scrollLeft = grab[2] - e.clientX + grab[0]; zoomBox.scrollTop = grab[3] - e.clientY + grab[1]; } });
  on(window, 'pointerup', () => { grab = null; });
  on(zoomBox, 'dblclick', () => zoom(false));

  function openPanel(kind) {
    if (!panel.hidden && panel.dataset.k === kind) { panel.hidden = true; return; }
    panel.dataset.k = kind; panel.hidden = false; watcher?.disconnect();
    if (kind === 'list') {
      panel.innerHTML = `<h2>محتويات العدد</h2><ol>${issue.topics.filter(t => t[2]).map(t => `<li><button type="button" data-p="${at(t)}"><b>${+t[2]}</b><span><small>${esc(t[0])}</small>${esc(t[1])}</span></button></li>`).join('')}</ol>`;
    } else {
      panel.innerHTML = `<h2>كل الصفحات</h2><div class="bk-thumbs">${Array.from({ length: N }, (_, i) => `<button type="button" data-p="${i + 1}" style="aspect-ratio:${ratio}" aria-label="${label([i + 1])}"><span>${label([i + 1]).replace("صفحة ", "").replace("English ", "En ").replace("صفحات الافتتاح", "·")}</span></button>`).join('')}</div>`;
      watcher = new IntersectionObserver(list => { for (const x of list) if (x.isIntersecting) { watcher.unobserve(x.target); queue(x.target); } }, { root: panel, rootMargin: '300px' });
      for (const b of panel.querySelectorAll('[data-p]')) watcher.observe(b);
    }
    settle(); panel.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }
  let chain = Promise.resolve();
  const queue = b => { chain = chain.then(async () => { if (dead || !b.isConnected) return; const c = await paint(+b.dataset.p, 260); if (c) b.prepend(c); }).catch(() => {}); };

  const actions = {
    close: () => onExit(), fwd: () => goView(view + 1), back: () => goView(view - 1), en: () => go(N), list: () => openPanel('list'), grid: () => openPanel('grid'),
    zoom: () => zoom(zoomBox.hidden), full: () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch(() => {}),
    link: () => navigator.clipboard.writeText(location.href).then(() => toast('نُسخ رابط الصفحة.'), () => toast('تعذّر نسخ الرابط.')),
  };
  on(el, 'click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'close') return actions.close();
    if (!N) return;
    if (b.dataset.a) actions[b.dataset.a](); else if (b.dataset.p) { if (innerWidth < 900) panel.hidden = true; go(+b.dataset.p); }
  });
  on(range, 'input', () => { $('output').textContent = label([+range.value]); }); on(range, 'change', () => go(+range.value));
  on(window, 'keydown', e => {
    if (e.key === 'Escape') { if (!panel.hidden) panel.hidden = true; else if (!zoomBox.hidden) zoom(false); else actions.close(); return; }
    if (e.key === 'Tab') { const f = [...el.querySelectorAll('button:not(:disabled),input')].filter(x => x.offsetParent), i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus(); } return; }
    if (!N || e.target === range) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageDown') { e.preventDefault(); goView(view + 1); } if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); goView(view - 1); }
    if (e.key === 'Home') go(1); if (e.key === 'End') go(N);
  });
  let timer; on(window, 'resize', () => { clearTimeout(timer); timer = setTimeout(() => { if (N && !dead) { measure(); raw.clear(); range.max = N; show().catch(console.error); } }, 180); });
  $('[data-a=close]').focus();

  try {
    src = issue.sheets ? imageSource(issue.sheets, url) : await pdfSource(issue.pdf, p => { const b = $('.bk-msg b'); if (b) b.style.width = Math.min(100, p * 100) + '%'; });
    if (dead) return src.destroy();
    const [w1, h1] = await src.size(1), [w2, h2] = src.count > 2 ? await src.size(2) : [1, 2];
    joined = w2 > h2; N = joined ? 2 * src.count - 2 : src.count; ratio = w1 / h1; range.max = N;
    measure(); view = Math.max(0, Math.min(views() - 1, toView(start || 1)));
    await show(); if (dead) return;
    $('.bk-msg').remove(); book.hidden = false;
  } catch (e) { if (dead) return; console.error(e); $('.bk-msg').innerHTML = '<span>تعذّر فتح هذا العدد. أغلق القارئ وأعد المحاولة.</span>'; }
}
