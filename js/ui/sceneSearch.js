// Visual anime scene finder powered by soruly/trace.moe (open-source GitHub project).
import { html, render, $, fmtClock } from '../util.js';
import { icon } from './icons.js';
import { traceMoeSearch } from '../api/companion.js';
import { getSettings } from '../store.js';

let isOpen = false;

export function openSceneSearch() {
  if (isOpen) return;
  isOpen = true;
  document.body.classList.add('no-scroll');
  const el = document.createElement('div');
  el.className = 'scrim';
  el.id = 'scene-search';
  el.innerHTML = html`<div class="modal scene-modal" role="dialog" aria-modal="true" aria-label="Find anime by scene">
    <div class="modal-head">
      <h3>Find anime by screenshot</h3>
      <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
    </div>
    <div class="modal-body scene-body">
      <p class="muted">Upload an anime screenshot or paste an image URL — powered by the open-source <a href="https://github.com/soruly/trace.moe" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">trace.moe</a> visual matcher.</p>
      <form id="scene-form" class="scene-form">
        <label class="scene-drop" id="scene-drop">
          <input type="file" id="scene-file" accept="image/*" hidden>
          ${icon('camera')}
          <div><b>Drop a screenshot or tap to choose an image</b><small>PNG, JPG or WebP up to 25 MB</small></div>
        </label>
        <div class="scene-url-row">
          <input class="input" id="scene-url" type="url" placeholder="Or paste an HTTPS image URL…">
          <button class="btn primary" type="submit">${icon('search')} Match scene</button>
        </div>
      </form>
      <div id="scene-results" aria-live="polite"></div>
    </div>
  </div>`.toString();

  $('#overlay-root').appendChild(el);
  let controller = null;

  const close = () => {
    controller?.abort();
    isOpen = false;
    el.remove();
    document.body.classList.remove('no-scroll');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-close]')) close(); });

  const resultsBox = $('#scene-results', el);
  const runSearch = async (input) => {
    controller?.abort();
    controller = new AbortController();
    render(resultsBox, html`<div class="center-load" style="padding:36px 0"><div class="spinner"></div></div>`);
    try {
      const allowAdult = getSettings().adultManga === true;
      const raw = await traceMoeSearch(input, controller.signal);
      const list = raw.filter((r) => allowAdult || !r.isAdult);
      if (!list.length) {
        render(resultsBox, html`<div class="empty" style="padding:28px 10px"><h3>No matching scene found</h3><p>Try a clearer 16:9 anime frame without black bars or text overlays.</p></div>`);
        return;
      }
      render(resultsBox, html`<div class="scene-grid">${list.map((m) => html`<article class="scene-hit glass">
        <div class="scene-media">
          ${m.video ? html`<video src="${m.video}" poster="${m.image}" autoplay muted loop playsinline></video>` : html`<img src="${m.image}" alt="" referrerpolicy="no-referrer">`}
          <span class="badge accent">${m.similarity}% match</span>
        </div>
        <div class="scene-info">
          <b class="clamp-2">${m.title}</b>
          <small class="muted">Episode ${m.episode} · at ${fmtClock(m.from)}</small>
          <div class="row" style="margin-top:8px">
            <a class="btn sm primary" href="#/watch/${m.anilistId}/${m.episode}" data-nav-hit>${icon('play')} Watch EP ${m.episode}</a>
            <a class="btn sm ghost" href="#/anime/${m.anilistId}" data-nav-hit>Details</a>
          </div>
        </div>
      </article>`)}</div>`);
    } catch (err) {
      if (err.name === 'AbortError') return;
      render(resultsBox, html`<div class="notice warn" role="alert">${icon('alert')}<div>${err.message || 'Scene search failed.'}</div></div>`);
    }
  };

  $('#scene-form', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#scene-url', el).value.trim();
    if (url) runSearch({ url });
  });
  $('#scene-file', el).addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) runSearch({ file });
  });
  const drop = $('#scene-drop', el);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const file = e.dataTransfer?.files?.[0];
    if (file) runSearch({ file });
  });
  resultsBox.addEventListener('click', (e) => {
    if (e.target.closest('[data-nav-hit]')) close();
  });
}
