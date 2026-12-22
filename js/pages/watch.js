// Pro Watch Room — episode players, GitHub open-source streaming integrations, AniZip enrichment, AniSkip OP/ED, Theater mode & ambient glow.

import { html, raw, render, $, $$, on, esc, safeUrl, clamp, titleCase, copyText, fmtLocalDateTime, localTimeZone, debounce } from '../util.js';
import { PROVIDER_ENDPOINTS } from '../config.js';
import { icon } from '../ui/icons.js';
import { mediaDetail } from '../api/anilist.js';
import { anizipMappings, aniskipTimes } from '../api/companion.js';
import {
  instantEmbed, aniweebEmbed, anipmEmbed, vidlinkEmbed, babastreamEmbed, strmEmbed, EXTRA_PLAYERS, extraEmbed,
  strmHostEvent, strmConnectMessage, STRM_ORIGIN, STRM_TRACKS,
  withAutoplay, instantDirect, fouranimoDirect, baseUrl, animeggSearch, animeggEpisodes, animeggWatch,
  animeheavenSearch, animeheavenEpisodes, animeheavenWatch, anizoneSearch, anizoneEpisodes, anizoneWatch,
  senshiWatch, anipubSearch, anipubPlayer, anipubSource,
} from '../api/community.js';
import { kitsuneEpisodes, kitsuneChoices, kitsuneWatch, kitsuneStreams, kitsuneProxy, anivexaEpisodes, anivexaChoices, anivexaWatch, anivexaStreams } from '../api/kitsune.js';
import { hianimeSearch, hianimeEpisodes, hianimeServers, hianimeSources } from '../api/hianime.js';
import { searchOpenVideo, itemFiles, archiveUrl } from '../api/archive.js';
import { createPlayer } from '../player.js';
import { fromAnime, toast, errorBox, PLACEHOLDER } from '../ui/components.js';
import { episodeCount, episodeLinkMap } from '../sources.js';
import { getSettings, setSetting, getMarks, toggleMark, getEntry, saveEntry, pushHistory, getPos, setPos, getNote, setNote, subscribe } from '../store.js';
import { go } from '../router.js';
import { mountSeasonPicker } from '../ui/seasons.js';
import { freeStreamChips } from '../ui/freeStreams.js';
import { revealInTrack, attachSlider, syncSlider as resyncSlider } from '../ui/scrollRail.js';

const ACCENT_HEX = {
  violet: '8b5cf6', rose: 'f43f5e', cyan: '06b6d4', lime: '84cc16',
  amber: 'f59e0b', sky: '3b82f6', emerald: '10b981', crimson: 'e11d48',
};

export default async function watch(ctx) {
  const id = ctx.params.id;
  ctx.render(html`<div class="container page"><div class="watch"><div><div class="stage skel"></div></div><div class="skel" style="height:420px"></div></div></div>`);
  let m;
  try { m = await mediaDetail(id); } catch (e) { ctx.render(html`<div class="container page">${errorBox(e)}</div>`); return; }
  if (!ctx.alive()) return;
  if (m.isAdult && getSettings().adultManga !== true) { go('/'); return; }

  const item = fromAnime(m);
  const count = episodeCount(m);
  if (!count) { ctx.setTitle(item.title); ctx.render(html`<div class="container page"><div class="empty"><h3>No aired episodes listed yet</h3><p>${m.nextAiringEpisode ? `Episode ${m.nextAiringEpisode.episode} is scheduled for ${fmtLocalDateTime(m.nextAiringEpisode.airingAt)} (${localTimeZone()}).` : 'AniList has not reported an aired episode yet.'} Provider availability may differ.</p><a class="btn" href="#/anime/${id}">Back to title</a></div></div>`); return; }
  const ep = clamp(parseInt(ctx.params.ep, 10) || 1, 1, count);
  if (String(ep) !== ctx.params.ep) { go(`/watch/${id}/${ep}`, { replace: true }); return; }
  const epLinks = episodeLinkMap(m);
  const epInfo = epLinks.get(ep);
  const isMovie = m.format === 'MOVIE';
  const epLabel = isMovie ? 'Full feature' : `Episode ${ep}`;
  ctx.setTitle(`${item.title} — ${epLabel}`);

  pushHistory({ type: 'anime', id, contentRating: m.isAdult ? 'pornographic' : 'safe', title: item.title, cover: item.cover, ep, label: isMovie ? 'Movie' : `EP ${ep}` });
  const e0 = getEntry('anime', id);
  if (e0 && e0.status === 'planning') saveEntry('anime', id, { status: 'current' });

  const posKey = `a:${id}:${ep}`;
  let resolvedMalId = Number(m.idMal) || null;
  let aniskip = { op: null, ed: null };

  const normalTabs = [
    ...(count > 0 ? [{ id: 'instant', kind: 'instant', label: 'Instant play', note: 'MegaPlay direct/embed' }] : []),
    ...(count > 0 ? ['supaplay', 'megavid'].map((pid) => ({ id: pid, kind: 'extra', label: EXTRA_PLAYERS[pid].label, note: 'Third-party episode player' })) : []),
    ...(count > 0 ? [{ id: 'aniweeb', kind: 'aniweeb', label: 'Aniweeb', note: 'Alternate episode player' }] : []),
    // Newly integrated GitHub open-source streaming sources
    ...(count > 0 ? [{ id: 'vidlink', kind: 'vidlink', label: 'VidLink', note: 'MAL-keyed player (Sub, Dub & Hindi)' }] : []),
    ...(count > 0 ? [{ id: 'strm', kind: 'strm', label: 'Strm.cx', note: 'AniList player with sub, hardsub, softsub & dub tracks' }] : []),
    ...(count > 0 ? [{ id: 'fouranimo', kind: 'fouranimo', label: EXTRA_PLAYERS.fouranimo.label, note: 'NovusCloud / 4Animo player' }] : []),
    ...(count > 0 ? [{ id: 'vidnest_pahe', kind: 'extra', label: EXTRA_PLAYERS.vidnest_pahe.label, note: 'AnimePahe route via VidNest' }] : []),
    ...(count > 0 ? [{ id: 'anilink', kind: 'extra', label: EXTRA_PLAYERS.anilink.label, note: 'AniLink episode player' }] : []),
    ...(count > 0 ? [{ id: 'anipm', kind: 'anipm', label: 'Ani.pm', note: 'AniList player with hardsub toggle' }] : []),
    ...(count > 0 ? [{ id: 'babastream', kind: 'babastream', label: 'BabaStream', note: 'MAL-keyed MP4 stream player' }] : []),
    ...(count > 0 ? Object.entries(EXTRA_PLAYERS).filter(([pid]) => !['supaplay', 'megavid', 'fouranimo', 'vidnest_pahe', 'anilink'].includes(pid)).map(([pid, p]) => ({ id: pid, kind: 'extra', label: p.label, note: 'Third-party episode player' })) : []),
    ...(PROVIDER_ENDPOINTS.anivexaApi ? [{ id: 'anivexa', kind: 'anivexa', label: 'Anivexa', note: '14-provider aggregator API' }] : []),
    ...(PROVIDER_ENDPOINTS.hianimeApi ? [{ id: 'hianime', kind: 'hianime', label: 'HiAnime', note: 'HiAnime REST provider' }] : []),
    ...(PROVIDER_ENDPOINTS.kitsuneApi ? [{ id: 'mkissa', kind: 'kitsune', label: 'MKissa', note: 'MKissa anime' }, { id: 'kitsune', kind: 'kitsune', label: 'More servers', note: 'Additional provider mirrors' }] : []),
    ...(PROVIDER_ENDPOINTS.streamWorker ? [
      { id: 'senshi', kind: 'senshi', label: 'Senshi', note: 'Kitsune-derived mirrors' },
      { id: 'animegg', kind: 'animegg', label: 'AnimeGG', note: 'Kitsune-derived provider' },
      { id: 'animeheaven', kind: 'animeheaven', label: 'AnimeHeaven', note: 'Direct MP4 worker extractor' },
      { id: 'anizone', kind: 'anizone', label: 'AniZone', note: 'HLS + multi-sub worker extractor' },
    ] : []),
    ...(PROVIDER_ENDPOINTS.aniPub ? [{ id: 'anipub', kind: 'anipub', label: 'AniPub', note: 'AniPub episode source' }] : []),
    { id: 'library', kind: 'library', label: 'Free library', note: 'Public-domain & Creative Commons (Internet Archive)' },
  ];
  const adultTabs = [
    { id: 'megavid', kind: 'extra', label: 'MegaVid · experimental', note: 'Adult playback is not verified for this title' },
    { id: 'supaplay', kind: 'extra', label: 'SupaPlay · experimental', note: 'Adult playback is not verified' },
    { id: 'instant', kind: 'instant', label: 'MegaPlay · experimental', note: 'Adult playback is not verified' },
    { id: 'aniweeb', kind: 'aniweeb', label: 'Aniweeb · experimental', note: 'Adult playback is not verified' },
    { id: 'aniembed', kind: 'extra', label: 'AniEmbed · experimental', note: 'Adult playback is not verified' },
    { id: 'shonen', kind: 'extra', label: 'Shonen · experimental', note: 'Adult playback is not verified' },
  ];
  const tabs = m.isAdult ? adultTabs : normalTabs;
  const defaultTab = m.isAdult ? tabs[0] : tabs.find((s) => s.id === 'instant') || tabs.find((s) => s.id === 'library');
  let active = tabs.find((t) => t.id === ctx.query.src) || defaultTab;
  let player = null;
  let theater = getSettings().theaterMode === true;
  let stageGen = 0;
  let strmPort = null;
  const closeStrmBridge = () => { try { strmPort?.close(); } catch { /* already closed */ } strmPort = null; };
  ctx.cleanup(closeStrmBridge);
  const killPlayer = () => { stageGen++; player?.destroy(); player = null; closeStrmBridge(); };
  ctx.cleanup(killPlayer);

  /* ---------- source health: failed-tab memory, timed failover & strm.cx port ---------- */
  const FAILOVER_KINDS = new Set(['instant', 'aniweeb', 'vidlink', 'fouranimo', 'anipm', 'babastream', 'extra', 'strm']);
  const failedTabs = new Set();
  let autoFallback = null; // { timer, tick, nextId, label, reason }
  const cancelAutoFallback = () => {
    clearTimeout(autoFallback?.timer); clearInterval(autoFallback?.tick);
    autoFallback = null;
  };
  ctx.cleanup(cancelAutoFallback);

  const glowColor = item.color || '#8b5cf6';

  /* ---------- static shell ---------- */
  ctx.render(html`<div class="container page watch-page ${theater ? 'watch-theater' : ''}" style="--watch-glow:${glowColor}">
    <div class="watch-head">
      <a class="btn sm ghost" href="#/anime/${id}">${icon('chevL')} ${item.title}</a>
      <div class="spacer"></div>
      <button class="btn sm ghost" id="theater-toggle" aria-pressed="${theater}" title="Toggle theater mode (T)">${icon('theater')} <span>Theater</span></button>
      <button class="btn sm ghost" id="copy-episode">${icon('link')} Copy episode link</button>
      <button class="btn sm ghost" data-action="shortcuts">${icon('keyboard')} Shortcuts</button>
    </div>
    <div class="watch">
      <div class="watch-main">
        <div id="player-notice"></div>
        <div class="stage-wrap"><div class="stage" id="stage"></div></div>
        ${m.isAdult ? html`<div class="notice adult-player-notice" role="status"><b>18+ in-page servers</b> · Playback and episode matching are not verified for this title. Try another server if one fails; video and ads come from third parties.</div>` : ''}
        <div class="server-slider" id="server-slider">
          <button class="rail-btn server-prev" type="button" data-servers="-1" aria-label="Previous servers" aria-controls="tabs">${icon('chevL')}</button>
          <div class="source-tabs tabs-scroll" id="tabs" role="tablist" aria-label="${m.isAdult ? 'Adult episode servers' : 'Episode servers'}"></div>
          <button class="rail-btn server-next" type="button" data-servers="1" aria-label="More servers" aria-controls="tabs">${icon('chevR')}</button>
        </div>
        ${count > 1 ? html`<div class="episode-strip" id="episode-strip">
          <button class="rail-btn strip-prev" type="button" data-epdir="-1" aria-label="Earlier episodes" aria-controls="episode-track">${icon('chevL')}</button>
          <div class="ep-strip-track" id="episode-track" tabindex="-1" aria-label="Episodes">
            ${Array.from({ length: Math.min(count, 1000) }, (_, i) => {
              const n = i + 1;
              return html`<a class="ep-chip ${n === ep ? 'current' : ''}" href="#/watch/${id}/${n}" data-epstrip="${n}" ${n === ep ? raw('aria-current="page"') : raw('aria-current="false"')} aria-label="Episode ${n}${epLinks.get(n)?.name ? `: ${epLinks.get(n).name}` : ''}" title="${epLinks.get(n)?.name || `Episode ${n}`}"><span>${n}</span></a>`;
            })}
          </div>
          <button class="rail-btn strip-next" type="button" data-epdir="1" aria-label="Later episodes" aria-controls="episode-track">${icon('chevR')}</button>
        </div>` : ''}
        <div class="watch-bar">
          <div class="watch-title"><h1>${item.title}</h1><div class="muted" id="watch-ep-sub">${epLabel}${epInfo?.name ? ` — ${epInfo.name}` : ''}</div></div>
          <div class="row">
            <a class="btn sm ${ep > 1 ? '' : 'disabled'}" href="#/watch/${id}/${ep - 1}" id="prev">${icon('skipP')} Prev</a>
            <button class="btn sm" id="markbtn">${icon('check')} <span>Mark watched</span></button>
            <a class="btn sm primary ${ep < count ? '' : 'disabled'}" href="#/watch/${id}/${ep + 1}" id="next">Next ${icon('skipN')}</a>
          </div>
        </div>
        <div id="panel"></div>
        <div id="ep-overview"></div>
        <details class="watch-notes glass" id="watch-notes">
          <summary>${icon('file')} Episode ${ep} notes &amp; subtitle look <span class="muted" id="aniskip-pill"></span></summary>
          <div class="watch-notes-body">
            <div class="sub-style-bar">
              <div><b>Caption size</b><div class="seg" role="group" aria-label="Caption size">${[['small', 'S'], ['normal', 'M'], ['large', 'L'], ['cinema', 'XL']].map(([v, l]) => html`<button type="button" data-capsize="${v}" class="${getSettings().captionSize === v ? 'on' : ''}">${l}</button>`)}</div></div>
              <div><b>Caption backdrop</b><div class="seg" role="group" aria-label="Caption backdrop">${[['soft', 'Soft'], ['solid', 'Solid'], ['clear', 'Clear']].map(([v, l]) => html`<button type="button" data-capbg="${v}" class="${getSettings().captionBg === v ? 'on' : ''}">${l}</button>`)}</div></div>
            </div>
            <label class="field">Personal episode note (saved locally)<textarea class="textarea" id="ep-note-input" placeholder="Write a timestamp reminder, reaction, or watch note for Episode ${ep}…">${getNote(id, ep)}</textarea></label>
          </div>
        </details>
        <details class="tv-playback-help" id="tv-playback-help"><summary>TV playback help</summary><p>Use the remote to focus the player, then press OK or Play. If you see subtitles but no picture, try another server or a lower quality inside its player. Older TVs may not support the stream’s video format. Embedded players are controlled by their providers, so TV playback cannot be guaranteed.</p><p>For the built-in player, focus the video and press OK to play or pause; left and right seek. With native TV controls, press Back to return to app controls. TV mode is available in Settings.</p><div id="tv-playback-capabilities"></div></details>
        ${ep < count ? html`<div class="up-next" id="up-next">
          <span class="up-next-label">${icon('skipN')} Up next</span>
          <a class="up-next-card" href="#/watch/${id}/${ep + 1}">
            <span class="up-next-thumb"><img loading="lazy" referrerpolicy="no-referrer" src="${epLinks.get(ep + 1)?.thumbnail || item.banner || item.cover || PLACEHOLDER}" alt=""><i>${icon('play')}</i></span>
            <span class="up-next-copy"><b>Episode ${ep + 1}</b><small>${epLinks.get(ep + 1)?.name || item.title}</small></span>
          </a>
          <a class="btn sm primary" href="#/watch/${id}/${ep + 1}">Play ${icon('chevR')}</a>
        </div>` : ''}
        <label class="row switch-row"><span class="switch"><input type="checkbox" id="autonext" ${getSettings().autoNext ? 'checked' : ''}><i></i></span><span>Auto-play the next episode when a video finishes</span></label>
        ${!m.isAdult ? html`<div class="watch-free glass">
          <div><b>${icon('gift')} Can’t find this episode here?</b><p class="muted">These official services stream anime free (with ads, a library card or an official upload). Region limits apply.</p></div>
          ${freeStreamChips(item.title, 6)}
          <a class="btn sm ghost watch-free-all" href="#/free?q=${encodeURIComponent(item.title)}">${icon('gift')} All free sources</a>
        </div>` : ''}
      </div>
      <aside class="watch-side glass">
        <div id="watch-seasons"></div>
        ${m.nextAiringEpisode ? html`<p class="watch-airing">Episode ${m.nextAiringEpisode.episode} airs <time datetime="${new Date(m.nextAiringEpisode.airingAt * 1000).toISOString()}">${fmtLocalDateTime(m.nextAiringEpisode.airingAt)}</time> (${localTimeZone()}). Provider release may differ.</p>` : ''}
        <div class="side-head"><b>${isMovie ? 'Movie' : 'Aired episodes'}</b><span class="muted" id="seen-count"></span></div><p class="watch-airing">Airing data is from AniList; a provider may not have every episode.</p>
        ${count > 1 ? html`<div class="episode-filter"><label class="sr-only" for="episode-search">Filter episodes</label><input class="input" id="episode-search" type="search" placeholder="Find episode or title…" autocomplete="off"><span id="episode-results" class="muted" aria-live="polite"></span></div>` : ''}
        <div class="ep-list" id="eplist">${Array.from({ length: Math.min(count, 1000) }, (_, i) => html`<a class="ep-row" href="#/watch/${id}/${i + 1}" data-ep="${i + 1}"><span class="n">${i + 1}</span><span class="t">${epLinks.get(i + 1)?.name || (isMovie ? 'Full feature' : `Episode ${i + 1}`)}</span><span class="ck"></span></a>`)}</div>
      </aside>
    </div>
  </div>`);

  const watchPageEl = $('.watch-page', ctx.el);
  const toggleTheater = () => {
    theater = !theater;
    setSetting('theaterMode', theater);
    watchPageEl.classList.toggle('watch-theater', theater);
    $('#theater-toggle', ctx.el)?.setAttribute('aria-pressed', String(theater));
    ctx.el.querySelector('.vp [data-c="theater"]')?.setAttribute('aria-pressed', String(theater));
    return theater;
  };
  $('#theater-toggle', ctx.el)?.addEventListener('click', toggleTheater);

  // Caption customizer & local notes
  on(ctx.el, 'click', '[data-capsize]', (_, btn) => {
    setSetting('captionSize', btn.dataset.capsize);
    $$('[data-capsize]', ctx.el).forEach((b) => b.classList.toggle('on', b === btn));
  });
  on(ctx.el, 'click', '[data-capbg]', (_, btn) => {
    setSetting('captionBg', btn.dataset.capbg);
    $$('[data-capbg]', ctx.el).forEach((b) => b.classList.toggle('on', b === btn));
  });
  const saveNote = debounce((val) => setNote(id, ep, val), 300);
  $('#ep-note-input', ctx.el)?.addEventListener('input', (e) => saveNote(e.target.value));

  mountSeasonPicker(ctx, m, '#watch-seasons', true);
  const stage = $('#stage'), panel = $('#panel'), playerNotice = $('#player-notice');
  const tvCapabilities = $('#tv-playback-capabilities');
  const tvHelp = $('#tv-playback-help');
  tvHelp.addEventListener('toggle', () => {
    if (!tvHelp.open || tvCapabilities.textContent) return;
    const video = document.createElement('video');
    const capability = (type) => { try { return video.canPlayType(type) || 'not reported'; } catch { return 'not reported'; } };
    render(tvCapabilities, html`<p>Browser reports: H.264 ${capability('video/mp4; codecs="avc1.42E01E"')}, HLS ${capability('application/vnd.apple.mpegurl')}, Media Source ${typeof window.MediaSource !== 'undefined' ? 'available' : 'not available'}. This does not test a particular stream or guarantee playback.</p>`);
  });

  const paintEpisodes = () => {
    const marks = getMarks('anime', id);
    $$('.ep-row').forEach((r) => {
      const n = Number(r.dataset.ep);
      r.classList.toggle('current', n === ep);
      r.classList.toggle('seen', marks.has(n));
      r.querySelector('.ck').innerHTML = marks.has(n) ? icon('check').toString() : '';
    });
    $('#seen-count').textContent = `${marks.size}/${count}`;
    const b = $('#markbtn');
    const seen = marks.has(ep);
    b.classList.toggle('on', seen);
    b.querySelector('span').textContent = seen ? 'Watched' : 'Mark watched';
  };
  paintEpisodes();
  $('#eplist .current')?.scrollIntoView({ block: 'center' });

  const paintTabs = () => {
    render($('#tabs'), tabs.map((t) => {
      const failed = failedTabs.has(t.id);
      return html`<button role="tab" aria-selected="${t.id === active.id ? 'true' : 'false'}" tabindex="${t.id === active.id ? '0' : '-1'}" class="chip ${t.id === active.id ? 'active' : ''} ${failed ? 'failed' : ''}" data-src="${t.id}" title="${failed ? `${t.note || t.label} · failed earlier` : (t.note || '')}">${icon(failed ? 'alert' : 'film')} ${t.label}</button>`;
    }));
    requestAnimationFrame(() => { syncSlider(); revealInTrack($('#tabs'), $(`[data-src="${active.id}"]`, ctx.el)); });
  };

  const serverTrack = $('#tabs');
  attachSlider(serverTrack, $('#server-slider [data-servers="-1"]'), $('#server-slider [data-servers="1"]'));
  const stripTrack = $('#episode-track');
  if (stripTrack) attachSlider(stripTrack, $('#episode-strip [data-epdir="-1"]'), $('#episode-strip [data-epdir="1"]'));
  const syncSlider = () => resyncSlider(serverTrack);
  const syncStrip = () => resyncSlider(stripTrack);
  window.addEventListener('resize', () => { syncSlider(); syncStrip(); }, { passive: true });
  ctx.cleanup(() => { serverTrack.dispatchEvent(new Event('nx:dispose-slider')); stripTrack?.dispatchEvent(new Event('nx:dispose-slider')); });
  revealInTrack(stripTrack, stripTrack?.querySelector('.current'));

  /* ---------- Non-blocking AniZip & AniSkip enrichment ---------- */
  const companionController = new AbortController();
  ctx.cleanup(() => companionController.abort());
  (async () => {
    const az = await anizipMappings(id, companionController.signal);
    if (!ctx.alive() || !az) return;
    if (!resolvedMalId && az.mappings?.malId) resolvedMalId = az.mappings.malId;
    if (az.episodes.size) {
      const curMeta = az.episodes.get(ep);
      if (curMeta?.name && !epInfo?.name) {
        const sub = $('#watch-ep-sub', ctx.el);
        if (sub) sub.textContent = `${epLabel} — ${curMeta.name}`;
      }
      if (curMeta?.overview) {
        render($('#ep-overview', ctx.el), html`<div class="ep-meta-card glass"><div class="ep-meta-head"><b>${curMeta.name || epLabel}</b><span class="muted">${[curMeta.runtime ? `${curMeta.runtime} min` : '', curMeta.airDate, curMeta.rating ? `★ ${curMeta.rating}` : ''].filter(Boolean).join(' · ')}</span></div><p class="muted">${curMeta.overview}</p></div>`);
      }
      $$('.ep-row', ctx.el).forEach((row) => {
        const n = Number(row.dataset.ep);
        const info = az.episodes.get(n);
        if (info?.name && !epLinks.get(n)?.name) row.querySelector('.t').textContent = info.name;
      });
      const nextMeta = az.episodes.get(ep + 1);
      if (nextMeta && $('#up-next', ctx.el)) {
        const img = $('#up-next .up-next-thumb img', ctx.el);
        const copy = $('#up-next .up-next-copy small', ctx.el);
        if (img && nextMeta.thumbnail && !epLinks.get(ep + 1)?.thumbnail) img.src = nextMeta.thumbnail;
        if (copy && nextMeta.name && !epLinks.get(ep + 1)?.name) copy.textContent = nextMeta.name;
      }
    }
    if (resolvedMalId && getSettings().aniskipEnabled !== false && !m.isAdult) {
      aniskip = await aniskipTimes(resolvedMalId, ep, companionController.signal);
      if (!ctx.alive()) return;
      const parts = [];
      if (aniskip.op) parts.push('OP');
      if (aniskip.ed) parts.push('ED');
      const pill = $('#aniskip-pill', ctx.el);
      if (pill && parts.length) pill.textContent = `· AniSkip ${parts.join('/')} ready`;
    }
  })();

  /* ---------- progress / completion ---------- */
  const markWatched = (force) => {
    const now = toggleMark('anime', id, ep, force);
    if (now) {
      const e = getEntry('anime', id);
      if (!e || ep > (e.progress || 0)) saveEntry('anime', id, { progress: ep, status: e?.status === 'completed' ? 'completed' : 'current' }, { title: item.title, cover: item.cover, total: m.episodes, format: m.format, genres: item.genres, contentRating: item.contentRating });
      toast(`Episode ${ep} marked as watched`);
    }
    return now;
  };
  const sourceQuery = () => (m.isAdult && active.id === 'instant') || active.id !== defaultTab.id ? `?src=${active.id}` : '';
  const goNext = () => { if (ep < count) go(`/watch/${id}/${ep + 1}${sourceQuery()}`); };
  const defaultIntro = isMovie ? 0 : (Number(getSettings().introLength) || 90);

  let nextTimer = null, nextTick = null;
  const cancelNext = () => {
    clearTimeout(nextTimer); clearInterval(nextTick); nextTimer = nextTick = null;
    const el = $('#next-countdown'); if (el) el.remove();
  };
  ctx.cleanup(cancelNext);
  const startNextCountdown = (seconds = 5) => {
    if (!getSettings().autoNext || ep >= count) return;
    cancelNext();
    let left = Math.max(2, Math.round(seconds));
    const el = document.createElement('div');
    el.className = 'next-countdown glass';
    el.id = 'next-countdown';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const paintCountdown = () => {
      el.innerHTML = `<div class="next-count-copy"><b>${icon('skipN')} Up next</b><span>Episode ${ep + 1} starts in ${left}s</span></div>
        <div class="next-count-actions"><button class="btn sm primary" data-next-now>Play now</button><button class="btn sm ghost" data-next-cancel>Cancel</button></div>`;
    };
    paintCountdown();
    $('.stage-wrap')?.appendChild(el);
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-next-now]')) { cancelNext(); goNext(); }
      else if (e.target.closest('[data-next-cancel]')) cancelNext();
    });
    nextTick = setInterval(() => { left -= 1; if (el.isConnected && left > 0) paintCountdown(); }, 1000);
    nextTimer = setTimeout(() => { cancelNext(); goNext(); }, left * 1000);
  };
  const onEnded = () => { markWatched(true); startNextCountdown(5); };
  const onOutroStart = () => {
    markWatched(true);
    const vid = player?.video;
    const left = vid?.duration ? Math.max(3, Math.min(15, vid.duration - (vid.currentTime || 0))) : 8;
    startNextCountdown(left);
  };

  /* ---------- automatic source failover ---------- */
  const embedWatchdogMs = () => Math.max(150, Number(window.__nxEmbedWatchdogMs) || 15000);
  const failoverDelayMs = () => Math.max(150, Number(window.__nxAutoFallbackMs) || 4000);
  const failoverNextTab = () => {
    const from = tabs.findIndex((t) => t.id === active.id);
    const pool = tabs.filter((t) => FAILOVER_KINDS.has(t.kind) && t.id !== active.id && !failedTabs.has(t.id));
    pool.sort((a, b) => ((tabs.indexOf(a) - from + tabs.length) % tabs.length) - ((tabs.indexOf(b) - from + tabs.length) % tabs.length));
    return pool[0] || null;
  };
  const failoverSuggestions = () => tabs.filter((t) => FAILOVER_KINDS.has(t.kind) && t.id !== active.id).slice(0, 3);
  const failoverNotice = (label, reason, nextTab, extra = []) => {
    const why = reason === 'watchdog'
      ? 'This server may be down or blocking embeds. Try another one — availability is controlled by each provider.'
      : 'Playback stopped before the episode could play — the stream may be offline, blocked or in an unsupported format. Pick another source to keep watching.';
    return html`<div class="player-sandbox-notice player-failover-notice" role="status">
      <div><b>${label} isn’t responding</b><p>${why}${nextTab ? html` Switching to <b>${nextTab.label}</b> in <span data-failover-left>${Math.max(1, Math.ceil(failoverDelayMs() / 1000))}s</span> automatically.` : ''}</p></div>
      <div class="row">
        ${nextTab ? html`<button type="button" class="btn sm primary" data-src="${nextTab.id}">${nextTab.label} now</button><button type="button" class="btn sm ghost" data-failover-cancel>Stay here</button>` : ''}
        ${extra.filter((t) => t.id !== nextTab?.id).slice(0, 3).map((t) => html`<button type="button" class="btn sm" data-src="${t.id}">${t.label}</button>`)}
      </div>
    </div>`;
  };
  function scheduleFailover(nextTab, label, reason) {
    const ms = failoverDelayMs();
    let left = Math.max(1, Math.ceil(ms / 1000));
    render(playerNotice, failoverNotice(label, reason, nextTab, failoverSuggestions()));
    const tick = setInterval(() => {
      left = Math.max(0, left - 1);
      const slot = $('[data-failover-left]', playerNotice);
      if (slot) slot.textContent = `${Math.max(1, left)}s`;
    }, 1000);
    const timer = setTimeout(() => { cancelAutoFallback(); if (ctx.alive()) select(nextTab, { auto: true }); }, ms);
    autoFallback = { timer, tick, nextId: nextTab.id, label, reason };
  }
  function handleSourceFailure(reason = 'player', title = '') {
    if (!ctx.alive()) return;
    const tab = active;
    if (tab.kind === 'library') return;
    const canFailover = FAILOVER_KINDS.has(tab.kind);
    if (canFailover) { failedTabs.add(tab.id); paintTabs(); }
    if (autoFallback) return;
    const label = title || `${item.title} — ${tab.label}`;
    const nextTab = canFailover ? failoverNextTab() : null;
    if (nextTab) scheduleFailover(nextTab, label, reason);
    else render(playerNotice, failoverNotice(label, reason, null, failoverSuggestions()));
  }
  playerNotice.addEventListener('click', (event) => {
    if (!event.target.closest('[data-failover-cancel]')) return;
    const info = autoFallback;
    cancelAutoFallback();
    const label = info?.label || `${item.title} — ${active.label}`;
    render(playerNotice, failoverNotice(label, info?.reason || 'watchdog', null, failoverSuggestions()));
  });

  /* ---------- stage rendering ---------- */
  function mountPlayer({ src, subtitle, format, crossOrigin, label, poster, autoplay = false, introStart = 0, introEnd = 0, outroStart = 0, outroEnd = 0, onFatal = null }) {
    killPlayer();
    const gen = stageGen;
    const tabId = active.id;
    cancelNext();
    stage.className = 'stage';
    const effIntroStart = introStart || aniskip.op?.start || 0;
    const effIntroEnd = introEnd || aniskip.op?.end || defaultIntro;
    const effOutroStart = outroStart || aniskip.ed?.start || 0;
    const effOutroEnd = outroEnd || aniskip.ed?.end || 0;
    player = createPlayer(stage, {
      src, subtitle, format, crossOrigin, poster, label, autoplay,
      startAt: getPos(posKey)?.pos || 0,
      introStart: effIntroStart, introEnd: effIntroEnd, autoSkipIntro: getSettings().autoSkipIntro === true,
      outroStart: effOutroStart, outroEnd: effOutroEnd, onOutroStart,
      theater, onTheaterToggle: toggleTheater,
      onProgress: (pos, dur) => { setPos(posKey, pos, dur); if (dur && pos / dur > 0.9) toggleMark('anime', id, ep, true); },
      onEnded,
      onNext: ep < count ? goNext : undefined,
      nextLabel: ep < count ? `Episode ${ep + 1}` : '',
      onReplay: () => cancelNext(),
      onError: (text) => {
        if (gen !== stageGen || sourceController?.signal.aborted || active.id !== tabId) return;
        if (/could not start/i.test(text || '')) return;
        // Views with an embed fallback for the same tab (Instant play) handle their own recovery first.
        if (onFatal) onFatal(); else handleSourceFailure('player');
      },
    });
  }
  function mountEmbed(src, title, sandbox = false, opts = {}) {
    killPlayer();
    const gen = stageGen;
    cancelNext();
    stage.className = 'stage';
    stage.innerHTML = `<div class="video-frame"><iframe src="${esc(src)}" title="${esc(title)}" ${sandbox ? 'sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"' : ''} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
    const frame = stage.querySelector('iframe');
    let answered = false;
    const watchdog = setTimeout(() => {
      if (answered || !frame?.isConnected || !ctx.alive() || gen !== stageGen) return;
      handleSourceFailure('watchdog', title);
    }, embedWatchdogMs());
    frame?.addEventListener('load', () => {
      answered = true; clearTimeout(watchdog);
      if (gen === stageGen && ctx.alive()) opts.onFrame?.(frame);
    }, { once: true });
    ctx.cleanup(() => clearTimeout(watchdog));
  }
  function placeholder(iconName, title, text) {
    killPlayer();
    stage.className = 'stage placeholder';
    render(stage, html`<div class="stage-msg">${icon(iconName)}<h3>${title}</h3><p>${text}</p></div>`);
  }

  let sourceController = null;
  ctx.cleanup(() => sourceController?.abort());
  async function select(tab, { auto = false } = {}) {
    if (!tab) return;
    cancelAutoFallback();
    closeStrmBridge();
    sourceController?.abort();
    sourceController = new AbortController();
    active = tab;
    failedTabs.delete(tab.id);
    paintTabs();
    const suffix = sourceQuery();
    $('#prev').setAttribute('href', `#/watch/${id}/${ep - 1}${suffix}`);
    $('#next').setAttribute('href', `#/watch/${id}/${ep + 1}${suffix}`);
    $$('.ep-row', ctx.el).forEach((row) => row.setAttribute('href', `#/watch/${id}/${row.dataset.ep}${suffix}`));
    render(panel, ''); render(playerNotice, '');
    history.replaceState(null, '', `#/watch/${id}/${ep}${tab.id !== defaultTab.id ? `?src=${tab.id}` : ''}`);
    if (tab.kind === 'instant') instantView();
    else if (tab.kind === 'aniweeb') aniweebView();
    else if (tab.kind === 'vidlink') vidlinkView();
    else if (tab.kind === 'strm') strmView();
    else if (tab.kind === 'fouranimo') fouranimoView();
    else if (tab.kind === 'anipm') anipmView();
    else if (tab.kind === 'babastream') babastreamView();
    else if (tab.kind === 'extra') extraView(tab);
    else if (tab.kind === 'library') libraryView();
    else if (tab.kind === 'kitsune') kitsuneView(tab.id === 'mkissa' ? 'mkissa' : '');
    else if (tab.kind === 'anivexa') anivexaView();
    else if (tab.kind === 'hianime') hianimeView();
    else if (tab.kind === 'senshi') senshiView();
    else if (tab.kind === 'animegg') animeggView();
    else if (tab.kind === 'animeheaven') animeheavenView();
    else if (tab.kind === 'anizone') anizoneView();
    else if (tab.kind === 'anipub') anipubView();
  }

  const PROVIDER_MESSAGE_HOSTS = ['megaplay.buzz', 'supaplay.fun', 'vidlink.pro'];
  const messageOriginOk = (origin) => {
    try { const h = new URL(origin).hostname.toLowerCase(); return PROVIDER_MESSAGE_HOSTS.some((d) => h === d || h.endsWith(`.${d}`)); } catch { return false; }
  };
  const firstNum = (...vals) => { for (const v of vals) { const n = Number(v); if (Number.isFinite(n)) return n; } return NaN; };
  const bindProviderProgress = () => {
    let lastProgress = 0, completed = false;
    const onMessage = (event) => {
      const frame = $('iframe', stage);
      if (!frame || event.source !== frame.contentWindow || !messageOriginOk(event.origin)) return;
      let data = event.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
      if (!data || typeof data !== 'object') return;
      const payload = data.data && typeof data.data === 'object' ? data.data : data;
      const time = firstNum(payload.currentTime, payload.time, data.currentTime, data.time);
      const duration = firstNum(payload.duration, data.duration);
      const name = String(payload.event || payload.type || data.event || data.type || '').toLowerCase();
      const ended = ['complete', 'completed', 'ended', 'finish', 'finished'].includes(name);
      if (Number.isFinite(time) && Number.isFinite(duration) && duration > 0 && duration <= 86400 && time >= 0 && time <= duration + 1) {
        if (Math.abs(time - lastProgress) >= 10 || ended) {
          lastProgress = time;
          setPos(posKey, Math.min(time, duration), duration);
          if (time / duration > .9) toggleMark('anime', id, ep, true);
        }
      }
      if (ended && !completed) { completed = true; onEnded(); }
    };
    window.addEventListener('message', onMessage, { signal: sourceController.signal });
    return () => { lastProgress = 0; completed = false; };
  };

  let instantDirectBroken = false;
  function instantView() {
    let audio = getSettings().instantAudio === 'dub' ? 'dub' : 'sub';
    let protectedMode = getSettings().instantPopupProtection === true;
    let server = Math.min(9, Math.max(1, Number(getSettings().instantServer) || 1));
    const resetProgress = bindProviderProgress();
    let drawSerial = 0;
    const drawPanel = (mode) => {
      render(panel, html`<div class="instant-panel glass">
        <div><b>Instant play</b><p class="muted">Episode ${ep} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'} · Server ${server} · ${mode === 'direct' ? 'Enhanced playback: captions, skip intro and auto-next built in' : 'Embedded player'}</p></div>
        <div class="seg" aria-label="Audio language"><button type="button" data-instant-audio="sub" class="${audio === 'sub' ? 'on' : ''}" aria-pressed="${audio === 'sub'}">Sub</button><button type="button" data-instant-audio="dub" class="${audio === 'dub' ? 'on' : ''}" aria-pressed="${audio === 'dub'}">Dub</button></div>
        <div class="seg" role="group" aria-label="Instant play server">${[1, 2, 3, 4].map((n) => html`<button type="button" data-instant-server="${n}" class="${server === n ? 'on' : ''}" aria-pressed="${server === n}">Server ${n}</button>`)}</div>
        <button type="button" class="btn sm" data-instant-retry>${icon('refresh')} Retry player</button>
        <button type="button" class="btn sm" data-instant-protect aria-pressed="${protectedMode}">${icon('shield')} Popup protection: ${protectedMode ? 'on' : 'off'}</button>
        <p class="muted instant-help">If one server fails, switch server or try another tab. Popup protection limits new tabs and top-level redirects but Instant Play may reject it. ${mode === 'direct' ? '' : 'Captions are provided inside the player and may vary. '}${m.isAdult ? '' : html`<a href="${instantEmbed(id, ep, audio, { server })}" target="_blank" rel="noopener noreferrer">Open player ${icon('ext')}</a>`}</p>
      </div>`);
    };
    const drawPlayer = async () => {
      resetProgress();
      const task = ++drawSerial;
      if (!protectedMode && !instantDirectBroken) {
        render(playerNotice, '');
        placeholder('film', 'Instant play', 'Loading the episode…');
        const direct = await instantDirect(id, ep, audio, { server, signal: sourceController.signal, proxy: PROVIDER_ENDPOINTS.instantProxy }).catch(() => null);
        if (sourceController.signal.aborted || active.kind !== 'instant' || task !== drawSerial) return;
        if (direct) {
          drawPanel('direct');
          mountPlayer({
            src: direct.url, format: direct.type === 'hls' ? 'hls' : undefined,
            subtitle: direct.tracks, crossOrigin: true,
            introStart: direct.intro?.start || 0, introEnd: direct.intro?.end || 0,
            outroStart: direct.outro?.start || 0, outroEnd: direct.outro?.end || 0,
            label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false,
            // Enhanced playback died: fall back to this provider's embed before switching tabs.
            onFatal: () => { instantDirectBroken = true; if (task === drawSerial) drawPlayer(); },
          });
          return;
        }
        instantDirectBroken = true;
      }
      if (task !== drawSerial || sourceController.signal.aborted || active.kind !== 'instant') return;
      drawPanel('embed');
      render(playerNotice, protectedMode ? html`<div class="player-sandbox-notice" role="status"><div><b>Instant Play may refuse popup protection</b><p>If the player says “Remove sandbox”, use the button to reload without protection. The provider may open ads, popups or redirects.</p></div><button type="button" class="btn sm" data-allow-instant>Turn off protection &amp; retry</button></div>` : html``);
      $('[data-allow-instant]', playerNotice)?.addEventListener('click', () => { protectedMode = false; instantDirectBroken = false; setSetting('instantPopupProtection', false); drawPlayer(); });
      const src = instantEmbed(id, ep, audio, { server, autoplay: getSettings().autoplay !== false });
      mountEmbed(src, `${item.title} — ${epLabel}`, protectedMode);
    };
    drawPlayer();
    panel.addEventListener('click', (event) => {
      if (active.kind !== 'instant') return;
      if (event.target.closest('[data-instant-retry]')) { instantDirectBroken = false; drawPlayer(); return; }
      if (event.target.closest('[data-instant-protect]')) { protectedMode = !protectedMode; instantDirectBroken = false; setSetting('instantPopupProtection', protectedMode); drawPlayer(); return; }
      const serverBtn = event.target.closest('[data-instant-server]');
      if (serverBtn) { server = Number(serverBtn.dataset.instantServer); instantDirectBroken = false; setSetting('instantServer', server); drawPlayer(); return; }
      const button = event.target.closest('[data-instant-audio]');
      if (!button) return;
      audio = button.dataset.instantAudio;
      instantDirectBroken = false;
      setSetting('instantAudio', audio);
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  function aniweebView() {
    let audio = getSettings().aniweebAudio === 'dub' ? 'dub' : 'sub';
    let server = getSettings().aniweebServer === 2 ? 2 : 1;
    bindProviderProgress();
    const drawPlayer = () => {
      const src = withAutoplay(aniweebEmbed(id, ep, audio, server), getSettings().autoplay !== false);
      mountEmbed(src, `${item.title} — Aniweeb server ${server}`, true);
      render(panel, html`<div class="instant-panel glass">
        <div><b>Aniweeb</b><p class="muted">Episode ${ep} · Server ${server} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'}</p></div>
        <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-aniweeb-audio="${a}" class="${audio === a ? 'on' : ''}" aria-pressed="${audio === a}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
        <div class="seg" role="group" aria-label="Aniweeb server">${[1, 2].map((n) => html`<button type="button" data-aniweeb-server="${n}" class="${server === n ? 'on' : ''}" aria-pressed="${server === n}">Server ${n}</button>`)}</div>
        <button type="button" class="btn sm" data-aniweeb-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Popup protection is enabled for this player, limiting new tabs and redirects. Ads inside the player can still appear. Switch server or try Instant play if playback fails.</p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (event) => {
      const a = event.target.closest('[data-aniweeb-audio]');
      const s = event.target.closest('[data-aniweeb-server]');
      if (a) { audio = a.dataset.aniweebAudio; setSetting('aniweebAudio', audio); }
      else if (s) { server = Number(s.dataset.aniweebServer); setSetting('aniweebServer', server); }
      else if (!event.target.closest('[data-aniweeb-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  /* ----- VidLink (GitHub: openScreen / KIZORA — MAL ID, Sub/Dub/Hindi) ----- */
  async function vidlinkView() {
    let audio = ['sub', 'dub', 'hindi'].includes(getSettings().vidlinkAudio) ? getSettings().vidlinkAudio : 'sub';
    bindProviderProgress();
    const resolveMal = async () => {
      if (resolvedMalId) return resolvedMalId;
      const az = await anizipMappings(id, sourceController.signal);
      if (az?.mappings?.malId) resolvedMalId = az.mappings.malId;
      return resolvedMalId;
    };
    const drawPlayer = async () => {
      const mal = await resolveMal();
      if (sourceController.signal.aborted || active.kind !== 'vidlink') return;
      if (!mal) {
        placeholder('alert', 'No MyAnimeList ID available', 'VidLink identifies anime by MyAnimeList ID, and neither AniList nor AniZip has one for this title. Try Instant play or 4Animo.');
        return;
      }
      const primaryColor = ACCENT_HEX[getSettings().accent] || '8b5cf6';
      const src = vidlinkEmbed(mal, ep, audio, {
        primaryColor,
        secondaryColor: '232335',
        autoplay: getSettings().autoplay !== false,
        startAt: getPos(posKey)?.pos || 0,
      });
      mountEmbed(src, `${item.title} — VidLink`, true);
      render(panel, html`<div class="instant-panel glass">
        <div><b>VidLink</b><p class="muted">Episode ${ep} · MAL #${mal} · ${titleCase(audio)} (auto-fallback enabled)</p></div>
        <div class="seg" role="group" aria-label="Audio language">${[['sub', 'Sub'], ['dub', 'Dub'], ['hindi', 'Hindi']].map(([a, l]) => html`<button type="button" data-vidlink-audio="${a}" class="${audio === a ? 'on' : ''}" aria-pressed="${audio === a}">${l}</button>`)}</div>
        <button type="button" class="btn sm" data-vidlink-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Popup protection is enabled. Built-in fallback switches audio tracks if the selected language is unavailable. <a href="${src}" target="_blank" rel="noopener noreferrer">Open player ${icon('ext')}</a></p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (e) => {
      const a = e.target.closest('[data-vidlink-audio]');
      if (a) { audio = a.dataset.vidlinkAudio; setSetting('vidlinkAudio', audio); }
      else if (!e.target.closest('[data-vidlink-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  /* ----- Strm.cx (AniList-keyed sub/hardsub/softsub/dub + strmcx/v1 host bridge) ----- */
  const STRM_LABELS = { sub: 'Sub', hsub: 'Hardsub', ssub: 'Softsub', dub: 'Dub' };
  function connectStrm(frame) {
    closeStrmBridge();
    if (!frame?.contentWindow || typeof MessageChannel === 'undefined') return;
    const channel = new MessageChannel();
    strmPort = channel.port1;
    let lastSaved = 0, completed = false;
    const reply = (command, payload) => { try { channel.port1.postMessage({ protocol: 'strmcx/v1', type: 'command', command, payload }); } catch { /* port closed */ } };
    channel.port1.onmessage = (event) => {
      const msg = strmHostEvent(event.data);
      if (!msg) return;
      const { event: name, payload } = msg;
      if (name === 'strmcx-time-update') {
        const time = firstNum(payload.currentTime, payload.time);
        const duration = firstNum(payload.duration);
        if (Number.isFinite(time) && Number.isFinite(duration) && duration > 0 && duration <= 86400 && time >= 0 && time <= duration + 1 && Math.abs(time - lastSaved) >= 10) {
          lastSaved = time;
          setPos(posKey, Math.min(time, duration), duration);
          if (time / duration > 0.9) toggleMark('anime', id, ep, true);
        }
      } else if (name === 'strmcx-ended') {
        const time = firstNum(payload.currentTime, payload.time);
        const duration = firstNum(payload.duration);
        if (Number.isFinite(duration) && duration > 0) setPos(posKey, Math.min(Number.isFinite(time) ? time : duration, duration), duration);
        if (!completed) { completed = true; onEnded(); }
      } else if (name === 'strmcx-fullscreen-request') {
        const target = $('.stage-wrap', ctx.el) || stage;
        try { if (document.fullscreenElement) document.exitFullscreen?.(); else (target.requestFullscreen || target.webkitRequestFullscreen)?.call(target)?.catch?.(() => {}); } catch { /* fullscreen refused */ }
      } else if (name === 'strmcx-keydown') {
        if (payload.id !== undefined) reply('resolve-keydown', { id: payload.id, consumed: false });
      }
    };
    try { frame.contentWindow.postMessage(strmConnectMessage(), STRM_ORIGIN, [channel.port2]); }
    catch { closeStrmBridge(); }
  }
  function strmView() {
    let track = STRM_TRACKS.includes(getSettings().strmTrack) ? getSettings().strmTrack : 'sub';
    const drawPlayer = () => {
      const color = ACCENT_HEX[getSettings().accent] || '8b5cf6';
      const src = strmEmbed(id, ep, { track, color, autoplay: getSettings().autoplay !== false, startAt: getPos(posKey)?.pos || 0 });
      mountEmbed(src, `${item.title} — Strm.cx`, true, { onFrame: (frame) => { if (active.kind === 'strm') connectStrm(frame); } });
      render(panel, html`<div class="instant-panel glass strm-panel">
        <div><b>Strm.cx</b><p class="muted">Episode ${ep} · ${STRM_LABELS[track]} track · progress, completion &amp; fullscreen requests sync back to Neurem</p></div>
        <div class="seg" role="group" aria-label="Strm.cx track">${STRM_TRACKS.map((t) => html`<button type="button" data-strm-track="${t}" class="${track === t ? 'on' : ''}" aria-pressed="${track === t}">${STRM_LABELS[t]}</button>`)}</div>
        <button type="button" class="btn sm" data-strm-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Strm.cx keys titles by AniList ID with sub, hardsub, softsub and dub tracks. Popup protection is enabled; if this track is unavailable, pick another track or source. <a href="${src}" target="_blank" rel="noopener noreferrer">Open player ${icon('ext')}</a></p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-strm-track]');
      if (b) { track = b.dataset.strmTrack; setSetting('strmTrack', track); }
      else if (!e.target.closest('[data-strm-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  /* ----- 4Animo (worker enhanced HLS + captions + intro/outro OR sandboxed embed) ----- */
  function fouranimoView() {
    let audio = getSettings().extraAudio === 'dub' ? 'dub' : 'sub';
    const drawPlayer = async () => {
      if (PROVIDER_ENDPOINTS.streamWorker) {
        placeholder('film', '4Animo', 'Loading stream & captions…');
        try {
          const direct = await fouranimoDirect(PROVIDER_ENDPOINTS.streamWorker, id, ep, audio, sourceController.signal);
          if (sourceController.signal.aborted || active.kind !== 'fouranimo') return;
          render(panel, html`<div class="instant-panel glass">
            <div><b>4Animo · Enhanced</b><p class="muted">Episode ${ep} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'} · Built-in player with captions &amp; skip markers</p></div>
            <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-4a-audio="${a}" class="${audio === a ? 'on' : ''}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
            <button type="button" class="btn sm" data-4a-retry>${icon('refresh')} Retry</button>
          </div>`);
          mountPlayer({
            src: direct.url, format: direct.type === 'hls' ? 'hls' : undefined,
            subtitle: direct.tracks, crossOrigin: true,
            introStart: direct.intro?.start || 0, introEnd: direct.intro?.end || 0,
            outroStart: direct.outro?.start || 0, outroEnd: direct.outro?.end || 0,
            label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false,
          });
          return;
        } catch { /* fall back to embed */ }
      }
      if (sourceController.signal.aborted || active.kind !== 'fouranimo') return;
      const src = withAutoplay(extraEmbed('fouranimo', id, ep, audio, location.origin), getSettings().autoplay !== false);
      mountEmbed(src, `${item.title} — 4Animo`, true);
      render(panel, html`<div class="instant-panel glass">
        <div><b>4Animo</b><p class="muted">Episode ${ep} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'}</p></div>
        <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-4a-audio="${a}" class="${audio === a ? 'on' : ''}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
        <button type="button" class="btn sm" data-4a-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Popup protection is enabled. Switch audio or try another tab if playback fails.</p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-4a-audio]');
      if (b) { audio = b.dataset['4aAudio']; setSetting('extraAudio', audio); }
      else if (!e.target.closest('[data-4a-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  /* ----- Ani.pm (optional hardsub + opt-in popup protection toggle like Instant play) ----- */
  function anipmView() {
    let audio = getSettings().anipmAudio === 'dub' ? 'dub' : 'sub';
    let hardsub = getSettings().anipmHardsub === true;
    let protectedMode = getSettings().anipmPopupProtection === true;
    const drawPlayer = () => {
      const src = anipmEmbed(id, ep, audio, { hardsub });
      render(playerNotice, protectedMode ? html`<div class="player-sandbox-notice" role="status"><div><b>Ani.pm may refuse popup protection</b><p>If the player says “iframe is sandboxed”, turn off protection to allow playback. The provider may open ads or popups.</p></div><button type="button" class="btn sm" data-allow-anipm>Turn off protection &amp; retry</button></div>` : html``);
      $('[data-allow-anipm]', playerNotice)?.addEventListener('click', () => { protectedMode = false; setSetting('anipmPopupProtection', false); drawPlayer(); });
      mountEmbed(src, `${item.title} — Ani.pm`, protectedMode);
      render(panel, html`<div class="instant-panel glass">
        <div><b>Ani.pm</b><p class="muted">Episode ${ep} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'}${hardsub ? ' · Hardsub' : ''}</p></div>
        <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-anipm-audio="${a}" class="${audio === a ? 'on' : ''}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
        <button type="button" class="btn sm" data-anipm-hardsub aria-pressed="${hardsub}">${icon('subtitles')} Hardsub: ${hardsub ? 'on' : 'off'}</button>
        <button type="button" class="btn sm" data-anipm-protect aria-pressed="${protectedMode}">${icon('shield')} Popup protection: ${protectedMode ? 'on' : 'off'}</button>
        <button type="button" class="btn sm" data-anipm-retry>${icon('refresh')} Retry</button>
        <p class="muted instant-help">Ani.pm checks frame sandboxing and defaults to unsandboxed playback. <a href="${src}" target="_blank" rel="noopener noreferrer">Open player ${icon('ext')}</a></p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (e) => {
      if (e.target.closest('[data-anipm-retry]')) { drawPlayer(); return; }
      if (e.target.closest('[data-anipm-hardsub]')) { hardsub = !hardsub; setSetting('anipmHardsub', hardsub); drawPlayer(); return; }
      if (e.target.closest('[data-anipm-protect]')) { protectedMode = !protectedMode; setSetting('anipmPopupProtection', protectedMode); drawPlayer(); return; }
      const b = e.target.closest('[data-anipm-audio]');
      if (!b) return;
      audio = b.dataset.anipmAudio; setSetting('anipmAudio', audio); drawPlayer();
    }, { signal: sourceController.signal });
  }

  /* ----- BabaStream (MAL-ID keyed MP4 embed) ----- */
  async function babastreamView() {
    let audio = getSettings().babastreamAudio === 'dub' ? 'dub' : 'sub';
    const drawPlayer = async () => {
      if (!resolvedMalId) {
        const az = await anizipMappings(id, sourceController.signal);
        if (az?.mappings?.malId) resolvedMalId = az.mappings.malId;
      }
      if (sourceController.signal.aborted || active.kind !== 'babastream') return;
      if (!resolvedMalId) {
        placeholder('alert', 'No MyAnimeList ID available', 'BabaStream identifies titles by MyAnimeList ID. Try Instant play or 4Animo.');
        return;
      }
      const src = babastreamEmbed(resolvedMalId, ep, audio);
      mountEmbed(src, `${item.title} — BabaStream`, true);
      render(panel, html`<div class="instant-panel glass">
        <div><b>BabaStream</b><p class="muted">Episode ${ep} · MAL #${resolvedMalId} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'}</p></div>
        <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-baba-audio="${a}" class="${audio === a ? 'on' : ''}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
        <button type="button" class="btn sm" data-baba-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Popup protection is enabled. If the stream is unavailable, switch to VidLink or Instant play.</p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-baba-audio]');
      if (b) { audio = b.dataset.babaAudio; setSetting('babastreamAudio', audio); }
      else if (!e.target.closest('[data-baba-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  function extraView(tab) {
    let audio = getSettings().extraAudio === 'dub' ? 'dub' : 'sub';
    if (tab.id === 'supaplay') bindProviderProgress();
    const drawPlayer = () => {
      const src = withAutoplay(extraEmbed(tab.id, id, ep, audio, location.origin), getSettings().autoplay !== false);
      mountEmbed(src, `${item.title} — ${tab.label}`, true);
      render(panel, html`<div class="instant-panel glass">
        <div><b>${tab.label}</b><p class="muted">Episode ${ep} · ${audio === 'sub' ? 'Subtitled' : 'Dubbed'}</p></div>
        <div class="seg" role="group" aria-label="Audio language">${['sub', 'dub'].map((a) => html`<button type="button" data-extra-audio="${a}" class="${audio === a ? 'on' : ''}" aria-pressed="${audio === a}">${a === 'sub' ? 'Sub' : 'Dub'}</button>`)}</div>
        <button type="button" class="btn sm" data-extra-retry>${icon('refresh')} Retry player</button>
        <p class="muted instant-help">Popup protection is enabled; in-player ads may still appear. ${tab.label.includes('experimental') ? 'This player is experimental and real playback has not been verified. ' : ''}If this provider or audio track fails, try another source. Playback and episode matching depend on the provider and are not guaranteed.</p>
      </div>`);
    };
    drawPlayer();
    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-extra-audio]');
      if (button) { audio = button.dataset.extraAudio; setSetting('extraAudio', audio); }
      else if (!event.target.closest('[data-extra-retry]')) return;
      drawPlayer();
    }, { signal: sourceController.signal });
  }

  const deploymentResults = () => html`<div id="deployment-results" aria-live="polite"></div>`;
  function deploymentError(error) {
    if (error.name === 'AbortError' || !ctx.alive()) return;
    const box = $('#deployment-results', panel);
    if (box) render(box, html`<div class="notice" role="alert">${error.message || 'Could not load this source.'}</div>`);
  }

  function kitsuneView(preferredProvider = '') {
    if (!PROVIDER_ENDPOINTS.kitsuneApi) {
      placeholder('film', 'MKissa is unavailable', 'The MKissa server is not connected yet. Use Instant play or another available source.');
      render(panel, html`<div class="notice" role="status">MKissa needs a server operated by Neurem; there is no link for you to enter. <button class="btn sm" id="use-instant">Use Instant play</button></div>`);
      $('#use-instant', panel)?.addEventListener('click', () => select(tabs.find((tab) => tab.id === 'instant') || defaultTab));
      return;
    }
    placeholder('film', preferredProvider ? 'MKissa anime' : 'More servers', 'Looking up this episode.');
    render(panel, html`<form id="kitsune-load" class="mine-form glass"><div><b>${preferredProvider ? 'MKissa anime' : 'Kitsune-compatible providers'}</b><p class="muted">Availability, ads and playback depend on each provider.</p></div><label class="field">Audio<select id="kitsune-audio" class="select"><option value="sub" ${getSettings().kitsuneAudio !== 'dub' ? 'selected' : ''}>Sub</option><option value="dub" ${getSettings().kitsuneAudio === 'dub' ? 'selected' : ''}>Dub</option></select></label><button class="btn primary">Find episode ${ep} servers</button><div id="kitsune-results" aria-live="polite"></div></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'kitsune' && !controller.signal.aborted;
    let serial = 0, choices = [], base = '';
    const loadProvider = async () => {
      const task = ++serial;
      const choice = choices[Number($('#kitsune-provider', panel)?.value)];
      if (!choice) return;
      try {
        placeholder('film', choice.name, 'Loading mirrors…');
        render($('#kitsune-streams', panel), html`<p class="muted">Loading mirrors…</p>`);
        const data = await kitsuneWatch(base, choice.path, controller.signal);
        if (!current() || task !== serial) return;
        const streams = kitsuneStreams(data).filter((s) => new URL(s.url).origin !== location.origin);
        if (!streams.length) throw new Error('No playable mirrors were returned. Try another provider.');
        render($('#kitsune-streams', panel), html`<label class="field">Mirror<select id="kitsune-mirror" class="select">${streams.map((s, i) => html`<option value="${i}">${s.server} · ${s.quality} · ${s.format}</option>`)}</select></label><p class="muted">Mirrors may block embedding or contain ads. Switch mirrors if playback fails.</p><div id="kitsune-open"></div>`);
        const play = () => {
          const source = streams[Number($('#kitsune-mirror', panel).value)];
          if (source.format === 'embed') mountEmbed(source.url, `${item.title} — ${source.server}`, true);
          else mountPlayer({ src: kitsuneProxy(base, source), subtitle: source.subtitle ? kitsuneProxy(base, { url: source.subtitle, referer: source.referer }) : undefined, format: source.format === 'hls' ? 'hls' : undefined, crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
          render($('#kitsune-open', panel), html`<a href="${source.url}" target="_blank" rel="noopener noreferrer">Open selected mirror ${icon('ext')}</a>`);
        };
        $('#kitsune-mirror', panel).addEventListener('change', play); play();
      } catch (error) { if (current() && task === serial && error.name !== 'AbortError') { placeholder('film', 'Mirror unavailable', 'Try another provider.'); render($('#kitsune-streams', panel), html`<p role="alert">${error.message}</p>`); } }
    };
    const load = async (event) => {
      event.preventDefault();
      const task = ++serial;
      try {
        base = baseUrl(PROVIDER_ENDPOINTS.kitsuneApi);
        const audio = $('#kitsune-audio', panel).value;
        setSetting('kitsuneAudio', audio);
        render($('#kitsune-results', panel), html`<p class="muted">Finding available providers…</p>`);
        const data = await kitsuneEpisodes(base, id, controller.signal, preferredProvider);
        if (!current() || task !== serial) return;
        choices = kitsuneChoices(data, id, ep, audio);
        if (preferredProvider) choices = choices.filter((choice) => choice.name === preferredProvider);
        if (!choices.length) {
          if (preferredProvider && data[preferredProvider]?.error) {
            const message = String(data[preferredProvider].error);
            if (/\bcaptcha\b/i.test(message)) throw new Error('MKissa requires a security check. Complete it with the provider and try again, or use another source.');
            throw new Error(`MKissa is unavailable: ${message.slice(0, 160)}`);
          }
          throw new Error('No providers reported this episode and audio. Try another audio or Instant play.');
        }
        render($('#kitsune-results', panel), html`<label class="field">Provider<select class="select" id="kitsune-provider">${choices.map((choice, i) => html`<option value="${i}">${choice.name}</option>`)}</select></label><div id="kitsune-streams" aria-live="polite"></div>`);
        $('#kitsune-provider', panel).addEventListener('change', loadProvider);
        await loadProvider();
      } catch (error) { if (current() && task === serial && error.name !== 'AbortError') render($('#kitsune-results', panel), html`<p role="alert">${error.message}</p>`); }
    };
    $('#kitsune-load', panel).addEventListener('submit', load);
    $('#kitsune-load', panel).requestSubmit();
  }

  /* ----- Anivexa-API (github.com/walterwhite-69/Anivexa-API, 14 providers) ----- */
  function anivexaView() {
    placeholder('film', 'Anivexa', 'Discovering 14 open-source providers…');
    render(panel, html`<form id="anivexa-load" class="mine-form glass"><div><b>Anivexa aggregator</b><p class="muted">AniHQ, Pahenime, AnimeSalt, AnimeHeaven, MMani, AniZone, ReAnime, AniKoto &amp; more.</p></div><label class="field">Audio<select id="anivexa-audio" class="select"><option value="sub" ${getSettings().anivexaAudio !== 'dub' ? 'selected' : ''}>Sub</option><option value="dub" ${getSettings().anivexaAudio === 'dub' ? 'selected' : ''}>Dub</option></select></label><button class="btn primary">Load episode ${ep} providers</button><div id="anivexa-results" aria-live="polite"></div></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'anivexa' && !controller.signal.aborted;
    let serial = 0, choices = [], base = '';
    const loadProvider = async () => {
      const task = ++serial;
      const choice = choices[Number($('#anivexa-provider', panel)?.value)];
      if (!choice) return;
      try {
        placeholder('film', choice.name, 'Loading streams…');
        const data = await anivexaWatch(base, choice.path, controller.signal);
        if (!current() || task !== serial) return;
        const streams = anivexaStreams(data).filter((s) => new URL(s.url).origin !== location.origin);
        if (!streams.length) throw new Error('No playable streams returned.');
        render($('#anivexa-streams', panel), html`<label class="field">Stream<select id="anivexa-stream" class="select">${streams.map((s, i) => html`<option value="${i}">${s.server} · ${s.quality} · ${s.format}</option>`)}</select></label><div id="anivexa-open" class="row"></div>`);
        const play = () => {
          const source = streams[Number($('#anivexa-stream', panel).value)];
          if (source.format === 'embed') mountEmbed(source.url, `${item.title} — ${source.server}`, true);
          else mountPlayer({ src: source.url, subtitle: source.subtitles, format: source.format === 'hls' ? 'hls' : undefined, crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
          render($('#anivexa-open', panel), html`<a href="${source.url}" target="_blank" rel="noopener noreferrer">Open stream ${icon('ext')}</a>${source.download ? html`<a class="btn sm ghost" href="${source.download}" target="_blank" rel="noopener noreferrer">${icon('download')} Download</a>` : ''}`);
        };
        $('#anivexa-stream', panel).addEventListener('change', play); play();
      } catch (err) { if (current() && task === serial && err.name !== 'AbortError') render($('#anivexa-streams', panel), html`<p role="alert">${err.message}</p>`); }
    };
    const load = async (ev) => {
      ev.preventDefault();
      const task = ++serial;
      try {
        base = baseUrl(PROVIDER_ENDPOINTS.anivexaApi);
        const audio = $('#anivexa-audio', panel).value;
        setSetting('anivexaAudio', audio);
        render($('#anivexa-results', panel), html`<p class="muted">Querying providers…</p>`);
        const data = await anivexaEpisodes(base, id, controller.signal);
        if (!current() || task !== serial) return;
        choices = anivexaChoices(data, id, ep, audio);
        if (!choices.length) throw new Error('No Anivexa providers returned this episode.');
        render($('#anivexa-results', panel), html`<label class="field">Provider<select class="select" id="anivexa-provider">${choices.map((c, i) => html`<option value="${i}">${c.name}</option>`)}</select></label><div id="anivexa-streams" aria-live="polite"></div>`);
        $('#anivexa-provider', panel).addEventListener('change', loadProvider);
        await loadProvider();
      } catch (err) { if (current() && task === serial && err.name !== 'AbortError') render($('#anivexa-results', panel), html`<p role="alert">${err.message}</p>`); }
    };
    $('#anivexa-load', panel).addEventListener('submit', load);
    $('#anivexa-load', panel).requestSubmit();
  }

  /* ----- HiAnime-API (github.com/ryanwtf7/hianime-api) ----- */
  function hianimeView() {
    placeholder('film', 'HiAnime', 'Search the configured HiAnime API…');
    render(panel, html`${deploymentResults()}<form id="hianime-search" class="mine-form glass"><label class="field">Title<input class="input" id="hianime-query" value="${item.title}" required minlength="2"></label><button class="btn primary">${icon('search')} Search HiAnime</button></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'hianime' && !controller.signal.aborted;
    let serial = 0;
    const search = async (e) => {
      e.preventDefault();
      const task = ++serial;
      try {
        const base = baseUrl(PROVIDER_ENDPOINTS.hianimeApi);
        render($('#deployment-results', panel), html`<p class="muted">Searching…</p>`);
        const list = await hianimeSearch(base, $('#hianime-query', panel).value, controller.signal);
        if (!current() || task !== serial) return;
        if (!list.length) throw new Error('No matching anime found.');
        render($('#deployment-results', panel), html`<label class="field">Title<select class="select" id="hianime-title">${list.map((r) => html`<option value="${r.id}">${r.name}</option>`)}</select></label><label class="field">Audio<select class="select" id="hianime-audio"><option value="sub">Sub</option><option value="dub">Dub</option></select></label><button type="button" class="btn primary" id="hianime-play">${icon('play')} Load episode ${ep}</button><div id="hianime-streams" aria-live="polite"></div>`);
        $('#hianime-play', panel).addEventListener('click', async () => {
          const playTask = ++serial;
          try {
            const animeId = $('#hianime-title', panel).value, audio = $('#hianime-audio', panel).value;
            render($('#hianime-streams', panel), html`<p class="muted">Loading episode…</p>`);
            const eps = await hianimeEpisodes(base, animeId, controller.signal);
            if (!current() || playTask !== serial) return;
            const targetEp = eps.find((x) => x.number === ep);
            if (!targetEp) throw new Error(`Episode ${ep} not found on this title.`);
            const srv = await hianimeServers(base, targetEp.episodeId, controller.signal);
            if (!current() || playTask !== serial) return;
            const listSrv = srv[audio] || [];
            if (!listSrv.length) throw new Error(`No ${audio} servers available.`);
            render($('#hianime-streams', panel), html`<label class="field">Server<select class="select" id="hianime-srv">${listSrv.map((s) => html`<option value="${s}">${s}</option>`)}</select></label>`);
            const loadSrc = async () => {
              const sName = $('#hianime-srv', panel).value;
              const res = await hianimeSources(base, targetEp.episodeId, sName, audio, controller.signal);
              if (!current() || playTask !== serial || !res.sources.length) return;
              mountPlayer({
                src: res.sources[0].url, format: res.sources[0].type === 'hls' ? 'hls' : undefined,
                subtitle: res.tracks, crossOrigin: true,
                introStart: res.intro?.start || 0, introEnd: res.intro?.end || 0,
                outroStart: res.outro?.start || 0, outroEnd: res.outro?.end || 0,
                label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false,
              });
            };
            $('#hianime-srv', panel).addEventListener('change', loadSrc);
            await loadSrc();
          } catch (err) { if (current() && playTask === serial && err.name !== 'AbortError') render($('#hianime-streams', panel), html`<p role="alert">${err.message}</p>`); }
        });
      } catch (err) { if (current() && task === serial) deploymentError(err); }
    };
    $('#hianime-search', panel).addEventListener('submit', search);
    $('#hianime-search', panel).requestSubmit();
  }

  function senshiView() {
    placeholder('film', 'Senshi mirrors', 'Load available mirrors for this episode.');
    render(panel, html`${deploymentResults()}<form id="senshi-load" class="mine-form glass"><div><b>Senshi mirrors</b><p class="muted">Uses the title’s MyAnimeList ID. External mirrors may show ads or block embedding. Server availability varies.</p></div><label class="field">Audio<select class="select" id="senshi-audio"><option value="sub">Sub</option><option value="dub">Dub</option></select></label><button class="btn primary" ${m.idMal ? '' : 'disabled'}>Load episode ${ep} servers</button>${m.idMal ? '' : html`<p role="alert">No MyAnimeList ID is available for this title.</p>`}<div id="senshi-streams" aria-live="polite"></div></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'senshi' && !controller.signal.aborted;
    let serial = 0;
    const load = async (event) => {
      event.preventDefault();
      const task = ++serial;
      try {
        if (!m.idMal) throw new Error('This title has no MyAnimeList ID.');
        const base = baseUrl(PROVIDER_ENDPOINTS.streamWorker);
        render($('#senshi-streams', panel), html`<p class="muted">Finding mirrors…</p>`);
        const data = await senshiWatch(base, m.idMal, ep, $('#senshi-audio', panel).value, controller.signal);
        if (!current() || task !== serial) return;
        const streams = (Array.isArray(data.streams) ? data.streams : []).filter((s) => {
          const u = safeUrl(s.url);
          if (!u || !['embed', 'video', 'hls'].includes(s.type)) return false;
          const target = new URL(u), host = target.hostname.toLowerCase();
          return target.protocol === 'https:' && !target.username && !target.password && !target.port && target.origin !== location.origin && !host.includes(':') && !/^[\d.]+$/.test(host) && host.includes('.') && !/(?:^|\.)(?:localhost|local|internal|home|lan)$/.test(host);
        }).slice(0, 50);
        if (!streams.length) throw new Error('No mirrors found for this episode and audio.');
        render($('#senshi-streams', panel), html`<label class="field">Server<select id="senshi-server" class="select">${streams.map((s, i) => html`<option value="${i}">${s.server || 'Mirror'} · ${s.type}</option>`)}</select></label><p class="muted">If a mirror fails, choose another. Mirrors control their own ads and playback.</p><p id="senshi-open"></p>`);
        const play = () => {
          const source = streams[Number($('#senshi-server', panel).value)];
          if (source.type === 'embed') mountEmbed(source.url, `${item.title} — ${source.server}`, true);
          else mountPlayer({ src: source.url, format: source.type === 'hls' ? 'hls' : undefined, crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
          render($('#senshi-open', panel), html`<a href="${source.url}" target="_blank" rel="noopener noreferrer">Open selected mirror ${icon('ext')}</a>`);
        };
        $('#senshi-server', panel).addEventListener('change', play); play();
      } catch (error) { if (current() && task === serial && error.name !== 'AbortError') render($('#senshi-streams', panel), html`<p role="alert">${error.message}</p>`); }
    };
    $('#senshi-load', panel).addEventListener('submit', load);
    if (m.idMal) $('#senshi-load', panel).requestSubmit();
  }

  function animeggView() {
    placeholder('film', 'AnimeGG', 'Search for this title.');
    render(panel, html`${deploymentResults()}<form id="animegg-search" class="mine-form glass"><label class="field">Title<input class="input" id="animegg-query" value="${item.title}" required minlength="3" maxlength="150"></label><button class="btn primary">${icon('search')} Search provider</button><p class="muted">Select the exact series and season.</p></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'animegg' && !controller.signal.aborted;
    let serial = 0;
    const search = async (event) => {
      event.preventDefault();
      const task = ++serial;
      try {
        const base = baseUrl(PROVIDER_ENDPOINTS.streamWorker);
        placeholder('film', 'AnimeGG', 'Searching the provider…');
        render($('#deployment-results', panel), html`<p class="muted">Searching…</p>`);
        const data = await animeggSearch(base, $('#animegg-query', panel).value, controller.signal);
        if (!current() || task !== serial) return;
        const results = Array.isArray(data.results) ? data.results.filter((x) => /^[a-z\d][a-z\d-]{0,199}$/i.test(x.slug || '') && x.title).slice(0, 50) : [];
        if (!results.length) throw new Error('No titles found. Try another name.');
        render($('#deployment-results', panel), html`<label class="field">Choose the exact title and season<select id="animegg-title" class="select">${results.map((r) => html`<option value="${r.slug}">${r.title}</option>`)}</select></label><label class="field">Audio<select id="animegg-audio" class="select"><option value="sub">Sub</option><option value="dub">Dub</option></select></label><button class="btn primary" id="animegg-play">${icon('play')} Load episode ${ep}</button><div id="animegg-streams" aria-live="polite"></div>`);
        $('#animegg-play', panel).addEventListener('click', async () => {
          const playTask = ++serial;
          try {
            const slug = $('#animegg-title', panel).value, audio = $('#animegg-audio', panel).value;
            placeholder('film', 'AnimeGG', 'Loading this episode…');
            render($('#animegg-streams', panel), html`<p class="muted">Loading…</p>`);
            const listing = await animeggEpisodes(base, slug, controller.signal);
            if (!current() || playTask !== serial) return;
            if (!Array.isArray(listing.episodes) || !listing.episodes.some((e) => Number(e.number) === ep && e[audio])) throw new Error(`Episode ${ep} is not available with ${audio} audio for this series.`);
            const data = await animeggWatch(base, slug, ep, audio, controller.signal);
            if (!current() || playTask !== serial) return;
            const streams = (Array.isArray(data.streams) ? data.streams : []).filter((s) => {
              const url = safeUrl(s.url);
              return url && new URL(url).origin === new URL(base).origin && ['hls', 'mp4'].includes(s.type);
            });
            if (!streams.length) throw new Error('No playable streams were returned for this episode.');
            render($('#animegg-streams', panel), html`<label class="field">Stream<select class="select" id="animegg-stream">${streams.map((s, i) => html`<option value="${i}">${s.server || 'Stream'} · ${s.quality || 'Auto'}</option>`)}</select></label>`);
            const play = () => {
              const source = streams[Number($('#animegg-stream', panel).value)];
              mountPlayer({ src: source.url, format: source.type === 'hls' ? 'hls' : undefined, crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
            };
            $('#animegg-stream', panel).addEventListener('change', play);
            play();
          } catch (error) { if (current() && playTask === serial && error.name !== 'AbortError') { placeholder('film', 'Episode unavailable', 'Try another title, audio, or provider.'); render($('#animegg-streams', panel), html`<p role="alert">${error.message}</p>`); } }
        });
      } catch (error) { if (current() && task === serial && error.name !== 'AbortError') { placeholder('film', 'Search unavailable', 'Try another source or try again later.'); deploymentError(error); } }
    };
    $('#animegg-search', panel).addEventListener('submit', search);
    $('#animegg-search', panel).requestSubmit();
  }

  function animeheavenView() {
    placeholder('film', 'AnimeHeaven', 'Search AnimeHeaven (direct MP4)…');
    render(panel, html`${deploymentResults()}<form id="ah-search" class="mine-form glass"><label class="field">Title<input class="input" id="ah-query" value="${item.title}" required minlength="2"></label><button class="btn primary">${icon('search')} Search AnimeHeaven</button></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'animeheaven' && !controller.signal.aborted;
    let serial = 0;
    const search = async (e) => {
      e.preventDefault();
      const task = ++serial;
      try {
        const base = baseUrl(PROVIDER_ENDPOINTS.streamWorker);
        render($('#deployment-results', panel), html`<p class="muted">Searching…</p>`);
        const data = await animeheavenSearch(base, $('#ah-query', panel).value, controller.signal);
        if (!current() || task !== serial) return;
        const results = Array.isArray(data.results) ? data.results : [];
        if (!results.length) throw new Error('No titles found on AnimeHeaven.');
        render($('#deployment-results', panel), html`<label class="field">Series<select id="ah-title" class="select">${results.map((r) => html`<option value="${r.id}">${r.title}</option>`)}</select></label><button type="button" class="btn primary" id="ah-play">${icon('play')} Play episode ${ep}</button><div id="ah-streams"></div>`);
        $('#ah-play', panel).addEventListener('click', async () => {
          const playTask = ++serial;
          try {
            const seriesId = $('#ah-title', panel).value;
            const listing = await animeheavenEpisodes(base, seriesId, controller.signal);
            if (!current() || playTask !== serial) return;
            const found = (listing.episodes || []).find((x) => Number(x.number) === ep);
            if (!found) throw new Error(`Episode ${ep} not found on AnimeHeaven.`);
            const watchData = await animeheavenWatch(base, found.key, controller.signal);
            if (!current() || playTask !== serial) return;
            const s = (watchData.streams || [])[0];
            if (!s?.url) throw new Error('No MP4 stream returned.');
            mountPlayer({ src: s.url, format: s.type === 'hls' ? 'hls' : undefined, crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
          } catch (err) { if (current() && playTask === serial && err.name !== 'AbortError') render($('#ah-streams', panel), html`<p role="alert">${err.message}</p>`); }
        });
      } catch (err) { if (current() && task === serial) deploymentError(err); }
    };
    $('#ah-search', panel).addEventListener('submit', search);
    $('#ah-search', panel).requestSubmit();
  }

  function anizoneView() {
    placeholder('film', 'AniZone', 'Search AniZone (HLS + Subtitles)…');
    render(panel, html`${deploymentResults()}<form id="az-search" class="mine-form glass"><label class="field">Title<input class="input" id="az-query" value="${item.title}" required minlength="2"></label><button class="btn primary">${icon('search')} Search AniZone</button></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'anizone' && !controller.signal.aborted;
    let serial = 0;
    const search = async (e) => {
      e.preventDefault();
      const task = ++serial;
      try {
        const base = baseUrl(PROVIDER_ENDPOINTS.streamWorker);
        render($('#deployment-results', panel), html`<p class="muted">Searching…</p>`);
        const data = await anizoneSearch(base, $('#az-query', panel).value, controller.signal);
        if (!current() || task !== serial) return;
        const results = Array.isArray(data.results) ? data.results : [];
        if (!results.length) throw new Error('No titles found on AniZone.');
        render($('#deployment-results', panel), html`<label class="field">Series<select id="az-title" class="select">${results.map((r) => html`<option value="${r.slug}">${r.title}</option>`)}</select></label><button type="button" class="btn primary" id="az-play">${icon('play')} Play episode ${ep}</button><div id="az-streams"></div>`);
        $('#az-play', panel).addEventListener('click', async () => {
          const playTask = ++serial;
          try {
            const slug = $('#az-title', panel).value;
            const watchData = await anizoneWatch(base, slug, ep, controller.signal);
            if (!current() || playTask !== serial) return;
            const s = (watchData.streams || [])[0];
            if (!s?.url) throw new Error('No AniZone HLS stream returned.');
            mountPlayer({ src: s.url, subtitle: s.tracks, format: 'hls', crossOrigin: true, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
          } catch (err) { if (current() && playTask === serial && err.name !== 'AbortError') render($('#az-streams', panel), html`<p role="alert">${err.message}</p>`); }
        });
      } catch (err) { if (current() && task === serial) deploymentError(err); }
    };
    $('#az-search', panel).addEventListener('submit', search);
    $('#az-search', panel).requestSubmit();
  }

  function anipubView() {
    placeholder('film', 'AniPub', 'Search the AniPub catalogue and select the matching title.');
    render(panel, html`${deploymentResults()}<form id="anipub-search" class="mine-form glass"><label class="field">Title<input class="input" id="anipub-query" value="${item.title}" required></label><button class="btn">${icon('search')} Search AniPub</button></form>`);
    const controller = sourceController;
    const current = () => ctx.alive() && active.kind === 'anipub' && !controller.signal.aborted;
    let lookupSerial = 0;
    const search = async (event) => {
      event.preventDefault();
      const lookup = ++lookupSerial;
      try {
        const base = baseUrl(PROVIDER_ENDPOINTS.aniPub);
        render($('#deployment-results', panel), html`<p class="muted">Searching AniPub…</p>`);
        const results = await anipubSearch(base, $('#anipub-query', panel).value, controller.signal);
        if (!current() || lookup !== lookupSerial) return;
        if (!results.length) throw new Error('No matching titles found. Try another title.');
        render($('#deployment-results', panel), html`<label class="field">Choose the matching title<select class="select" id="anipub-title">${results.map((r) => html`<option value="${r.Id}">${r.Name}</option>`)}</select></label><label class="field">Audio<select class="select" id="anipub-audio"><option value="sub">Sub</option><option value="dub">Dub</option></select></label><button class="btn primary" id="anipub-play">${icon('play')} Open episode ${ep}</button><div id="anipub-link"></div>`);
        $('#anipub-play', panel).addEventListener('click', () => playAniPub(base, $('#anipub-title', panel).value, $('#anipub-audio', panel).value, $('#anipub-link', panel)));
      } catch (error) { if (current() && lookup === lookupSerial) deploymentError(error); }
    };
    $('#anipub-search', panel).addEventListener('submit', search);
    async function playAniPub(base, titleId, audio, box) {
      const task = ++lookupSerial;
      const page = anipubPlayer(base, titleId, ep, audio);
      render(box, html`<p class="muted">Loading the episode source… <a href="${page}" target="_blank" rel="noopener noreferrer">Open on AniPub</a></p>`);
      try {
        const source = await anipubSource(base, titleId, ep, audio, controller.signal);
        if (!current() || task !== lookupSerial) return;
        if (source.kind === 'video') mountPlayer({ src: source.url, label: item.title, poster: item.cover, autoplay: getSettings().autoplay !== false, introEnd: defaultIntro });
        else mountEmbed(source.url, 'AniPub episode', true);
        render(box, html`<p class="muted">Playing the episode source. If playback is blocked, <a href="${page}" target="_blank" rel="noopener noreferrer">open on AniPub</a>.</p>`);
      } catch (error) {
        if (current() && task === lookupSerial && error.name !== 'AbortError') render(box, html`<p role="alert">${error.message} <a href="${page}" target="_blank" rel="noopener noreferrer">Open on AniPub</a>.</p>`);
      }
    }
  }

  async function libraryView(query) {
    placeholder('film', 'Free & open library', 'Search public-domain and Creative-Commons videos from the Internet Archive.');
    const q0 = query ?? item.title;
    render(panel, html`<form class="row lib-search" id="libform"><input class="input" id="libq" value="${q0}" placeholder="Search the open library…" style="flex:1;min-width:200px"><button class="btn primary">${icon('search')} Search</button></form><div id="libres"><div class="center-load"><div class="spinner"></div></div></div>`);
    const run = async (text) => {
      const box = $('#libres');
      render(box, html`<div class="center-load"><div class="spinner"></div></div>`);
      try {
        const res = await searchOpenVideo(text, 18);
        if (!ctx.alive()) return;
        if (!res.length) { render(box, html`<div class="empty" style="padding:30px 10px"><h3>Nothing in the open library for “${text}”</h3><p>Most anime is commercially licensed, so it will not appear here. Try another source, or <a href="#/free" style="color:var(--accent)">browse the free library</a>.</p></div>`); return; }
        render(box, html`<div class="lib-grid">${res.map((r) => html`<button class="lib-item" data-ia="${r.id}"><img loading="lazy" src="${r.thumb}" alt="" referrerpolicy="no-referrer"><b class="clamp-2">${r.title}</b><small>${[r.creator, r.year].filter(Boolean).join(' · ')}</small></button>`)}</div>`);
      } catch (e) { render(box, errorBox(e)); }
    };
    run(q0);
    $('#libform').addEventListener('submit', (e) => { e.preventDefault(); run($('#libq').value); });
    $('#libres').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-ia]'); if (!b) return;
      try {
        const info = await itemFiles(b.dataset.ia);
        if (!info.files.length) { toast('No playable video file in that item', 'err'); return; }
        const pick = (i) => {
          const f = info.files[i];
          mountPlayer({ src: f.url, label: info.title, poster: info.cover, autoplay: true });
          render($('#iainfo'), html`<div class="notice">${icon('info')}<div><b>${info.title}</b> — hosted by the Internet Archive${info.license ? html` · <a href="${safeUrl(info.license)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">license</a>` : ''} · <a href="${archiveUrl(info.id)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">open on archive.org ${icon('ext')}</a>
            ${info.files.length > 1 ? html`<div style="margin-top:10px"><select class="select" id="iafile" style="max-width:420px">${info.files.map((x, k) => html`<option value="${k}" ${k === i ? 'selected' : ''}>${x.name}${x.size ? ` (${(x.size / 1048576).toFixed(0)} MB)` : ''}</option>`)}</select></div>` : ''}</div></div>`);
          $('#iafile')?.addEventListener('change', (ev) => pick(Number(ev.target.value)));
        };
        if (!$('#iainfo')) panel.insertAdjacentHTML('afterbegin', '<div id="iainfo" style="margin-bottom:16px"></div>');
        pick(0);
        stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  on(ctx.el, 'click', '[data-src]', (e, t) => { select(tabs.find((x) => x.id === t.dataset.src)); $(`[data-src="${t.dataset.src}"]`, ctx.el)?.focus({ preventScroll: true }); });
  $('#tabs', ctx.el).addEventListener('keydown', (e) => {
    if (!e.target.closest('[data-src]')) return;
    const index = tabs.findIndex((tab) => tab.id === active.id);
    const next = e.key === 'ArrowRight' ? (index + 1) % tabs.length : e.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault(); select(tabs[next]);
    const button = $(`[data-src="${tabs[next].id}"]`, ctx.el);
    button?.focus({ preventScroll: true });
    revealInTrack($('#tabs'), button);
    setTimeout(syncSlider, 320);
  });
  $('#markbtn').addEventListener('click', () => { const on_ = toggleMark('anime', id, ep); if (on_) { const e = getEntry('anime', id); if (!e || ep > (e.progress || 0)) saveEntry('anime', id, { progress: ep, status: e?.status || 'current' }, { title: item.title, cover: item.cover, total: m.episodes, format: m.format, genres: item.genres, contentRating: item.contentRating }); } });
  $('#autonext').addEventListener('change', (e) => setSetting('autoNext', e.target.checked));
  $('#episode-search')?.addEventListener('input', (event) => {
    const query = event.target.value.trim().toLowerCase(); let visible = 0;
    $$('.ep-row', ctx.el).forEach((row) => {
      const match = !query || row.dataset.ep === query || row.querySelector('.t').textContent.toLowerCase().includes(query);
      row.hidden = !match; if (match) visible++;
    });
    $('#episode-results').textContent = query ? `${visible} episode${visible === 1 ? '' : 's'} found` : '';
  });
  $('#copy-episode').addEventListener('click', async () => {
    try { await copyText(location.href); toast('Episode link copied'); }
    catch { toast('Could not copy the link', 'err'); }
  });
  const onKey = (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'n' && ep < count) go(`/watch/${id}/${ep + 1}${sourceQuery()}`);
    if (e.key.toLowerCase() === 'p' && ep > 1) go(`/watch/${id}/${ep - 1}${sourceQuery()}`);
    if (e.key.toLowerCase() === 't' && !player) toggleTheater();
  };
  document.addEventListener('keydown', onKey);
  ctx.cleanup(() => document.removeEventListener('keydown', onKey));
  ctx.cleanup(subscribe((k) => { if (k === 'marks' || k === 'import') paintEpisodes(); }));

  select(active);
}
