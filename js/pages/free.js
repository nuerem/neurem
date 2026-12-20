// Free & open library: legal free streaming services + public-domain video from
// the Internet Archive, with one search box that drives both.
//
// Nothing on this page embeds or proxies a third-party catalogue: the service
// strip links out, and only Creative-Commons / public-domain items play in the
// built-in player.

import { html, raw, render, $, $$, on, safeUrl, debounce } from '../util.js';
import { icon } from '../ui/icons.js';
import { searchOpenVideo, itemFiles, archiveUrl } from '../api/archive.js';
import { createPlayer } from '../player.js';
import { errorBox, toast } from '../ui/components.js';
import { freeStreamLinks, HEADLINE_FREE_IDS, ACCESS, FREE_STREAM_SERVICES } from '../data/freeStreams.js';

const TOPICS = ['anime', 'japanese animation', 'cartoon', 'animation short', 'silent animation', 'folk tale animation'];
const FILTERS = [['all', 'All sources'], ['ads', 'Free with ads'], ['official', 'Official uploads'], ['library', 'Library card'], ['archive', 'Public domain']];

export default async function free(ctx) {
  ctx.setTitle('Free & open library');
  let q = ctx.query.q || '';
  let filter = FILTERS.some(([id]) => id === ctx.query.access) ? ctx.query.access : 'all';
  let player = null;
  ctx.cleanup(() => player?.destroy());

  // With no query the directory still lists every service (pointing at its home
  // page); with a query each link becomes a search for that title.
  const directory = (term) => {
    const queried = freeStreamLinks(term);
    if (queried.length) return queried;
    return FREE_STREAM_SERVICES.map((service) => ({
      id: service.id, label: service.label, access: service.access, region: service.region,
      color: service.color, home: service.home, note: service.note, url: service.home,
    }));
  };
  let services = directory(q);
  const visible = () => services.filter((service) => filter !== 'archive' && service.access === ACCESS[filter]);

  ctx.render(html`<div class="container page free-page">
    <div class="search-head"><div><h1 class="page-title">Watch anime <span class="grad">free</span></h1>
      <p class="muted">Legal, official and open sources in one place. NullxAnime hosts no video — each service controls its catalogue, region limits and ads.</p></div></div>
    <form class="filter-bar free-search" id="f">
      <div class="filter-search">${icon('search')}<input class="input" id="q" value="${q}" placeholder="Search free services for a title…" aria-label="Search free services"></div>
      <button class="btn primary">${icon('search')} Find free sources</button>
    </form>
    <div class="free-filters" role="group" aria-label="Filter free sources">
      ${FILTERS.map(([id, label]) => html`<button type="button" class="chip ${filter === id ? 'active' : ''}" data-filter="${id}" aria-pressed="${filter === id}">${label}</button>`)}
    </div>
    <div class="notice" style="margin:14px 0 20px">${icon('info')}<div>Most modern anime is licensed per region. If a service has nothing for a title, try another source or the title’s official links. Nothing here hides ads inside another site’s player.</div></div>
    <section class="section" id="services-section">
      <div class="section-head"><div><h2>Free streaming services</h2><div class="sub" id="service-count"></div></div></div>
      <div class="free-grid" id="services"></div>
    </section>
    <section class="section" id="archive-section">
      <div class="section-head"><div><h2>Public-domain &amp; open video</h2><div class="sub">Playable in the built-in player, from the Internet Archive.</div></div></div>
      <div class="chips" style="margin-bottom:14px">${TOPICS.map((t) => html`<button class="chip" data-t="${t}">${t}</button>`)}</div>
      <div id="stage-box"></div>
      <div id="res"></div>
    </section></div>`);

  /* ---------- service grid ---------- */
  const drawServices = () => {
    const list = (filter === 'all' ? services : filter === 'archive' ? [] : visible());
    const favorite = (s) => HEADLINE_FREE_IDS.indexOf(s.id);
    list.sort((a, b) => (favorite(a) === -1 ? 99 : favorite(a)) - (favorite(b) === -1 ? 99 : favorite(b)));
    $('#service-count').textContent = q ? `${list.length} service${list.length === 1 ? '' : 's'} to search for “${q}”` : `${list.length} source${list.length === 1 ? '' : 's'} — enter a title to search them all`;
    render($('#services'), list.length ? list.map((service) => {
      const external = !service.url.startsWith('#');
      return html`<article class="free-card big" style="--svc:${service.color}">
        <span class="free-card-top"><span class="free-mark" aria-hidden="true">${icon('play')}</span>${icon(external ? 'ext' : 'film', 'free-ext')}</span>
        <b>${service.label}</b>
        <span class="free-access">${service.access}</span>
        <small class="free-region">${service.region}</small>
        <p class="free-note">${service.note}</p>
        ${q ? html`<span class="free-query">${icon('search')} “${q}”</span>` : ''}
        <div class="free-actions">
          <a class="btn sm ${external ? '' : 'primary'}" href="${service.url}" ${external ? raw('target="_blank" rel="noopener noreferrer"') : ''}>${external ? html`Open ${icon('ext')}` : html`${icon('play')} Play here`}</a>
          ${external ? html`<a class="btn sm ghost" href="${service.home}" target="_blank" rel="noopener noreferrer" aria-label="Open the ${service.label} home page">Home</a>` : ''}
        </div>
      </article>`;
    }) : html`<div class="empty" style="padding:34px"><h3>No service in this filter</h3><p>Try “All sources”, or search the public-domain library below.</p><button class="btn" data-filter="all">Show all sources</button></div>`);
  };
  drawServices();

  /* ---------- archive library ---------- */
  const run = async (text = q) => {
    const box = $('#res');
    render(box, html`<div class="center-load"><div class="spinner"></div></div>`);
    try {
      const list = await searchOpenVideo(text, 36);
      if (!ctx.alive()) return;
      render(box, list.length ? html`<div class="lib-grid big">${list.map((r) => html`<button class="lib-item" data-ia="${r.id}"><img loading="lazy" src="${r.thumb}" alt="" referrerpolicy="no-referrer"><b class="clamp-2">${r.title}</b><small>${[r.creator, r.year].filter(Boolean).join(' · ')}</small></button>`)}</div>`
        : html`<div class="empty" style="padding:30px 10px"><h3>No open-licensed video for “${text || 'animation'}”</h3><p>The Internet Archive only has public-domain and Creative-Commons works. Use the service list above for licensed anime.</p></div>`);
    } catch (e) { render(box, errorBox(e)); }
  };

  const search = (event) => {
    event?.preventDefault();
    const next = ($('#q').value || '').trim();
    // Keep the URL shareable without a page reload.
    const params = new URLSearchParams();
    if (next) params.set('q', next);
    if (filter !== 'all') params.set('access', filter);
    history.replaceState(null, '', `#/free${params.toString() ? `?${params}` : ''}`);
    q = next;
    services = directory(q);
    drawServices();
    run(q);
  };

  $('#f').addEventListener('submit', search);
  const live = debounce(() => search(), 450);
  $('#q').addEventListener('input', live);
  on(ctx.el, 'click', '[data-filter]', (event, button) => {
    event.preventDefault();
    filter = button.dataset.filter;
    $$('[data-filter]', ctx.el).forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.filter === filter);
      chip.setAttribute('aria-pressed', String(chip.dataset.filter === filter));
    });
    drawServices();
  });
  on(ctx.el, 'click', '[data-t]', (event, t) => { $('#q').value = t.dataset.t; search(); });

  /* ---------- play an open-licensed item ---------- */
  on(ctx.el, 'click', '[data-ia]', async (event, button) => {
    try {
      const info = await itemFiles(button.dataset.ia);
      if (!info.files.length) { toast('No playable file in that item', 'err'); return; }
      const box = $('#stage-box');
      const play = (i) => {
        player?.destroy();
        render(box, html`<div class="stage-wrap" style="margin-bottom:18px"><div class="stage" id="fstage"></div></div>
          <div class="notice" style="margin-bottom:22px">${icon('info')}<div><b>${info.title}</b> · hosted by the Internet Archive${info.license ? html` · <a href="${safeUrl(info.license)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">license</a>` : ''} · <a href="${archiveUrl(info.id)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">archive.org ${icon('ext')}</a>
          ${info.files.length > 1 ? html`<div style="margin-top:10px"><select class="select" id="ff" style="max-width:420px">${info.files.map((f, k) => html`<option value="${k}" ${k === i ? 'selected' : ''}>${f.name}</option>`)}</select></div>` : ''}</div></div>`);
        player = createPlayer($('#fstage'), { src: info.files[i].url, poster: info.cover, label: info.title, autoplay: true });
        $('#ff')?.addEventListener('change', (ev) => play(Number(ev.target.value)));
      };
      play(0);
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { toast(err.message, 'err'); }
  });

  run(q);
}

/** Exposed for the watch page and tests: every known legal free source. */
export { FREE_STREAM_SERVICES };
