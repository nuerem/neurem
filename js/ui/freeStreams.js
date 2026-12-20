// “Where to watch free” — a horizontal strip of legal, free streaming services.
//
// The strip lists only search links to each service. Nothing is embedded, nothing
// is scraped: opening a link leaves NullxAnime and the service decides what it can
// show in the viewer's region.

import { html, $ } from '../util.js';
import { icon } from './icons.js';
import { freeStreamLinks, headlineFreeLinks, ACCESS } from '../data/freeStreams.js';

const ACCESS_ICON = { [ACCESS.ads]: 'tv', [ACCESS.free]: 'play', [ACCESS.official]: 'film', [ACCESS.library]: 'book' };

/**
 * @param {string} title        title to search for
 * @param {object} [options]
 * @param {boolean} [options.headline] limit to the compact headline set
 * @param {string}  [options.id]       element id for the track
 * @param {string}  [options.sub]      override the section subtitle
 */
export function freeStreamRail(title, options = {}) {
  const links = options.headline ? headlineFreeLinks(title) : freeStreamLinks(title);
  if (!links.length) return html``;
  const sub = options.sub || 'Official ad-supported, public-broadcaster and library services. Availability and region limits are set by each service.';
  const total = freeStreamLinks(title).length;
  return html`<section class="section free-streams" aria-labelledby="free-streams-title">
    <div class="section-head">
      <div><h2 id="free-streams-title">Where to watch free</h2><div class="sub">${sub}</div></div>
      ${options.headline && total > links.length ? html`<a class="see-all" href="#/free">All ${total} free services ${icon('chevR')}</a>` : ''}
    </div>
    <div class="rail">
      <button class="rail-btn prev" type="button" data-rail="-1" aria-label="Scroll free services left" aria-controls="${options.id || 'free-stream-track'}">${icon('chevL')}</button>
      <div class="rail-track free-stream-track ${options.id ? '' : ''}" id="${options.id || 'free-stream-track'}">
        ${links.map((link) => html`<a class="free-card" href="${link.url}" ${link.url.startsWith('#') ? '' : html`target="_blank" rel="noopener noreferrer"`} style="--svc:${link.color}">
          <span class="free-card-top"><span class="free-mark" aria-hidden="true">${icon(ACCESS_ICON[link.access] || 'play')}</span>${link.url.startsWith('#') ? '' : icon('ext', 'free-ext')}</span>
          <b>${link.label}</b>
          <span class="free-access">${link.access}</span>
          <small class="free-region">${link.region}</small>
          <span class="free-note">${link.note}</span>
        </a>`)}
      </div>
      <button class="rail-btn next" type="button" data-rail="1" aria-label="Scroll free services right" aria-controls="${options.id || 'free-stream-track'}">${icon('chevR')}</button>
    </div>
  </section>`;
}

/** Compact chips for sidebars and player panels. */
export function freeStreamChips(title, limit = 6) {
  const links = headlineFreeLinks(title).slice(0, limit);
  return html`<div class="free-chips">${links.map((link) => html`<a class="chip free-chip" href="${link.url}" ${link.url.startsWith('#') ? '' : html`target="_blank" rel="noopener noreferrer"`} style="--svc:${link.color}" title="${link.note}">${link.label}${link.url.startsWith('#') ? '' : icon('ext')}</a>`)}</div>`;
}

/** Add the “open the full free directory” shortcut under a strip. */
export function freeStreamFootnote(title) {
  const query = encodeURIComponent(title);
  return html`<p class="free-footnote">${icon('info')} Free services change their catalogues often. <a href="#/free?q=${query}">Browse every free source</a> or check each title’s official links.</p>`;
}

/** Bind once: nothing interactive is needed beyond the shared rail handler. */
export function mountFreeStreams(root = document) {
  void $;
  void root;
}
