// Horizontal carousels: left/right buttons, keyboard support and TV-remote friendly
// scrolling for rails, server tabs and the episode strip.
//
// Everything here works with the existing markup: the markup owns the `.rail-track`
// scroller and renders `.rail-btn` controls; this module only wires behaviour and
// keeps the buttons' disabled state in sync with the scroll position.

import { $ } from '../util.js';

/** Size of one page scroll: most of the visible track, never a sliver. */
export function pageStep(track) {
  const width = track?.clientWidth || 0;
  if (!width) return 0;
  return Math.max(Math.round(width * 0.82), Math.min(width, 180));
}

/**
 * Scroll a track to `left`. Some engines silently ignore smooth programmatic
 * scrolling (older TVs, throttled pages) — if the position did not move at all
 * shortly after, snap there with an instant scroll so the control never feels
 * dead. The snap avoids the `scrollLeft` setter, which smooth `scroll-behavior`
 * can animate (and then abandon) on the same engines.
 */
function scrollTrackTo(track, left) {
  const start = track.scrollLeft;
  const target = Math.max(0, left);
  const snap = () => {
    try {
      track.scrollTo({ left: target, behavior: 'instant' });
      // Some engines do not emit `scroll` for programmatic jumps; fire it so
      // slider arrows re-sync instead of staying stale after a snap.
      track.dispatchEvent(new Event('scroll'));
    } catch {
      try { track.scrollLeft = target; track.dispatchEvent(new Event('scroll')); } catch { /* detached */ }
    }
  };
  try {
    track.scrollTo({ left: target, behavior: 'smooth' });
  } catch {
    snap();
    return;
  }
  setTimeout(() => {
    try { if (track.scrollLeft === start && target !== start) snap(); } catch { /* detached */ }
  }, 350);
}

export function scrollByPage(track, direction) {
  const step = pageStep(track);
  if (!step || !direction) return;
  const max = Math.max(0, track.scrollWidth - track.clientWidth);
  const target = Math.max(0, Math.min(max, track.scrollLeft + direction * step));
  scrollTrackTo(track, target);
}

/** Scroll the smallest amount that brings `item` fully into view. */
export function revealInTrack(track, item) {
  if (!track || !item) return;
  const start = item.offsetLeft;
  const end = start + item.offsetWidth;
  const viewStart = track.scrollLeft;
  const viewEnd = viewStart + track.clientWidth;
  if (start < viewStart) scrollTrackTo(track, Math.max(0, start - 12));
  else if (end > viewEnd) scrollTrackTo(track, end - track.clientWidth + 12);
}

/** Keep the arrow buttons honest: hide (and disable) them at the edges. */
export function syncTrack(track) {
  if (!track) return;
  const max = Math.max(0, track.scrollWidth - track.clientWidth - 1);
  const prev = track.parentElement?.querySelector?.('.rail-btn.prev');
  const next = track.parentElement?.querySelector?.('.rail-btn.next');
  // A single pixel of slack absorbs sub-pixel layout rounding.
  const atStart = track.scrollLeft <= 1;
  const atEnd = track.scrollLeft >= max;
  const overflow = max > 1;
  for (const [button, blocked] of [[prev, atStart], [next, atEnd]]) {
    if (!button) continue;
    button.disabled = !overflow || blocked;
    button.classList.toggle('is-blocked', !overflow || blocked);
  }
}

function setup(track) {
  if (!track || track.dataset.railReady === '1') return;
  track.dataset.railReady = '1';
  const update = () => syncTrack(track);
  track.addEventListener('scroll', update, { passive: true });
  // Cards load lazily and change the scroll width; re-sync after layout settles.
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(update);
    observer.observe(track);
    new MutationObserver(update).observe(track, { childList: true, subtree: false });
    track.addEventListener('nx:dispose-rail', () => observer.disconnect(), { once: true });
  }
  update();
}

/**
 * Attach arrow behaviour to any horizontal scroller. `options.prevSelector` and
 * `options.nextSelector` find the two buttons; `options.getTrack` returns the
 * scroller itself. Safe to call repeatedly (it is idempotent per track).
 */
export function attachSlider(track, prev, next) {
  if (!track || track.dataset.sliderReady === '1') return;
  track.dataset.sliderReady = '1';
  const sync = () => {
    const max = Math.max(0, track.scrollWidth - track.clientWidth - 1);
    const overflow = max > 1;
    if (prev) prev.disabled = !overflow || track.scrollLeft <= 1;
    if (next) next.disabled = !overflow || track.scrollLeft >= max;
    track.parentElement?.classList.toggle?.('is-static', !overflow);
  };
  if (prev) prev.addEventListener('click', (event) => { event.preventDefault(); scrollByPage(track, -1); });
  if (next) next.addEventListener('click', (event) => { event.preventDefault(); scrollByPage(track, 1); });
  track.addEventListener('scroll', sync, { passive: true });
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(sync);
    observer.observe(track);
    track.addEventListener('nx:dispose-slider', () => observer.disconnect(), { once: true });
  }
  track.__nxSync = sync;
  sync();
}

/** Re-check the arrows of a slider after its content changes. */
export const syncSlider = (track) => { track?.__nxSync?.(); };

/* ---------------- Event delegation (install once, app-wide) ---------------- */

let installed = false;

export function installCarousels() {
  if (installed) return;
  installed = true;

  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-rail]');
    if (!button || button.disabled) return;
    const track = button.parentElement?.querySelector?.('.rail-track');
    if (!track) return;
    event.preventDefault();
    scrollByPage(track, Number(button.dataset.rail) || 0);
  });

  // Arrow keys inside a focused carousel move it, not the page.
  document.addEventListener('keydown', (event, ...rest) => {
    void rest;
    const track = event.target instanceof Element ? event.target.closest('.rail-track') : null;
    if (!track || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.target.closest('input, select, textarea, .vp, [role="tablist"]')) return;
    event.preventDefault();
    scrollByPage(track, event.key === 'ArrowRight' ? 1 : -1);
    // Move focus with the carousel so remotes follow the highlighted card.
    const cards = [...track.children].filter((child) => child.offsetParent !== null);
    const focused = document.activeElement?.closest?.('.card, .rank-item');
    if (!focused) return;
    const index = cards.indexOf(focused.closest('.card')?.parentElement || focused);
    const target = cards[index];
    if (target) $('.poster, a, button', target)?.focus?.({ preventScroll: true });
  }, true);

  // Re-check arrows when rails are added; batching keeps this cheap on busy pages.
  let scheduled = false;
  const observer = new MutationObserver((records) => {
    const touched = records.some((record) => (record.target instanceof Element && record.target.closest('.rail'))
      || [...record.addedNodes].some((node) => node instanceof Element && (node.matches('.rail, .rail-track') || node.querySelector?.('.rail-track'))));
    if (!touched || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      document.querySelectorAll('.rail-track').forEach((track) => {
        setup(track);
        syncTrack(track);
      });
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('resize', () => {
    document.querySelectorAll('.rail-track').forEach(syncTrack);
  }, { passive: true });

  // First paint: wire whatever already exists.
  const ready = () => document.querySelectorAll('.rail-track').forEach(setup);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
}

/** Wire a freshly rendered rail (used by pages that re-render often). */
export function mountCarousels(root = document) {
  root.querySelectorAll('.rail-track').forEach(setup);
}
