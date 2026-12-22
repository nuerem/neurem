// Command-palette style search (Ctrl/Cmd+K or "/"). Searches anime (AniList), manga (MangaDex), jumps to trace.moe visual scene finder, or runs quick actions.

import { html, render, $, $$, debounce, hashQuery } from '../util.js';
import { icon } from './icons.js';
import { fromAnime, fromManga, toast, PLACEHOLDER } from './components.js';
import { searchMedia } from '../api/anilist.js';
import { listManga } from '../api/mangadex.js';
import { getSearches, pushSearch, clearSearches, getSettings, setSetting, getHistory, allEntries } from '../store.js';
import { go } from '../router.js';
import { openSceneSearch } from './sceneSearch.js';

let open = false;
let type = 'anime';
let results = [];
let sel = -1;
let seq = 0;
let actions = [];
let actionSel = -1;

const THEMES = ['dark', 'oled', 'light'];
const themeLabel = (t) => (t === 'oled' ? 'OLED' : `${t[0].toUpperCase()}${t.slice(1)}`);

export function setPaletteType(t) { type = t; }

export function openPalette(initialType) {
  if (open) return;
  if (initialType) type = initialType;
  open = true; sel = -1; results = []; actionSel = -1;
  document.body.classList.add('no-scroll');
  const root = $('#overlay-root');
  const el = document.createElement('div');
  el.className = 'scrim'; el.id = 'palette';
  el.innerHTML = html`<div class="modal palette" role="dialog" aria-modal="true" aria-label="Search">
    <div class="palette-top">${icon('search')}<input id="pal-input" type="search" autocomplete="off" spellcheck="false" placeholder="Search anime or manga…" aria-label="Search">
      <button type="button" class="btn sm ghost" id="pal-scene" title="Search by screenshot (trace.moe)">${icon('camera')} Scene</button>
      <div class="seg" id="pal-seg"><button data-t="anime">Anime</button><button data-t="manga">Manga</button></div></div>
    <div class="palette-list" id="pal-list"></div>
    <div class="pal-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> navigate · <span class="kbd">Enter</span> open · <span class="kbd">Esc</span> close</span><span>Full results: type then press Enter</span></div>
  </div>`.toString();
  root.appendChild(el);
  const input = $('#pal-input', el);
  const paint = () => {
    $$('#pal-seg button', el).forEach((b) => b.classList.toggle('on', b.dataset.t === type));
    input.placeholder = type === 'anime' ? 'Search anime…' : 'Search manga, manhwa, manhua…';
  };
  const list = $('#pal-list', el);

  const buildActions = () => {
    const items = [];
    const last = getHistory('anime')[0];
    if (last) {
      const ep = Math.max(1, Number(last.ep) || 1);
      items.push({ id: 'continue', icon: 'play', label: `Continue watching · ${last.title}`, sub: last.label || `Episode ${ep}`, href: `#/watch/${last.id}/${ep}` });
    }
    const entries = allEntries('anime');
    if (entries.length) {
      items.push({
        id: 'random', icon: 'shuffle', label: 'Surprise me · random pick from My List', sub: 'Opens a random saved anime at your next episode',
        run: () => {
          const pick = entries[Math.floor(Math.random() * entries.length)];
          const ep = Math.min(Math.max(1, Number(pick.progress) || 1), Number(pick.total) || 1e6);
          go(`/watch/${pick.id}/${ep}`);
        },
      });
    }
    const current = getSettings().theme;
    const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length] || 'dark';
    items.push({
      id: 'theme', icon: current === 'light' ? 'moon' : 'sparkles', label: `Switch theme to ${themeLabel(next)}`, sub: `Cycles dark → OLED → light (now ${themeLabel(current)})`,
      run: () => { setSetting('theme', next); toast(`Theme: ${themeLabel(next)}`); },
    });
    items.push({ id: 'shortcuts', icon: 'keyboard', label: 'Keyboard shortcuts', sub: 'Every shortcut for watching, reading and searching', run: () => document.dispatchEvent(new CustomEvent('nx:shortcuts')) });
    const install = window.__deferredInstall;
    if (install?.prompt) {
      items.push({
        id: 'install', icon: 'download', label: 'Install Neurem app', sub: 'Add to your home screen for a full-screen, offline-ready shell',
        run: () => { try { const p = install.prompt(); p?.catch?.(() => {}); } catch { /* prompt already used or unavailable */ } },
      });
    }
    return items;
  };
  const drawIdle = () => {
    const recent = getSearches();
    actions = buildActions(); actionSel = -1;
    render(list, html`<div class="pal-quick-head">QUICK ACTIONS</div>
      <div class="pal-quick">${actions.map((a, i) => a.href
        ? html`<a class="pal-act ${i === actionSel ? 'sel' : ''}" href="${a.href}" data-act-i="${i}">${icon(a.icon)}<span><b>${a.label}</b><small>${a.sub}</small></span>${icon('arrowR')}</a>`
        : html`<button type="button" class="pal-act ${i === actionSel ? 'sel' : ''}" data-act="${i}">${icon(a.icon)}<span><b>${a.label}</b><small>${a.sub}</small></span>${icon('arrowR')}</button>`)}</div>
      ${recent.length ? html`<div class="popover-head muted" style="padding:6px 10px;font-size:12px;display:flex;justify-content:space-between"><span>RECENT</span><button data-clear style="color:var(--muted)">Clear</button></div>
      ${recent.map((r) => html`<div class="pal-item" data-q="${r}">${icon('clock')}<div class="t">${r}</div></div>`)}`
      : html`<div class="empty" style="padding:22px 10px"><p>Type to search. Try “Frieren”, “One Piece” or “Solo Leveling” — or tap <b>Scene</b> to match a screenshot.</p></div>`}`);
  };
  const paintActionSel = () => {
    $$('.pal-act', list).forEach((node, i) => node.classList.toggle('sel', i === actionSel));
    if (actionSel >= 0) $(`.pal-act[data-act-i="${actionSel}"], .pal-act[data-act="${actionSel}"]`, list)?.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    if (!results.length) return;
    render(list, results.map((r, i) => html`<a class="pal-item ${i === sel ? 'sel' : ''}" href="${r.href}" data-i="${i}">
      <img src="${r.cover || PLACEHOLDER}" alt="" referrerpolicy="no-referrer"><div><div class="t">${r.title}</div><div class="s">${r.sub}</div></div></a>`));
  };
  const run = debounce(async () => {
    const q = input.value.trim();
    const my = seq;
    if (q.length < 2) { results = []; drawIdle(); return; }
    render(list, html`<div class="center-load" style="padding:30px"><div class="spinner"></div></div>`);
    try {
      let items;
      if (type === 'anime') items = (await searchMedia({ q, perPage: 7 })).items.map(fromAnime);
      else items = (await listManga({ q, limit: 7, order: { relevance: 'desc' }, lang: getSettings().mangaLang })).items.map(fromManga);
      if (my !== seq) return;
      results = items; sel = -1;
      if (!items.length) render(list, html`<div class="empty" style="padding:34px 10px"><p>No ${type} found for “${q}”. Press Enter to search everywhere.</p></div>`);
      else draw();
    } catch (e) {
      if (my === seq) render(list, type === 'manga' ? html`<div class="empty" style="padding:30px 10px"><p>MangaDex is unavailable. Try another source.</p><a class="btn" href="#/manga?q=${encodeURIComponent(q)}">Search manga sources</a><a class="btn" href="#/manga">Manga sources</a></div>` : html`<div class="empty" style="padding:30px 10px"><p>${e.message}</p></div>`);
    }
  }, 280);

  const schedule = () => {
    ++seq; results = []; sel = -1; run.cancel();
    if (input.value.trim().length < 2) { actions = []; actionSel = -1; drawIdle(); }
    else { actions = []; actionSel = -1; render(list, html`<div class="center-load" style="padding:30px"><div class="spinner"></div></div>`); run(); }
  };

  const close = () => {
    ++seq; run.cancel(); open = false; el.remove(); document.body.classList.remove('no-scroll');
    document.removeEventListener('keydown', onKey, true);
  };
  const idle = () => !results.length && !input.value.trim();
  const runAction = (i) => {
    const action = actions[i];
    if (!action) return;
    close();
    if (action.href) go(action.href.slice(1));
    else action.run?.();
  };
  const submit = () => {
    const q = input.value.trim();
    if (!q && actionSel >= 0 && actions[actionSel]) { runAction(actionSel); return; }
    if (sel >= 0 && results[sel]) { pushSearch(q); close(); go(results[sel].href.slice(1)); return; }
    if (q) { pushSearch(q); close(); go(`/search${hashQuery({ type, q })}`); }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' && idle() && actions.length) { e.preventDefault(); actionSel = (actionSel + 1) % actions.length; paintActionSel(); }
    else if (e.key === 'ArrowUp' && idle() && actions.length) { e.preventDefault(); actionSel = (actionSel - 1 + actions.length) % actions.length; paintActionSel(); }
    else if (e.key === 'ArrowDown' && results.length) { e.preventDefault(); sel = (sel + 1) % results.length; draw(); $('.pal-item.sel', el)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp' && results.length) { e.preventDefault(); sel = (sel - 1 + results.length) % results.length; draw(); $('.pal-item.sel', el)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Tab' && e.shiftKey === false && document.activeElement === input) { e.preventDefault(); type = type === 'anime' ? 'manga' : 'anime'; paint(); schedule(); }
  };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  el.addEventListener('click', (e) => {
    if (e.target.closest('#pal-scene')) { close(); openSceneSearch(); return; }
    const seg = e.target.closest('#pal-seg button');
    if (seg) { type = seg.dataset.t; paint(); schedule(); input.focus(); return; }
    if (e.target.closest('[data-clear]')) { clearSearches(); drawIdle(); return; }
    const act = e.target.closest('[data-act]');
    if (act) { runAction(Number(act.dataset.act)); return; }
    const rec = e.target.closest('[data-q]');
    if (rec) { input.value = rec.dataset.q; schedule(); input.focus(); return; }
    if (e.target.closest('a[href^="#/"]')) { if (input.value.trim()) pushSearch(input.value); close(); }
  });
  input.addEventListener('input', schedule);
  paint(); drawIdle(); input.focus();
}
