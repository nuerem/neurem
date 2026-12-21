import { html } from '../util.js';
import { icon } from './icons.js';
import { getSettings, setSetting } from '../store.js';
import { go } from '../router.js';

// Set right before auto-scroll turns the page so the next chapter's reader keeps scrolling.
let resumeFor = null; // { hash, until }

// One compact reader dock across MangaDex, Asura and scan readers.
// Source readers supply their page list in the DOM; MangaDex supplies its own renderer.
export function attachReaderTools(ctx, reader, pageCount, jump, options = {}) {
  const sourceReader = !jump;
  if (sourceReader) reader.classList.add('source-reader');
  const box = document.createElement('details');
  box.className = 'reader-tools';
  box.innerHTML = html`<summary aria-label="Open reader settings">${icon('settings')} <span>Reader settings</span></summary><div class="reader-tools-panel" aria-label="Reader settings">
    <div class="reader-panel-head"><div><b>Make it yours</b><small>Comfortable reading, your way.</small></div><button type="button" id="reader-close" aria-label="Close reader settings">${icon('x')}</button></div>
    <fieldset><legend>Reading layout</legend><div class="reader-choices" id="reader-layout">${[['vertical', 'Long strip'], ['ltr', 'Pages →'], ['rtl', '← Pages']].map(([id, label]) => html`<button type="button" data-reader-mode="${id}">${label}</button>`)}</div></fieldset>
    <fieldset><legend>Page fit</legend><div class="reader-choices" id="reader-fit">${[['width', 'Width'], ['height', 'Height'], ['original', 'Original']].map(([id, label]) => html`<button type="button" data-reader-fit="${id}">${label}</button>`)}</div></fieldset>
    ${options.setDataSaver ? html`<label class="reader-saver"><input id="reader-saver" type="checkbox" ${getSettings().readerDataSaver ? 'checked' : ''}> Data saver (smaller images)</label>` : ''}
    <label for="reader-width">Page width <output id="reader-width-value"></output></label>
    <input id="reader-width" type="range" min="50" max="100" step="5" aria-label="Page width in fit-width mode"><small>In width fit mode.</small>
    <label for="reader-gap">Space between pages <output id="reader-gap-value"></output></label><input id="reader-gap" type="range" min="0" max="40" step="5">
    <form id="reader-jump"><label for="reader-page">Jump to page (1–${pageCount})</label><div class="row"><input class="input" id="reader-page" type="number" min="1" max="${pageCount}" value="1" required><button class="btn sm">Go</button></div></form>
    <label for="reader-speed">Auto-scroll speed <output id="reader-speed-value"></output></label><input id="reader-speed" type="range" min="30" max="250" step="10"><small>Tap play in the dock to start scrolling. Stops at the end, or continues in the next chapter when auto-next is on.</small>
    <label class="reader-saver"><input id="reader-autonext" type="checkbox" ${getSettings().readerAutoNext !== false ? 'checked' : ''}> Auto next chapter when auto-scroll reaches the end</label>
    <div class="reader-panel-actions"><button class="btn sm" type="button" id="reader-top">Back to top</button><button class="btn sm" type="button" id="reader-full">Fullscreen</button></div><p class="reader-full-status" role="status"></p>
  </div>`.toString();
  const dock = document.createElement('div');
  dock.className = 'reader-dock';
  dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', 'Reading controls');
  dock.innerHTML = html`<button type="button" data-reader-prev aria-label="Previous page">${icon('chevL')}</button><button type="button" data-reader-auto aria-label="Start auto-scroll" aria-pressed="false">${icon('play')}</button><button type="button" data-reader-count aria-label="Jump to a page">1 / ${pageCount}</button><button type="button" data-reader-next aria-label="Next page">${icon('chevR')}</button><button type="button" data-reader-full aria-label="Enter fullscreen">${icon('fullscreen')}</button>`.toString();
  reader.append(box, dock);
  const width = box.querySelector('#reader-width'), gap = box.querySelector('#reader-gap'), speed = box.querySelector('#reader-speed');
  const dockCount = dock.querySelector('[data-reader-count]'), autoButton = dock.querySelector('[data-reader-auto]');
  let current = 0, raf = 0, last = 0, running = false, scrollQueued = false;
  let carry = 0, endSince = 0, lastPromote = 0;
  let nextTimer = 0, nextTicker = 0, nextCard = null, resumeTimer = 0;
  const rootEl = document.documentElement;
  let prevScrollBehavior = null, prevOverflowAnchor = null;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const settingNumber = (key, min, max, fallback) => { const n = Number(getSettings()[key]); return Number.isFinite(n) && n >= min && n <= max ? n : fallback; };
  const mode = () => ['vertical', 'ltr', 'rtl'].includes(reader.dataset.mode) ? reader.dataset.mode : 'vertical';
  const wrappers = () => Array.from(reader.querySelectorAll('.reader-view .rwrap'));
  const applyChoices = () => {
    box.querySelectorAll('[data-reader-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.readerMode === mode())));
    box.querySelectorAll('[data-reader-fit]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.readerFit === reader.dataset.fit)));
  };
  const updateCount = () => {
    dockCount.textContent = `${current + 1} / ${pageCount}`;
    dock.querySelector('[data-reader-prev]').disabled = current <= 0;
    dock.querySelector('[data-reader-next]').disabled = current >= pageCount - 1;
  };
  const updateCurrent = () => {
    scrollQueued = false;
    const nodes = wrappers(); if (!nodes.length) return;
    if (mode() !== 'vertical') {
      if (!sourceReader) current = clamp(Number(nodes[0].dataset.i) || 0, 0, pageCount - 1);
    } else {
      const position = window.innerHeight * .3;
      let selected = 0;
      nodes.forEach((node, index) => { if (node.getBoundingClientRect().top <= position) selected = index; });
      current = clamp(selected, 0, pageCount - 1);
    }
    updateCount();
  };
  let lastY = window.scrollY;
  const onScroll = () => {
    if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(updateCurrent); }
    if (sourceReader && mode() === 'vertical') {
      const bar = reader.querySelector('.reader-bar'), y = window.scrollY;
      if (y > lastY + 12 && y > 120) bar?.classList.add('hide');
      else if (y < lastY - 12 || y < 80) bar?.classList.remove('hide');
      lastY = y;
    }
  };
  const goPage = (index) => {
    cancelNext();
    current = clamp(index, 0, pageCount - 1);
    if (jump) jump(current);
    else if (mode() === 'vertical') wrappers()[current]?.scrollIntoView({ block: 'start', behavior: 'instant' });
    else { wrappers().forEach((el, i) => el.classList.toggle('reader-current', i === current)); window.scrollTo(0, 0); }
    updateCount();
    if (sourceReader && mode() !== 'vertical' && current === pageCount - 1) checkComplete();
  };
  const pageImages = () => Array.from(reader.querySelectorAll('.reader-view img.rpage'));
  // A page still fetching, decoding, or waiting for a retry is not a finished page yet.
  const isPendingPage = (img) => !img.complete || (img.naturalWidth === 0 && !img.classList.contains('failed'));
  const viewportHeight = () => Math.max(window.innerHeight || 0, rootEl.clientHeight || 0);
  const atBottom = () => {
    const doc = document.scrollingElement || rootEl;
    const y = window.scrollY || window.pageYOffset || doc.scrollTop || 0;
    return y + viewportHeight() >= doc.scrollHeight - 2;
  };
  // Request the next lazy pages before the viewport reaches them so the strip grows ahead of the reader.
  const promoteAhead = () => {
    const limit = viewportHeight() * 2.5;
    for (const img of pageImages()) {
      if (!isPendingPage(img)) continue;
      if (img.getBoundingClientRect().top > limit) break;
      if (img.loading === 'lazy') img.loading = 'eager';
    }
  };
  const stopAuto = () => {
    running = false; cancelAnimationFrame(raf); raf = 0; last = 0; carry = 0; endSince = 0; lastPromote = 0;
    if (prevScrollBehavior !== null) {
      rootEl.style.scrollBehavior = prevScrollBehavior.root; document.body.style.scrollBehavior = prevScrollBehavior.body; prevScrollBehavior = null;
    }
    if (prevOverflowAnchor !== null) {
      rootEl.style.overflowAnchor = prevOverflowAnchor.root; document.body.style.overflowAnchor = prevOverflowAnchor.body; prevOverflowAnchor = null;
    }
    autoButton.setAttribute('aria-pressed', 'false'); autoButton.setAttribute('aria-label', 'Start auto-scroll'); autoButton.innerHTML = icon('play').toString();
  };
  const nextLink = () => reader.querySelector('.reader-end [data-next-chapter][href]');
  const cancelNext = () => {
    clearTimeout(nextTimer); clearInterval(nextTicker); nextTimer = 0; nextTicker = 0;
    if (nextCard) { nextCard.remove(); nextCard = null; }
  };
  const goNext = (link) => {
    const href = link.getAttribute('href') || '';
    cancelNext();
    if (!href) return;
    const hash = href.startsWith('#') ? href : `#${href}`;
    resumeFor = { hash, until: Date.now() + 30000 };
    go(hash.slice(1));
  };
  // A short, cancellable countdown at the end of the chapter. The next chapter's reader
  // consumes resumeFor and starts auto-scrolling again on its own.
  const startNextCountdown = (link) => {
    cancelNext();
    const seconds = 3;
    const label = link.textContent.trim() || 'Next chapter';
    nextCard = document.createElement('div');
    nextCard.className = 'reader-next';
    nextCard.setAttribute('role', 'region'); nextCard.setAttribute('aria-label', 'Next chapter countdown');
    nextCard.innerHTML = html`<div class="reader-next-copy" aria-live="polite"><small>Chapter finished · auto-scroll continues</small><b>${label}</b></div>
      <div class="reader-next-bar"><i style="animation-duration:${seconds}s"></i></div>
      <div class="reader-next-row"><span class="reader-next-meta"><span>Next chapter in</span><span class="reader-next-count" aria-hidden="true">${seconds}</span><span>s</span></span>
        <div class="reader-next-actions"><button type="button" class="btn sm" data-next-cancel>Stay here</button><button type="button" class="btn sm primary" data-next-go>Read now</button></div></div>`.toString();
    reader.append(nextCard);
    nextCard.querySelector('[data-next-cancel]').addEventListener('click', cancelNext);
    nextCard.querySelector('[data-next-go]').addEventListener('click', () => goNext(link));
    const countEl = nextCard.querySelector('.reader-next-count');
    let left = seconds;
    nextTicker = setInterval(() => { left -= 1; if (left >= 1 && countEl) countEl.textContent = String(left); }, 1000);
    nextTimer = setTimeout(() => goNext(link), seconds * 1000);
  };
  const finishAuto = () => {
    stopAuto();
    const link = nextLink();
    if (link && getSettings().readerAutoNext !== false) startNextCountdown(link);
  };
  const tick = (time) => {
    if (!running) return;
    // Frame-time based, but keep a fractional carry so slow speeds still advance on browsers
    // that round scroll offsets to whole pixels.
    const dt = last ? Math.min(Math.max(time - last, 0), 100) : 0;
    last = time;
    carry += settingNumber('readerSpeed', 30, 250, 100) * dt / 1000;
    const step = Math.floor(carry);
    if (step >= 1) { carry -= step; window.scrollBy(0, step); }
    if (time - lastPromote >= 150) { lastPromote = time; promoteAhead(); }
    if (atBottom()) {
      // Hitting the bottom of the currently rendered content is not the end of the chapter
      // while lazy pages are still loading. Keep the loop alive so scrolling resumes as soon
      // as those pages expand the strip; only stop once every page is settled at the real end.
      if (pageImages().some(isPendingPage)) endSince = 0;
      else if (!endSince) endSince = time;
      else if (time - endSince >= 900) { finishAuto(); return; }
    } else endSince = 0;
    raf = requestAnimationFrame(tick);
  };
  const startAuto = () => {
    if (mode() !== 'vertical') { box.open = true; box.querySelector('.reader-full-status').textContent = 'Auto-scroll is available in long strip mode.'; return; }
    if (running) { stopAuto(); return; }
    cancelNext();
    running = true; last = 0; carry = 0; endSince = 0; lastPromote = 0;
    // Inline `auto` bypasses the site-wide smooth scrolling so every frame advances at once
    // (even on browsers without the 'instant' scroll behavior). Disable scroll anchoring while
    // running so pages that finish loading above the viewport cannot yank the reader past
    // unread pages when the strip grows.
    prevScrollBehavior = { root: rootEl.style.scrollBehavior, body: document.body.style.scrollBehavior };
    rootEl.style.scrollBehavior = 'auto'; document.body.style.scrollBehavior = 'auto';
    prevOverflowAnchor = { root: rootEl.style.overflowAnchor, body: document.body.style.overflowAnchor };
    rootEl.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none';
    box.open = false; autoButton.setAttribute('aria-pressed', 'true'); autoButton.setAttribute('aria-label', 'Pause auto-scroll'); autoButton.innerHTML = icon('pause').toString();
    promoteAhead();
    raf = requestAnimationFrame(tick);
  };
  const setRange = (el, output, value, unit) => { el.value = value; box.querySelector(output).textContent = `${value}${unit}`; };
  const setWidth = (value) => { reader.style.setProperty('--reader-page-width', `${value}%`); setRange(width, '#reader-width-value', value, '%'); };
  const setGap = (value) => { reader.style.setProperty('--reader-page-gap', `${value}px`); setRange(gap, '#reader-gap-value', value, 'px'); };
  setWidth(settingNumber('readerWidth', 50, 100, 100)); setGap(settingNumber('readerGap', 0, 40, 0)); setRange(speed, '#reader-speed-value', settingNumber('readerSpeed', 30, 250, 100), 'px/s');
  width.addEventListener('input', () => { setWidth(width.value); setSetting('readerWidth', Number(width.value)); });
  gap.addEventListener('input', () => { setGap(gap.value); setSetting('readerGap', Number(gap.value)); });
  speed.addEventListener('input', () => { setRange(speed, '#reader-speed-value', speed.value, 'px/s'); setSetting('readerSpeed', Number(speed.value)); });
  box.querySelector('#reader-autonext').addEventListener('change', (event) => { setSetting('readerAutoNext', event.target.checked); if (!event.target.checked) cancelNext(); });
  box.querySelector('#reader-layout').addEventListener('click', (event) => {
    const button = event.target.closest('[data-reader-mode]'); if (!button) return;
    stopAuto(); cancelNext(); const nextMode = button.dataset.readerMode;
    setSetting('readerMode', nextMode);
    if (options.setMode) options.setMode(nextMode); else reader.dataset.mode = nextMode;
    applyChoices(); goPage(current);
  });
  box.querySelector('#reader-saver')?.addEventListener('change', (event) => options.setDataSaver(event.target.checked));
  box.querySelector('#reader-fit').addEventListener('click', (event) => {
    const button = event.target.closest('[data-reader-fit]'); if (!button) return;
    setSetting('readerFit', button.dataset.readerFit); reader.dataset.fit = button.dataset.readerFit;
    options.setFit?.(button.dataset.readerFit); applyChoices();
  });
  box.querySelector('#reader-jump').addEventListener('submit', (event) => {
    event.preventDefault(); const input = box.querySelector('#reader-page'), number = Number(input.value);
    if (!Number.isInteger(number) || number < 1 || number > pageCount) { input.reportValidity(); return; }
    goPage(number - 1); box.open = false;
  });
  box.querySelector('#reader-top').addEventListener('click', () => { stopAuto(); goPage(0); box.open = false; });
  const fullButtons = [box.querySelector('#reader-full'), dock.querySelector('[data-reader-full]')];
  const fullStatus = box.querySelector('.reader-full-status');
  const syncFull = () => { const active = !!document.fullscreenElement; fullButtons[0].textContent = active ? 'Exit fullscreen' : 'Fullscreen'; fullButtons[1].setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen'); };
  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else throw new Error('unavailable');
      fullStatus.textContent = ''; syncFull();
    } catch { box.open = true; fullStatus.textContent = 'Fullscreen is unavailable in this browser or device.'; }
  };
  fullButtons.forEach((button) => button.addEventListener('click', toggleFull));
  dock.querySelector('[data-reader-prev]').addEventListener('click', () => { stopAuto(); goPage(current - 1); });
  dock.querySelector('[data-reader-next]').addEventListener('click', () => { stopAuto(); goPage(current + 1); });
  autoButton.addEventListener('click', startAuto);
  dockCount.addEventListener('click', () => { box.open = true; box.querySelector('#reader-page').value = current + 1; box.querySelector('#reader-page').focus(); });
  box.querySelector('#reader-close').addEventListener('click', () => { box.open = false; box.querySelector('summary').focus(); });
  const onKey = (e) => {
    if (e.key === 'Escape' && box.open) { e.preventDefault(); e.stopImmediatePropagation(); box.open = false; box.querySelector('summary').focus(); return; }
    if (!sourceReader || mode() === 'vertical' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); goPage(current + ((e.key === 'ArrowRight') === (mode() === 'ltr') ? 1 : -1)); }
  };
  let endVisible = false;
  const checkComplete = () => {
    if (!options.onComplete || !sourceReader) return;
    const lastPage = wrappers().at(-1)?.querySelector('img.rpage');
    if (lastPage?.complete && lastPage.naturalWidth > 0 && ((mode() === 'vertical' && endVisible) || (mode() !== 'vertical' && current === pageCount - 1))) options.onComplete();
  };
  const onImageLoad = (event) => { if (event.target.matches?.('img.rpage')) checkComplete(); };
  reader.addEventListener('load', onImageLoad, true);
  const endObserver = sourceReader && options.onComplete ? new IntersectionObserver((entries) => { endVisible = entries.some((entry) => entry.isIntersecting); checkComplete(); }, { threshold: .1 }) : null;
  const end = reader.querySelector('.reader-end'); if (end && endObserver) endObserver.observe(end);
  const onPageTap = (event) => {
    if (!sourceReader || mode() === 'vertical' || !event.target.matches('.rpage:not(.failed)')) return;
    const x = event.clientX / window.innerWidth;
    if (x > .35 && x < .65) { reader.querySelector('.reader-bar')?.classList.toggle('hide'); return; }
    goPage(current + ((x >= .65) === (mode() === 'ltr') ? 1 : -1));
  };
  reader.addEventListener('click', onPageTap);
  const observer = new MutationObserver(() => { applyChoices(); onScroll(); if (mode() !== 'vertical') { stopAuto(); cancelNext(); } });
  observer.observe(reader, { attributes: true, attributeFilter: ['data-mode', 'data-fit'] });
  if (!sourceReader) observer.observe(reader.querySelector('.reader-view'), { childList: true });
  window.addEventListener('scroll', onScroll, { passive: true }); document.addEventListener('fullscreenchange', syncFull); document.addEventListener('keydown', onKey, true);
  if (sourceReader) { const saved = getSettings(); reader.dataset.mode = ['vertical', 'ltr', 'rtl'].includes(saved.readerMode) ? saved.readerMode : 'vertical'; reader.dataset.fit = ['width', 'height', 'original'].includes(saved.readerFit) ? saved.readerFit : 'width'; if (mode() !== 'vertical') goPage(0); }
  applyChoices(); updateCount();
  // If we arrived here from an auto-scroll chapter transition, keep scrolling the new chapter.
  if (resumeFor) {
    const pending = resumeFor; resumeFor = null;
    const target = pending.hash.startsWith('#') ? pending.hash : `#${pending.hash}`;
    if (pending.until > Date.now() && location.hash === target && mode() === 'vertical') {
      resumeTimer = setTimeout(() => { resumeTimer = 0; if (!running) startAuto(); }, 350);
    }
  }
  ctx.cleanup(() => { stopAuto(); cancelNext(); clearTimeout(resumeTimer); resumeTimer = 0; observer.disconnect(); endObserver?.disconnect(); reader.removeEventListener('load', onImageLoad, true); reader.removeEventListener('click', onPageTap); window.removeEventListener('scroll', onScroll); document.removeEventListener('fullscreenchange', syncFull); document.removeEventListener('keydown', onKey, true); box.remove(); dock.remove(); });
}
