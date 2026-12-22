// End-to-end smoke test with a real headless Chrome and fully mocked APIs (no internet needed).
//   npm test                     → runs all checks
//   SHOTS=1 npm test             → also writes screenshots to tests/__screens__/
// Chrome: set CHROME_PATH, otherwise @sparticuz/chromium is used.

import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { serve } from './serve.mjs';
import { anilist, mangadex, archive, imageFor } from './mock.mjs';

// Publish unexpected browser-test failures as actionable GitHub annotations.
if (process.env.GITHUB_ACTIONS) {
  const report = (error) => {
    const message = String(error?.stack || error).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.error(`::error::${message}`);
    process.exitCode = 1;
  };
  process.on('uncaughtException', report);
  process.on('unhandledRejection', report);
}

const PORT = 8123;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = !!process.env.SHOTS;
if (SHOTS) mkdirSync(new URL('./__screens__/', import.meta.url), { recursive: true });

async function launch() {
  let executablePath = process.env.CHROME_PATH, args = [];
  if (!executablePath) {
    const { default: chromium } = await import('@sparticuz/chromium');
    executablePath = await chromium.executablePath(); args = chromium.args;
  }
  return puppeteer.launch({ executablePath, headless: 'shell', args: [...args, '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
}

const json = (obj) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(obj) });

let mockProviderEndpoints = false;
let mockMangaGateway = false;
let useLiveGateway = false;
let mockNextRelease = false;
let blockMangaDex = false;
let blockAllManga = false;
let blockSampleImage = false;
let blockReaderImages = false;
let heldImage = null; // { match: (url) => boolean, requests: [] } holds matching image responses until released
const networkRequests = [];
const releaseQueries = [];
const adultQueries = [];
async function mockNetwork(page) {
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const url = req.url();
    let u = new URL(url);
    const gatewayRequest = u.hostname === 'manga-gateway.test';
    if (gatewayRequest) { const parts = u.pathname.match(/^\/(asura|vortex)(\/.*)$/); if (parts) u = new URL((parts[1] === 'asura' ? 'https://api.asurascans.com/api' : 'https://api.vortexscans.org') + parts[2] + u.search); }
    networkRequests.push(url);
    if (u.origin === new URL(BASE).origin && u.pathname === '/js/data/release.js' && mockNextRelease) return req.respond({ status: 200, contentType: 'text/javascript', body: "export const RELEASE = { id: 'test-next-release', title: 'Future update', changes: ['New future feature'] };" });
    if (u.origin === new URL(BASE).origin && u.pathname === '/js/config.js' && (!useLiveGateway || mockProviderEndpoints || mockMangaGateway)) return req.respond({ status: 200, contentType: 'text/javascript', body: `export const PROVIDER_ENDPOINTS = Object.freeze({ kitsuneApi: '${mockProviderEndpoints ? 'https://kitsune-api.test/api' : ''}', streamWorker: '${mockProviderEndpoints ? 'https://stream.test' : ''}', aniPub: '${mockProviderEndpoints ? 'https://anipub.test' : ''}', mangaGateway: '${mockMangaGateway ? 'https://manga-gateway.test' : ''}' });` });
    if (u.origin === new URL(BASE).origin) return req.continue();
    // Public CORS relays stay offline in tests so provider-failure paths are
    // deterministic on runners with real internet access.
    if (['api.allorigins.win', 'r.jina.ai', 'api.codetabs.com', 'corsproxy.io'].includes(u.hostname)) return req.respond({ status: 503, contentType: 'text/plain', body: 'relay offline in tests' });
    // Held requests let a test stall a specific provider (e.g. to exercise the embed watchdog).
    if (heldImage && heldImage.match(url)) { heldImage.requests.push(req); return; }
    if (['supaplay.fun', 'aniembed.se', 'www.moviesnexus.fun', 'megavid.buzz', 'shonen.to', 'vidlink.pro', 'strm.cx', 'ani.pm', 'babastream.top', 'cdn.4animo.xyz', 'vidnest.fun', 'anilink.cc'].includes(u.hostname)) return req.respond({ status: 200, contentType: 'text/html', body: '<html><body>Episode player mock</body></html>' });
    // Companion open-source APIs: AniZip metadata, AniSkip timings, trace.moe scene search.
    if (u.hostname === 'api.ani.zip' && u.pathname === '/mappings') {
      const id = Number(u.searchParams.get('anilist_id'));
      return req.respond(json(id === 1000 ? {
        mappings: { mal_id: 5000, kitsu_id: 4000, anidb_id: 1, themoviedb_id: 900, imdb_id: 'tt900' },
        episodes: {
          1: { episodeNumber: 1, title: { en: 'The Journey Begins', 'x-jat': 'Tabidachi' }, image: 'https://img.anilist.test/ep1.jpg', overview: 'Mock episode one synopsis from AniZip.', airDate: '2023-09-29', runtime: 24, rating: 8.4 },
          2: { episodeNumber: 2, title: { en: 'Second Steps' }, image: 'https://img.anilist.test/ep2.jpg', overview: 'Mock episode two synopsis.', airDate: '2023-10-06', runtime: 24, rating: 8.1 },
        },
      } : { mappings: {}, episodes: {} }));
    }
    if (u.hostname === 'api.aniskip.com' && u.pathname.startsWith('/v2/skip-times/')) {
      const [, , , mal, ep] = u.pathname.split('/');
      return req.respond(json(Number(mal) === 5000 && Number(ep) === 1 ? { found: true, results: [
        { skipType: 'op', interval: { startTime: 12.5, endTime: 102.5 } },
        { skipType: 'ed', interval: { startTime: 1300, endTime: 1390 } },
      ] } : { found: false, results: [] }));
    }
    if (u.hostname === 'api.trace.moe' && u.pathname === '/search') {
      return req.respond(json({ result: [
        { anilist: { id: 1000, title: { romaji: 'Mock Frieren', english: 'Mock Frieren: Beyond Journey', native: 'Mock' }, isAdult: false }, episode: 2, from: 61.2, to: 63.1, similarity: 0.9512, image: 'https://img.anilist.test/scene-hd.jpg', video: 'https://img.anilist.test/scene-hd.mp4' },
        { anilist: { id: 1099, title: { romaji: 'Adult Mock' }, isAdult: true }, episode: 1, from: 10, to: 12, similarity: 0.9, image: 'https://img.anilist.test/adult.jpg' },
      ] }));
    }
    if (u.hostname === 'api.aniweeb.net') return req.respond({ status: 200, contentType: 'text/html', body: '<html><body>Aniweeb episode mock</body></html>' });
    if (u.hostname === 'megaplay.buzz') return req.respond({ status: 200, contentType: 'text/html', body: '<html><body>Episode player mock</body></html>' });
    if (u.hostname === 'kitsune-api.test' && u.pathname === '/api/episodes/mkissa/1000') return req.respond(json({ providers: { mkissa: { episodes: { sub: [{ id: 'watch/mkissa/1000/sub/mkissa-1', number: 1 }] } } } }));
    if (u.hostname === 'kitsune-api.test' && u.pathname.startsWith('/api/watch/mkissa/')) return req.respond(json({ sources: [{ name: 'Ok', type: 'iframe', url: 'https://senshi-embed.test/one', extractedUrl: 'https://media.test/mkissa.mp4', extractedType: 'mp4' }] }));
    if (u.hostname === 'kitsune-api.test' && u.pathname === '/api/episodes/1000') return req.respond(json({ providers: { aniwaves: { episodes: { sub: [{ id: 'watch/aniwaves/1000/sub/aniwaves-1', number: 1 }] } }, senshi: { episodes: { sub: [{ id: 'watch/senshi/1000/sub/senshi-1', number: 1 }] } } } }));
    if (u.hostname === 'kitsune-api.test' && u.pathname.startsWith('/api/watch/')) return req.respond(json({ streams: [{ server: 'First', type: 'embed', url: 'https://senshi-embed.test/one' }, { server: 'Second', type: 'embed', url: 'https://senshi-embed.test/two' }] }));
    if (u.hostname === 'stream.test' && u.pathname === '/senshi') return req.respond(json({ streams: [{ server: 'Senshi', type: 'embed', url: 'https://senshi-embed.test/one' }, { server: 'FileMoon', type: 'embed', url: 'https://senshi-embed.test/two' }] }));
    if (u.hostname === 'senshi-embed.test') return req.respond({ status: 200, contentType: 'text/html', body: 'Mirror mock' });
    if (u.hostname === 'stream.test' && u.pathname === '/search') return req.respond(json({ results: [{ slug: 'mock-series', title: 'Mock anime' }] }));
    if (u.hostname === 'stream.test' && u.pathname === '/series') return req.respond(json({ episodes: [{ number: 1, sub: true, dub: false }] }));
    if (u.hostname === 'stream.test' && u.pathname === '/watch') return req.respond(json({ streams: [{ url: 'https://stream.test/media?token=mock', type: 'mp4', server: 'test' }] }));
    if (u.hostname === 'anipub.test' && u.pathname.startsWith('/api/search/')) return req.respond(json([{ Name: 'Mock anime', Id: 42 }]));
    if (u.hostname === 'anipub.test' && u.pathname === '/AniPlayer/42/1') return req.respond({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<section class="video-section"><div class="video-container"><video><source src="/videos/episode.mp4"></video></div></section>' });
    if (u.hostname === 'anipub.test' && u.pathname.startsWith('/AniPlayer/')) return req.respond({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<section class="video-section"><div class="video-container"><iframe src="https://anipub.test/video-embed"></iframe></div></section>' });
    if (u.hostname === 'anipub.test' && u.pathname === '/video-embed') return req.respond({ status: 200, contentType: 'text/html', body: 'Episode player mock' });
    if (u.hostname === 'graphql.anilist.co') { const body = req.postData() || '{}'; if (body.includes('RecentEpisodes')) releaseQueries.push(JSON.parse(body)); if (body.includes('isAdult: true')) adultQueries.push(JSON.parse(body)); return req.respond(json(anilist(body))); }
    if (blockAllManga && !gatewayRequest && ['api.asurascans.com', 'api.vortexscans.org', 'api.mangadex.org'].includes(u.hostname)) return req.respond({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    if (u.hostname === 'api.asurascans.com') {
      const comic = { slug: 'mock-series', title: 'Mock Asura Manhwa', type: 'manhwa', status: 'ongoing', cover: 'https://cdn.asurascans.com/asura-images/covers/mock.webp', description: '<p>A mock series.</p>', chapter_count: 2 };
      const chapters = [{ number: 2, is_premium: true, page_count: 2 }, { number: 1, is_premium: false, page_count: 3 }];
      if (u.pathname === '/api/series') return req.respond(json({ data: [comic], meta: { total: 1 } }));
      if (u.pathname === '/api/series/mock-series') return req.respond(json({ series: comic }));
      if (u.pathname === '/api/series/mock-series/chapters') return req.respond(json({ data: chapters }));
      if (u.pathname === '/api/series/mock-series/chapters/1') return req.respond(json({ data: { is_locked: false, chapter: { number: 1, series_slug: 'mock-series', pages: [1, 2, 3].map((i) => ({ url: `https://cdn.asurascans.com/asura-images/chapters/mock-series/1/${i}.webp` })) } } }));
      return req.respond({ status: 404, body: '' });
    }
    if (u.hostname === 'api.vortexscans.org' || u.hostname === 'api.hivetoons.org') {
      const host = u.hostname === 'api.vortexscans.org' ? 'storage.vortexscans.org' : 'storage.hivetoon.com';
      const comic = { id: 709, slug: 'mock-iken', postTitle: 'Mock Iken', seriesType: 'MANHWA', seriesStatus: 'ONGOING', featuredImage: `https://${host}/upload/cover.webp`, postContent: 'A series' };
      const chapters = [{ id: 2, number: 2, isLocked: true, isAccessible: false, price: 100 }, { id: 3, number: 3, isShortLinkLocked: true, isAccessible: true, price: 0 }, { id: 1, number: 1, isLocked: false, isAccessible: true, price: 0 }];
      if (u.pathname === '/api/query') return req.respond(json({ posts: [u.searchParams.get('searchTerm') ? { ...comic, postTitle: 'Mock Asura Manhwa' } : comic], totalCount: 1 }));
      if (u.pathname === '/api/post') return req.respond(json({ post: comic }));
      if (u.pathname === '/api/chapters') return req.respond(json({ post: { chapters } }));
      if (u.pathname === '/api/chapter') return req.respond(json({ chapter: { id: 1, mangaPostId: 709, price: 0, images: [{ order: 1, url: `https://${host}/upload/2.webp` }, { order: 0, url: `https://${host}/upload/1.webp` }, { order: 2, url: 'https://evil.example/page.webp' }] } }));
      return req.respond({ status: 404, body: '' });
    }
    if (u.hostname === 'api.omegascans.org') {
      const comic = { id: 758, series_slug: 'mock-omega', title: 'Mock Omega', series_type: 'Comic', status: 'Ongoing', thumbnail: 'https://media.omegascans.org/file/cover.webp', description: 'Adult catalogue' };
      const chapters = [{ chapter_slug: 'chapter-2', chapter_name: 'Chapter 2', price: 10 }, { chapter_slug: 'chapter-1', chapter_name: 'Chapter 1', price: 0 }];
      if (u.pathname === '/query') return req.respond(json({ data: [comic], meta: { current_page: 1, last_page: 1 } }));
      if (u.pathname === '/series/mock-omega') return req.respond(json(comic));
      if (u.pathname === '/chapter/query') return req.respond(json({ data: chapters }));
      if (u.pathname === '/chapter/mock-omega/chapter-1') return req.respond(json({ chapter: { series_id: 758, chapter_slug: 'chapter-1', price: 0, chapter_data: { images: ['https://media.omegascans.org/file/1.webp', 'https://evil.example/2.webp'] } } }));
      return req.respond({ status: 404, body: '' });
    }
    if (blockSampleImage && u.hostname === 'cdn.asurascans.com' && u.pathname.includes('martial-god-regressed')) return req.abort();
    if (blockReaderImages && u.hostname === 'uploads.mangadex.org' && u.pathname.startsWith('/data/')) return req.abort();
    if (u.hostname === 'api.mangadex.org') return req.respond(blockMangaDex ? { status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' } : json(mangadex(url)));
    if (u.hostname === 'archive.org' && !u.pathname.startsWith('/download') && !u.pathname.startsWith('/services')) return req.respond(json(archive(url)));
    if (/\.(jpg|jpeg|png|webp)(\?|$)|services\/img|\/uploads\.mangadex/i.test(url) || /anilist|mangadex|archive\.org\/services/.test(u.hostname + u.pathname)) {
      return req.respond({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: imageFor(url) });
    }
    if (u.hostname.includes('youtube')) return req.respond({ status: 200, contentType: 'text/html', body: '<html><body style="background:#111;color:#fff;font:20px sans-serif;display:grid;place-items:center;height:100vh">YouTube player (mock)</body></html>' });
    return req.abort();
  });
}

const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok && process.env.GITHUB_ACTIONS) console.error(`::error::Check failed: ${name}`); };

const server = await serve(PORT);
const browser = await launch();
let failed = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`console: ${m.text()}`); });
  await mockNetwork(page);

  const visit = async (hash, selector, { timeout = 8000, shot } = {}) => {
    await page.goto(`${BASE}?nosw#${hash}`, { waitUntil: 'domcontentloaded' });
    if (hash !== '/') await page.reload({ waitUntil: 'domcontentloaded' });
    try { await page.waitForSelector(selector, { timeout }); } catch { /* checked below */ }
    await new Promise((r) => setTimeout(r, 450));
    const ok = !!(await page.$(selector));
    if (SHOTS && shot) await page.screenshot({ path: new URL(`./__screens__/${shot}.png`, import.meta.url).pathname });
    return ok;
  };
  const text = (sel) => page.$eval(sel, (e) => e.textContent.trim()).catch(() => '');
  const count = (sel) => page.$$eval(sel, (e) => e.length).catch(() => 0);
  // Wait until the stage iframe points at a path suffix (used after retries that first re-try direct playback).
  const waitFrame = (suffix, timeout = 6000) => page.waitForFunction((p) => {
    const f = document.querySelector('#stage iframe');
    try { return !!f && new URL(f.src).pathname.endsWith(p); } catch { return false; }
  }, { timeout }, suffix).then(() => true).catch(() => false);
  // Activate a control from the DOM (immune to sticky-header hit testing).
  const __activate = (selector) => page.$eval(selector, (element) => element.click());
  // Scroll a strip to one of its chips using the shared carousel helper.
  // Returns the settled scroll position plus geometry so failures can be diagnosed.
  const __stripReveal = (itemSelector) => page.evaluate(async (selector) => {
    const { revealInTrack } = await import('./js/ui/scrollRail.js');
    const item = document.querySelector(selector);
    const track = item.closest('.ep-strip-track, .rail-track, .tabs-scroll');
    const geo = { offsetLeft: item.offsetLeft, offsetWidth: item.offsetWidth, clientWidth: track.clientWidth, scrollWidth: track.scrollWidth, scrollLeft: track.scrollLeft };
    revealInTrack(track, item);
    const timeline = [track.scrollLeft];
    for (let i = 0; i < 12; i++) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      timeline.push(track.scrollLeft);
    }
    return { left: track.scrollLeft, timeline, geo };
  }, itemSelector);

  console.log('Update notices');
  check('new release opens an accessible violet status window and traps keyboard focus', await (async () => {
    await visit('/', '#update-notice');
    await page.keyboard.press('Tab');
    return await page.$eval('#update-notice', async (el) => {
      const { RELEASE } = await import('./js/data/release.js');
      const dialog = el.querySelector('[role="dialog"]'), button = el.querySelector('.update-ok');
      const bg = getComputedStyle(dialog).backgroundColor;
      // Read against the release notes the page actually shipped, so this test
      // keeps working when only the curated notes change.
      const text = dialog.textContent;
      return dialog.getAttribute('aria-modal') === 'true' && text.includes(RELEASE.title) &&
        RELEASE.changes.some((change) => text.includes(change.slice(0, 24))) && document.activeElement === button && bg.startsWith('rgba(22, 12, 48,');
    });
  })());
  check('system window animates and respects reduced motion', await (async () => {
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'off'));
    const animated = await page.$eval('.update-sigil', (el) => getComputedStyle(el).animationName === 'update-glow');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const reduced = await page.$eval('.update-sigil', (el) => getComputedStyle(el).animationName === 'none');
    await page.emulateMediaFeatures([]);
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'on'));
    const lightweight = await page.$eval('.update-sigil', (el) => getComputedStyle(el).animationName === 'update-soft-glow');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const lightweightReduced = await page.$eval('.update-sigil', (el) => getComputedStyle(el).animationName === 'none') && await page.$eval('.update-window', (el) => getComputedStyle(el).animationName === 'none');
    await page.emulateMediaFeatures([]);
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'auto'));
    return animated && reduced && lightweight && lightweightReduced;
  })());
  check('shattering intro is decorative, lightweight and respects reduced motion', await (async () => {
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'off'));
    const normal = await page.$eval('.update-rupture', (el) => el.getAttribute('aria-hidden') === 'true' && getComputedStyle(el).pointerEvents === 'none' && getComputedStyle(el.querySelector('.glass-cracks path')).animationName === 'crack-draw' && el.querySelectorAll('.shard').length === 6);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const reduced = await page.$eval('.update-rupture', (el) => getComputedStyle(el).display === 'none');
    await page.emulateMediaFeatures([]);
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'on'));
    const light = await page.$eval('.update-rupture', (el) => getComputedStyle(el.querySelector('.glass-shards')).display === 'none' && getComputedStyle(el).display !== 'none');
    await page.evaluate(async () => { const s = await import('./js/store.js'); s.setSetting('reduceMotion', true); });
    const manual = await page.$eval('.update-rupture', (el) => getComputedStyle(el).display === 'none');
    await page.evaluate(async () => { const s = await import('./js/store.js'); s.setSetting('reduceMotion', false); s.setSetting('performanceMode', 'auto'); });
    return normal && reduced && light && manual;
  })());
  check('release stays visible until acknowledged, then stays dismissed', await (async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#update-notice');
    const wasVisible = !!(await page.$('#update-notice'));
    await page.click('#update-notice .update-ok');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#app .route-root');
    return wasVisible && !(await page.$('#update-notice'));
  })());
  check('a new release displays new notes and can be acknowledged', await (async () => {
    mockNextRelease = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#update-notice');
    const changed = (await text('#update-notice')).includes('New future feature');
    await page.click('#update-notice .update-ok');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#app .route-root');
    const dismissed = !(await page.$('#update-notice'));
    mockNextRelease = false;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#update-notice .update-ok');
    await page.click('#update-notice .update-ok'); // restore the actual release after simulating a rollback
    return changed && dismissed;
  })());
  check('release notes can be reopened from the footer', await (async () => {
    await page.$eval('[data-action="whats-new"]', (el) => el.click());
    const exists = !!(await page.$('#update-notice'));
    await page.keyboard.press('Escape');
    return exists && !(await page.$('#update-notice'));
  })());

  console.log('Anime');
  check('home renders hero + rails', await visit('/', '.hero-slide.active', { shot: 'home' }) && (await count('.rail .card')) > 30);
  check('hero watch action links to the episode', (await page.$eval('.hero-slide.active .hero-actions a', (e) => e.getAttribute('href'))).startsWith('#/watch/'));
  check('hero tabs support keyboard navigation', await (async () => {
    await page.focus('#hero [data-dot="0"]'); await page.keyboard.press('ArrowRight');
    return (await page.$eval('#hero [data-dot="1"]', (e) => e.getAttribute('aria-selected'))) === 'true' && (await page.$eval('.hero-slide.active', (e) => e.dataset.i)) === '1';
  })());
  check('hero controls pause and select slides without eagerly loading all images', await (async () => {
    await visit('/search', '#results');
    await visit('/', '.hero-slide.active');
    const lazy = await count('.hero-slide:not(.active) img[data-hero-src]');
    await page.click('[data-hero-pause]');
    await page.click('[data-hero-next]');
    const next = await page.$eval('.hero-slide.active', (el) => el.dataset.i === '1' && !!el.querySelector('img').getAttribute('src'));
    await page.click('[data-hero-prev]');
    await page.$eval('#hero', (el) => el.dispatchEvent(new MouseEvent('mouseleave')));
    await new Promise((r) => setTimeout(r, 8400));
    const stayed = await page.$eval('.hero-slide.active', (el) => el.dataset.i === '0');
    const pressed = await page.$eval('[data-hero-pause]', (el) => el.getAttribute('aria-pressed') === 'true');
    await page.click('[data-hero-pause]');
    return lazy > 0 && next && stayed && pressed && await page.$eval('[data-hero-pause]', (el) => el.getAttribute('aria-pressed') === 'false');
  })());
  check('system reduced motion starts carousel paused', await (async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await visit('/search', '#results');
    await visit('/', '.hero-slide.active');
    const disabled = await page.$eval('[data-hero-pause]', (el) => el.disabled && el.getAttribute('aria-pressed') === 'true');
    await page.emulateMediaFeatures([]); return disabled;
  })());
  check('ranking: top 10 with big numerals right under the hero', (await count('#rank-track .rank-item')) === 10 && (await page.$eval('.hero + .container > .ranking', () => true).catch(() => false)));
  check('ranking tabs switch lists', await (async () => { const a = await text('#rank-track .card .title'); await page.click('[data-rank="top"]'); await new Promise((r) => setTimeout(r, 200)); return (await count('#rank-track .rank-item')) === 10 && a.length > 0; })());
  check('recently updated links straight to the episode', await (async () => { await page.waitForSelector('#recent .card', { timeout: 5000 }); return (await page.$eval('#recent .card .poster', (e) => e.getAttribute('href'))).startsWith('#/watch/'); })());
  check('new releases, airing soon, upcoming-with-dates rails', (await page.$$eval('.section-head h2', (h) => h.map((x) => x.textContent))).filter((t) => ['New releases', 'Airing soon', 'Upcoming anime'].includes(t)).length === 3 && (await page.content()).includes('Premieres Jan'));
  check('hero title is plain text (XSS-safe)', !(await page.$eval('.hero', (e) => e.innerHTML)).includes('<script'));
  check('genres filtered (no adult genre)', !(await page.content()).includes('Hentai'));
  check('detail page', await visit('/anime/1000', '.detail-title', { shot: 'anime' }) && (await text('.detail-title')).length > 2);
  check('detail strips <script> from synopsis', !(await page.$eval('#desc', (e) => e.innerHTML)).includes('<script') && (await page.$eval('#desc', (e) => e.innerHTML)).includes('<i>unforgettable</i>'));
  check('detail lists episodes', (await count('.ep')) >= 5);
  check('detail omits official streams and trailers', (await count('.stream-link, [data-trailer]')) === 0);
  check('season picker follows related seasons and displays only aired episodes', await (async () => {
    await page.waitForFunction(() => document.querySelectorAll('#season-select option').length >= 3, { timeout: 10000 });
    const eps = await count('.ep');
    const options = await page.$$eval('#season-select option', (nodes) => nodes.map((o) => o.value));
    const local = (await text('.notice')).includes('Episode 6') && (await text('.notice')).includes('Provider release times may differ');
    return eps === 5 && options.includes('1001') && options.includes('1002') && local;
  })());
  check('next-airing time uses the viewer timezone', await (async () => {
    await page.emulateTimezone('Asia/Manila');
    await visit('/anime/1000', '.notice time');
    const ok = await page.$eval('.notice', (el) => el.textContent.includes('Asia/Manila') && !!el.querySelector('time')?.dateTime);
    await page.emulateTimezone('UTC');
    return ok;
  })());
  check('unreleased episodes cannot open a player', await (async () => {
    await visit('/watch/1004/1', '.empty h3');
    const ok = (await text('.empty')).includes('No aired episodes listed yet') && !(await page.$('#stage iframe'));
    await visit('/anime/1000', '.ep');
    return ok;
  })());
  check('anime mark toggles once after repeated redraws', await (async () => {
    for (let i = 0; i < 3; i++) { await page.$eval('[data-mark="1"]', (e) => e.click()); }
    const marked = (await page.$eval('[data-mark="1"]', (e) => e.getAttribute('aria-label'))) === 'Mark unwatched';
    await page.$eval('[data-mark="1"]', (e) => e.click());
    return marked;
  })());
  check('mark all batches anime updates', await page.evaluate(async () => {
    const { setMarks } = await import('./js/store.js');
    const root = document.querySelector('.route-root');
    const observer = new MutationObserver(() => {});
    observer.observe(root, { childList: true });
    document.querySelector('[data-markall]').click();
    const renders = observer.takeRecords().length;
    observer.disconnect();
    setMarks('anime', '1000', []);
    return renders > 0 && renders <= 2;
  }));
  check('watch page defaults to the episode player without setup', await visit('/watch/1000/1', '#stage iframe', { shot: 'watch' }) && await page.$eval('#stage iframe', (e) => { const u = new URL(e.src); return u.hostname === 'megaplay.buzz' && u.pathname === '/stream/ani/1000/1/sub' && !e.hasAttribute('sandbox'); }) && !(await page.$('#deployment-url')));
  check('unavailable MKissa is not presented as a playable provider', !(await page.$('[data-src="mkissa"]')));
  check('instant player remembers audio and episode', await (async () => {
    await page.click('[data-instant-audio="dub"]');
    const switched = await waitFrame('/1000/1/dub');
    // A full navigation avoids racing the router's re-render: the saved audio
    // choice must survive a reload on the next episode.
    await visit('/watch/1000/2', '#stage iframe');
    const remembered = await page.$eval('#stage iframe', (e) => new URL(e.src).pathname.endsWith('/1000/2/dub'));
    if (!switched || !remembered) {
      const state = await page.evaluate(() => ({ src: document.querySelector('#stage iframe')?.src, saved: JSON.parse(localStorage.getItem('nx:settings') || '{}').instantAudio, hash: location.hash }));
      throw new Error(`audio memory failed: ${JSON.stringify(state)}`);
    }
    await visit('/watch/1000/1', '#stage iframe'); await page.click('[data-instant-audio="sub"]');
    return await waitFrame('/1000/1/sub');
  })());
  check('optional popup protection constrains the instant player', await (async () => {
    await page.$eval('[data-instant-protect]', (e) => e.click());
    const sandbox = await page.$eval('#stage iframe', (f) => f.getAttribute('sandbox'));
    const on = await page.$eval('[data-instant-protect]', (e) => e.getAttribute('aria-pressed') === 'true');
    await page.$eval('[data-instant-protect]', (e) => e.click());
    const unprotected = await page.waitForFunction(() => { const f = document.querySelector('#stage iframe'); return !!f && !f.hasAttribute('sandbox'); }, { timeout: 6000 }).then(() => true).catch(() => false);
    return on && sandbox && !sandbox.includes('allow-popups') && !sandbox.includes('allow-top-navigation') && unprotected;
  })());
  check('sandbox rejection has an explicit, warned retry without protection', await (async () => {
    await page.$eval('[data-instant-protect]', (e) => e.click());
    const warning = await page.$eval('#player-notice', (e) => e.textContent.includes('Remove sandbox') && e.textContent.includes('popups'));
    await page.$eval('[data-allow-instant]', (e) => e.click());
    const reset = await waitFrame('/1000/1/sub') && await page.$eval('#stage iframe', (e) => !e.hasAttribute('sandbox'));
    const retained = await page.evaluate(async () => (await import('./js/store.js')).getSettings().instantPopupProtection === false);
    await new Promise((r) => setTimeout(r, 150));
    return warning && reset && retained && !(await page.$('[data-allow-instant]'));
  })());
  check('TV playback help reports capabilities without promising provider support', await (async () => {
    await page.$eval('#tv-playback-help summary', (e) => e.click());
    await page.waitForFunction(() => document.querySelector('#tv-playback-capabilities').textContent.includes('H.264'));
    return await page.$eval('#tv-playback-help', (e) => e.textContent.includes('cannot be guaranteed') && e.textContent.includes('does not test a particular stream'));
  })());
  check('instant player ignores messages from other windows', await (async () => {
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { origin: 'https://megaplay.buzz', source: window, data: { event: 'complete', currentTime: 60, duration: 60 } })));
    return !(await page.$eval('#markbtn', (e) => e.classList.contains('on')));
  })());
  check('watch page has server and episode sliders with disabled edges', await (async () => {
    const servers = await count('#server-slider [data-servers]');
    const strip = await count('#episode-strip .ep-chip');
    const current = await page.$eval('#episode-track .ep-chip.current', (e) => e.textContent.trim());
    const prevDisabled = await page.$eval('#episode-strip [data-epdir="-1"]', (e) => e.disabled);
    if (!(servers === 2 && strip >= 5 && current === '1' && prevDisabled === true)) throw new Error(`sliders: servers=${servers} chips=${strip} current=${current} prevDisabled=${prevDisabled}`);
    return true;
  })());
  check('watch episode strip slides across a long series', await (async () => {
    // A short mock series fits on desktop, so verify the strip against a
    // narrow viewport where the same markup really overflows.
    await page.setViewport({ width: 380, height: 800 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await visit('/watch/1001/1', '#episode-strip [data-epdir="1"]');
    const overflow = await page.$eval('#episode-track', (e) => e.scrollWidth - e.clientWidth > 2);
    // The strip stays inside the viewport, so its overflow is a scroller, not a
    // layout blow-out hidden by `overflow-x: hidden` on the body.
    const fits = await page.$eval('.episode-strip', (e) => e.getBoundingClientRect().width <= innerWidth);
    if (!overflow || !fits) {
      const layout = await page.evaluate(() => ({ viewport: innerWidth, strip: document.querySelector('.episode-strip')?.getBoundingClientRect().width, track: document.querySelector('#episode-track')?.getBoundingClientRect().width, cols: getComputedStyle(document.querySelector('.watch')).gridTemplateColumns }));
      throw new Error(`layout: ${JSON.stringify(layout)}`);
    }
    const reveal = await __stripReveal('#episode-track .ep-chip[data-epstrip="14"]');
    const before = reveal.left;
    const trackBox = await page.$eval('#episode-track', (e) => ({ width: e.clientWidth, scroll: e.scrollWidth }));
    const link = await page.$eval('#episode-track .ep-chip[data-epstrip="14"]', (e) => e.getAttribute('href'));
    if (link !== '#/watch/1001/14') throw new Error(`episode chip link was lost: ${link}`);
    const prevEnabled = await page.$eval('#episode-strip [data-epdir="-1"]', (e) => !e.disabled);
    const chips = await count('#episode-track .ep-chip');
    await page.setViewport({ width: 1440, height: 900 });
    if (!overflow || before <= 0 || !prevEnabled) throw new Error(`strip: chips=${chips} overflow=${overflow} scrolled=${before} prev=${prevEnabled} track=${JSON.stringify(trackBox)} reveal=${JSON.stringify(reveal)}`);
    return true;
  })());
  check('watch page offers an up-next episode card', await (async () => {
    await visit('/watch/1000/1', '#up-next .up-next-card');
    const next = await page.$eval('#up-next .up-next-card', (e) => e.getAttribute('href'));
    const current = await page.$eval('#episode-track .ep-chip.current', (e) => e.getAttribute('data-epstrip'));
    return next === '#/watch/1000/2' && current === '1';
  })());
  check('watch page links free streaming services without embedding them', await (async () => {
    const chips = await page.$$eval('.watch-free .free-chip', (a) => a.map((x) => ({ href: x.getAttribute('href') || '', target: x.getAttribute('target'), text: x.textContent })));
    const all = await page.$eval('.watch-free-all', (e) => e.getAttribute('href'));
    const external = chips.filter((c) => c.href.startsWith('https://'));
    return chips.length >= 4 && external.length >= 3 && external.every((c) => c.target === '_blank')
      && chips.every((c) => c.href.startsWith('https://') === (c.target === '_blank'))
      && all.startsWith('#/free?q=') && !(await page.$('.watch-free iframe'));
  })());
  check('watch page has episode list', (await count('.ep-row')) >= 5);
  check('watch season switch opens that season and its episodes', await (async () => {
    await page.waitForSelector('#watch-seasons #season-select', { timeout: 10000 });
    await page.select('#watch-seasons #season-select', '1001');
    await page.waitForFunction(() => location.hash.startsWith('#/watch/1001/1'), { timeout: 10000 });
    await page.waitForSelector('.ep-row');
    const ok = (await count('.ep-row')) === 24;
    await visit('/watch/1000/1', '#stage');
    return ok;
  })());
  check('episode filter finds episode number', await (async () => {
    await page.type('#episode-search', '3');
    const ok = await page.$eval('.ep-row[data-ep="3"]', (e) => !e.hidden) && await page.$eval('.ep-row[data-ep="2"]', (e) => e.hidden);
    await page.$eval('#episode-search', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
    return ok;
  })());
  check('instant player retry remains on the episode', await (async () => {
    await page.click('[data-instant-retry]');
    return await waitFrame('/1000/1/sub');
  })());
  check('instant retry re-attempts enhanced playback before falling back to the embed', await (async () => {
    // With no worker configured the direct attempt fails and the embed takes over.
    // A manual retry must try direct playback again instead of staying stuck on the embed.
    await visit('/watch/1000/1', '#stage iframe');
    const direct = (u) => u.includes('megaplay.buzz/stream/ani/1000/1/sub') && !u.includes('autoplay=');
    const before = networkRequests.filter(direct).length;
    const held = { match: direct, requests: [] };
    heldImage = held;
    try {
      await page.$eval('[data-instant-retry]', (e) => e.click());
      const loading = await page.waitForFunction(() => document.querySelector('#stage.placeholder')?.textContent.includes('Loading the episode'), { timeout: 3000 }).then(() => true).catch(() => false);
      const retried = networkRequests.filter(direct).length > before;
      // Release the stalled direct probe; it finds no source and the embed takes over.
      for (const req of [...held.requests]) { try { req.respond({ status: 200, contentType: 'text/html', body: '<html><body>Episode player mock</body></html>' }); } catch { /* already handled */ } }
      held.requests.length = 0; heldImage = null;
      return loading && retried && await waitFrame('/1000/1/sub');
    } finally {
      heldImage = null;
      for (const req of held.requests) { try { req.respond({ status: 200, contentType: 'text/html', body: '<html><body>Episode player mock</body></html>' }); } catch { /* already handled */ } }
    }
  })());
  check('unwanted watch tabs are removed', await (async () => !(await page.$('[data-src="yt-0"]')) && !(await page.$('[data-src="trailer"]')) && !(await page.$('[data-src="mine"]')) && !(await page.$('[data-src="official"]')))());
  check('anime alternatives prioritize the sample-tested players', await (async () => {
    await visit('/watch/1000/1', '#tabs [data-src]');
    const ids = await page.$$eval('#tabs [data-src]', (tabs) => tabs.map((tab) => tab.dataset.src));
    return ids.slice(0, 4).join(',') === 'instant,supaplay,megavid,aniweeb';
  })());
  check('Aniweeb offers built-in episode servers', await (async () => {
    await page.$eval('[data-src="aniweeb"]', (e) => e.click());
    const first = await page.$eval('#stage iframe', (e) => { const u = new URL(e.src); return u.hostname === 'api.aniweeb.net' && u.pathname === '/embed/ani/1000/1' && u.searchParams.get('track') === 'sub' && u.searchParams.get('server') === '1'; });
    await page.$eval('[data-aniweeb-server="2"]', (e) => e.click());
    await page.$eval('[data-aniweeb-audio="dub"]', (e) => e.click());
    return first && await page.$eval('#stage iframe', (e) => { const u = new URL(e.src); return u.pathname === '/embed/ani/1000/1' && u.searchParams.get('track') === 'dub' && u.searchParams.get('server') === '2'; }) && !(await page.$('#panel input[type="url"]'));
  })());
  check('additional episode players use sandboxed embeds and audio choices', await (async () => {
    for (const [id, host] of [['supaplay', 'supaplay.fun'], ['aniembed', 'aniembed.se'], ['nexus', 'www.moviesnexus.fun'], ['megavid', 'megavid.buzz'], ['shonen', 'shonen.to']]) {
      await page.$eval(`[data-src="${id}"]`, (e) => e.click());
      const first = await page.$eval('#stage iframe', (f) => ({ host: new URL(f.src).hostname, sandbox: f.getAttribute('sandbox') }));
      if (first.host !== host || !first.sandbox || first.sandbox.includes('allow-popups')) return false;
      if (id === 'shonen' && !await page.$eval('#stage iframe', (f) => new URL(f.src).searchParams.get('parentOrigin') === location.origin)) return false;
      if ((id === 'shonen' || id === 'megavid') && !(await page.$eval('#panel', (p) => p.textContent.includes('not been verified')))) return false;
      await page.$eval('[data-extra-audio="dub"]', (e) => e.click());
      const src = await page.$eval('#stage iframe', (f) => f.src);
      if (!src.includes('dub')) return false;
      await page.$eval('[data-extra-audio="sub"]', (e) => e.click());
    }
    return true;
  })());
  check('watch source tabs support keyboard navigation', await (async () => {
    await page.focus('#tabs [role="tab"][aria-selected="true"]'); await page.keyboard.press('End');
    return (await page.$eval('#tabs [data-src="library"]', (e) => e.getAttribute('aria-selected'))) === 'true';
  })());
  let playerProblems = [];
  check('new open-source players: VidLink, 4Animo, VidNest · Pahe, AniLink, Ani.pm and BabaStream', await (async () => {
    await visit('/watch/1000/1', '#tabs [data-src]');
    const ids = await page.$$eval('#tabs [data-src]', (tabs) => tabs.map((tab) => tab.dataset.src));
    const wanted = ['vidlink', 'fouranimo', 'vidnest_pahe', 'anilink', 'anipm', 'babastream'];
    if (!wanted.every((id) => ids.includes(id))) playerProblems.push(`missing tabs: ${wanted.filter((id) => !ids.includes(id)).join(',')} in [${ids.join(',')}]`);
    if (ids.slice(0, 4).join(',') !== 'instant,supaplay,megavid,aniweeb') playerProblems.push(`baseline tabs changed: [${ids.slice(0, 4).join(',')}]`);
    // VidLink: MAL-keyed, sandboxed, Sub/Dub/Hindi.
    await page.$eval('[data-src="vidlink"]', (e) => e.click());
    await page.waitForSelector('#stage iframe');
    const vl = await page.$eval('#stage iframe', (f) => { const u = new URL(f.src); return { host: u.hostname, path: u.pathname, fallback: u.searchParams.get('fallback'), next: u.searchParams.get('nextbutton'), color: u.searchParams.get('primaryColor'), sandbox: f.getAttribute('sandbox') || '' }; });
    if (vl.host !== 'vidlink.pro' || vl.path !== '/anime/5000/1/sub' || vl.fallback !== 'true' || vl.next !== 'true' || !/^[0-9a-f]{6}$/.test(vl.color || '') || !vl.sandbox.includes('allow-scripts') || vl.sandbox.includes('allow-popups')) playerProblems.push(`vidlink: ${JSON.stringify(vl)}`);
    await page.$eval('[data-vidlink-audio="hindi"]', (e) => e.click());
    const vlHindi = await page.$eval('#stage iframe', (f) => new URL(f.src).pathname === '/anime/5000/1/hindi');
    const vlHash = await page.evaluate(() => location.hash);
    if (!vlHindi || !vlHash.includes('?src=vidlink')) playerProblems.push(`vidlink hindi/hash: ${vlHindi} ${vlHash}`);
    // 4Animo embed (no worker configured in this run).
    await page.$eval('[data-src="fouranimo"]', (e) => e.click());
    await page.waitForSelector('#stage iframe');
    const four = await page.$eval('#stage iframe', (f) => { const u = new URL(f.src); return { host: u.hostname, path: u.pathname, sandbox: f.getAttribute('sandbox') || '' }; });
    if (four.host !== 'cdn.4animo.xyz' || four.path !== '/embed/ani/1000/1/sub' || !four.sandbox) playerProblems.push(`fouranimo: ${JSON.stringify(four)}`);
    // VidNest · Pahe and AniLink.
    await page.$eval('[data-src="vidnest_pahe"]', (e) => e.click());
    const vp = await page.$eval('#stage iframe', (f) => new URL(f.src).hostname + new URL(f.src).pathname);
    await page.$eval('[data-src="anilink"]', (e) => e.click());
    const al = await page.$eval('#stage iframe', (f) => { const u = new URL(f.src); return { base: u.hostname + u.pathname, variant: u.searchParams.get('variant'), autoplay: u.searchParams.get('autoplay') }; });
    if (vp !== 'vidnest.fun/animepahe/1000/1/sub' || al.base !== 'anilink.cc/watch/1000/1' || al.variant !== 'sub' || al.autoplay !== '1') playerProblems.push(`vidnest_pahe/anilink: ${vp} ${JSON.stringify(al)}`);
    // Ani.pm: unsandboxed by default, hardsub toggle, opt-in protection + retry.
    await page.$eval('[data-src="anipm"]', (e) => e.click());
    await page.waitForSelector('#stage iframe');
    const pm = await page.$eval('#stage iframe', (f) => ({ src: f.src, sandbox: f.hasAttribute('sandbox') }));
    if (pm.src !== 'https://ani.pm/embed/ani/1000/1/sub' || pm.sandbox) playerProblems.push(`anipm initial: ${JSON.stringify(pm)}`);
    await page.$eval('[data-anipm-hardsub]', (e) => e.click());
    const pmHard = await page.$eval('#stage iframe', (f) => f.src === 'https://ani.pm/embed/ani/1000/1/sub?hardsub=1');
    if (!pmHard) playerProblems.push(`anipm hardsub: ${await page.$eval('#stage iframe', (f) => f.src)}`);
    await page.$eval('[data-anipm-protect]', (e) => e.click());
    const pmWarn = await page.$eval('#player-notice', (e) => e.textContent.includes('sandboxed'));
    const pmSandboxed = await page.$eval('#stage iframe', (f) => (f.getAttribute('sandbox') || '').includes('allow-scripts'));
    if (!pmWarn || !pmSandboxed) playerProblems.push(`anipm protect: warn=${pmWarn} sandbox=${pmSandboxed}`);
    await page.$eval('[data-allow-anipm]', (e) => e.click());
    const pmReset = await page.$eval('#stage iframe', (f) => !f.hasAttribute('sandbox'));
    await page.$eval('[data-anipm-audio="dub"]', (e) => e.click());
    const pmDub = await page.$eval('#stage iframe', (f) => new URL(f.src).pathname === '/embed/ani/1000/1/dub');
    if (!pmReset || !pmDub) playerProblems.push(`anipm reset/dub: reset=${pmReset} dub=${pmDub} src=${await page.$eval('#stage iframe', (f) => f.src)}`);
    // BabaStream: MAL-keyed, sandboxed, audio choice.
    await page.$eval('[data-src="babastream"]', (e) => e.click());
    await page.waitForSelector('#stage iframe');
    const baba = await page.$eval('#stage iframe', (f) => { const u = new URL(f.src); return { host: u.hostname, path: u.pathname, sandbox: f.getAttribute('sandbox') || '' }; });
    if (baba.host !== 'babastream.top' || baba.path !== '/embed/5000/1/sub' || !baba.sandbox) playerProblems.push(`babastream: ${JSON.stringify(baba)}`);
    await page.$eval('[data-baba-audio="dub"]', (e) => e.click());
    const babaDub = await page.$eval('#stage iframe', (f) => new URL(f.src).pathname === '/embed/5000/1/dub');
    const babaHash = await page.evaluate(() => location.hash);
    if (!babaDub || !babaHash.includes('?src=babastream')) playerProblems.push(`babastream dub/hash: ${babaDub} ${babaHash} src=${await page.$eval('#stage iframe', (f) => f.src)}`);
    return playerProblems.length === 0;
  })(), playerProblems.join(' | '));
  check('Strm.cx streams AniList-keyed tracks with a sandboxed embed', await (async () => {
    await visit('/watch/1000/1', '#tabs [data-src="strm"]');
    await page.$eval('[data-src="strm"]', (e) => e.click());
    await page.waitForSelector('#stage iframe');
    const first = await page.$eval('#stage iframe', (f) => {
      const u = new URL(f.src);
      return { host: u.hostname, path: u.pathname, color: u.searchParams.get('color'), autoplay: u.searchParams.get('autoplay'), sandbox: f.getAttribute('sandbox') || '' };
    });
    const trackButtons = await page.$$eval('[data-strm-track]', (els) => els.map((el) => el.dataset.strmTrack).join(','));
    await page.$eval('[data-strm-track="dub"]', (e) => e.click());
    const dub = await page.$eval('#stage iframe', (f) => new URL(f.src).pathname);
    await page.$eval('[data-strm-track="hsub"]', (e) => e.click());
    const hsub = await page.$eval('#stage iframe', (f) => new URL(f.src).pathname);
    const state = await page.evaluate(async () => ({ saved: (await import('./js/store.js')).getSettings().strmTrack, hash: location.hash }));
    await page.$eval('[data-strm-track="sub"]', (e) => e.click());
    return first.host === 'strm.cx' && first.path === '/stream/anilist/1000/1/sub' && /^[0-9a-f]{6}$/.test(first.color || '') && first.autoplay === '1'
      && first.sandbox.includes('allow-scripts') && first.sandbox.includes('allow-same-origin') && !first.sandbox.includes('allow-popups')
      && trackButtons === 'sub,hsub,ssub,dub' && dub === '/stream/anilist/1000/1/dub' && hsub === '/stream/anilist/1000/1/hsub'
      && state.saved === 'hsub' && state.hash.includes('?src=strm');
  })());
  check('stalled embeds time out, offer manual control and auto-switch to the next untried source', await (async () => {
    await visit('/watch/1000/1', '#tabs [data-src="vidlink"]');
    await page.evaluate(() => { window.__nxEmbedWatchdogMs = 400; window.__nxAutoFallbackMs = 900; });
    const held = { match: (url) => url.includes('vidlink.pro'), requests: [] };
    heldImage = held;
    try {
      await page.$eval('[data-src="vidlink"]', (e) => e.click());
      await page.waitForSelector('#player-notice .player-failover-notice [data-failover-cancel]', { timeout: 5000 });
      const notice = await page.$eval('#player-notice .player-failover-notice', (el) => el.textContent);
      const failedChip = await page.$eval('#tabs [data-src="vidlink"]', (el) => el.classList.contains('failed') && el.title.includes('failed'));
      await page.$eval('[data-failover-cancel]', (el) => el.click());
      const cancelled = await page.$eval('#player-notice', (el) => !el.querySelector('[data-failover-left]') && !el.querySelector('[data-failover-cancel]'));
      await new Promise((r) => setTimeout(r, 1050));
      const stayed = await page.$eval('#tabs [data-src="vidlink"]', (el) => el.getAttribute('aria-selected') === 'true');
      await page.$eval('[data-vidlink-retry]', (el) => el.click());
      await page.waitForSelector('#player-notice .player-failover-notice [data-failover-left]', { timeout: 5000 });
      // Give the next provider a generous load window once the failover timer is armed.
      await page.evaluate(() => { window.__nxEmbedWatchdogMs = 8000; });
      await page.waitForFunction(() => document.querySelector('#tabs [data-src="strm"]')?.getAttribute('aria-selected') === 'true' && document.querySelector('#stage iframe')?.src.startsWith('https://strm.cx/stream/anilist/1000/1/'), { timeout: 8000 });
      const after = await page.evaluate(() => ({ hash: location.hash, notice: document.querySelector('#player-notice').textContent.trim(), tab: document.querySelector('#tabs [aria-selected="true"]')?.dataset.src }));
      return notice.includes('isn’t responding') && notice.includes('Switching to') && notice.includes('Strm.cx')
        && failedChip && cancelled && stayed && after.tab === 'strm' && after.hash.includes('?src=strm') && after.notice === '';
    } finally {
      heldImage = null;
      for (const req of held.requests) { try { req.abort(); } catch { /* already handled */ } }
      await page.evaluate(() => { delete window.__nxEmbedWatchdogMs; delete window.__nxAutoFallbackMs; }).catch(() => {});
    }
  })());
  let companionDetail = '';
  check('AniZip episode card and AniSkip timings enrich the watch page', await (async () => {
    await visit('/watch/1000/1', '#ep-overview');
    await page.waitForSelector('#ep-overview .ep-meta-card', { timeout: 6000 });
    await page.waitForFunction(() => document.querySelector('#aniskip-pill')?.textContent.includes('AniSkip'), { timeout: 6000 });
    const overview = await page.$eval('#ep-overview .ep-meta-card', (el) => el.textContent);
    const upNext = await page.$eval('#up-next .up-next-copy small', (el) => el.textContent);
    const nextTitle = await page.$eval('.ep-row[data-ep="2"] .t', (el) => el.textContent);
    const pill = await text('#aniskip-pill');
    companionDetail = JSON.stringify({ overview, upNext, nextTitle, pill });
    // AniZip fills the overview card; AniList's official episode titles keep precedence on rows and up-next.
    return overview.includes('The Journey Begins') && overview.includes('Mock episode one synopsis from AniZip') && overview.includes('24 min')
      && overview.includes('2023-09-29') && pill.includes('OP/ED') && upNext === 'Chapter title 2' && nextTitle === 'Chapter title 2';
  })(), companionDetail);
  check('theater mode hides the episode side rail and keeps a persisted toggle', await (async () => {
    await visit('/watch/1000/1', '#theater-toggle');
    const before = await page.$eval('.watch-side', (el) => getComputedStyle(el).display !== 'none');
    await page.click('#theater-toggle');
    const on = await page.evaluate(async () => {
      const s = await import('./js/store.js');
      return document.querySelector('.watch-page').classList.contains('watch-theater') && getComputedStyle(document.querySelector('.watch-side')).display === 'none' && document.querySelector('#theater-toggle').getAttribute('aria-pressed') === 'true' && s.getSettings().theaterMode === true && document.documentElement.scrollWidth <= innerWidth + 1;
    });
    await visit('/watch/1000/1', '.watch-page');
    const persisted = await page.$eval('.watch-page', (el) => el.classList.contains('watch-theater'));
    await page.click('#theater-toggle');
    const off = await page.evaluate(async () => {
      const s = await import('./js/store.js');
      return !document.querySelector('.watch-page').classList.contains('watch-theater') && s.getSettings().theaterMode === false && getComputedStyle(document.querySelector('.watch-side')).display !== 'none';
    });
    return before && on && persisted && off;
  })());
  check('caption studio and episode notes save locally', await (async () => {
    await visit('/watch/1000/1', '#watch-notes');
    await page.$eval('#watch-notes', (el) => { el.open = true; });
    await page.click('[data-capsize="large"]');
    await page.click('[data-capbg="solid"]');
    const styled = await page.evaluate(async () => {
      const s = await import('./js/store.js');
      return document.documentElement.dataset.captionSize === 'large' && document.documentElement.dataset.captionBg === 'solid' && s.getSettings().captionSize === 'large' && s.getSettings().captionBg === 'solid';
    });
    await page.type('#ep-note-input', 'Remember the gate');
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('nx:notes') || '{}'))['1000:1'] === 'Remember the gate', { timeout: 3000 });
    const note = await page.$eval('#ep-note-input', (el) => el.value);
    await page.click('[data-capsize="normal"]');
    await page.click('[data-capbg="soft"]');
    return styled && note === 'Remember the gate' && await page.evaluate(async () => {
      const s = await import('./js/store.js');
      s.setNote('1000', 1, '');
      return s.getSettings().captionSize === 'normal' && s.getSettings().captionBg === 'soft';
    });
  })());
  check('scene finder matches a screenshot via trace.moe', await (async () => {
    await visit('/', '.hero-slide.active');
    await page.$eval('[data-action="scene-search"]', (e) => e.click());
    await page.waitForSelector('#scene-search .scene-modal');
    const adultHidden = await page.evaluate(() => document.body.classList.contains('no-scroll'));
    await page.$eval('#scene-url', (el) => { el.value = 'https://img.anilist.test/scene.png'; });
    await page.$eval('#scene-form', (el) => el.requestSubmit());
    await page.waitForSelector('#scene-results .scene-hit', { timeout: 6000 });
    const hits = await page.$$eval('#scene-results .scene-hit', (els) => els.map((el) => ({ text: el.textContent, href: el.querySelector('a.primary')?.getAttribute('href'), poster: el.querySelector('video')?.getAttribute('poster') || '' })));
    await page.$eval('#scene-search [data-close]', (e) => e.click());
    const closed = !(await page.$('#scene-search'));
    const trace = networkRequests.find((r) => r.startsWith('https://api.trace.moe/search?anilistInfo&url=')) || '';
    return adultHidden && closed && hits.length === 1 && hits[0].text.includes('Mock Frieren: Beyond Journey') && hits[0].text.includes('95.1% match') && hits[0].href === '#/watch/1000/2' && hits[0].poster === 'https://img.anilist.test/scene-hd.jpg' && trace.includes(encodeURIComponent('https://img.anilist.test/scene.png'));
  })());
  check('local collections can be created, filled and removed', await (async () => {
    await visit('/library', '.col-shelf');
    await page.type('#col-name', 'Comfort Watch');
    await page.$eval('#col-new', (f) => f.requestSubmit());
    await page.waitForSelector('[data-col-card="Comfort Watch"]', { timeout: 4000 });
    await page.evaluate(async () => {
      const s = await import('./js/store.js');
      s.saveEntry('anime', '777777', { status: 'current', progress: 3 }, { title: 'Collection Test Title', cover: '' });
      s.toggleCollectionItem('Favorites', 'anime:777777');
    });
    await page.waitForFunction(() => document.querySelector('[data-col-card="Favorites"] .col-chip a')?.textContent.includes('Collection Test Title'), { timeout: 4000 });
    await page.$eval('[data-col-card="Favorites"] [data-col-rm="anime:777777"]', (e) => e.click());
    await page.waitForFunction(() => !document.querySelector('[data-col-card="Favorites"] [data-col-rm="anime:777777"]'), { timeout: 4000 });
    await page.$eval('[data-col-del="Comfort Watch"]', (e) => e.click());
    await page.waitForFunction(() => !document.querySelector('[data-col-card="Comfort Watch"]'), { timeout: 4000 });
    const cleaned = await page.evaluate(async () => { const s = await import('./js/store.js'); s.removeEntry('anime', '777777'); return !s.collectionsForItem('anime:777777').length && !Object.hasOwn(s.getCollections(), 'Comfort Watch'); });
    return cleaned;
  })());
  mockProviderEndpoints = true;
  await visit('/watch/1000/1', '#stage iframe');
  check('watch → AnimeGG worker episode and stream', await (async () => {
    await page.click('[data-src="animegg"]');
    await page.waitForSelector('#animegg-play');
    await page.click('#animegg-play');
    await page.waitForSelector('#animegg-stream');
    return !!(await page.$('#stage video')) && (await page.$eval('#stage video', (v) => v.src)).startsWith('https://stream.test/media?');
  })());
  check('watch → compatible API discovers providers and mirrors', await (async () => {
    await page.waitForSelector('[data-src="kitsune"]');
    await __activate('[data-src="kitsune"]');
    await page.waitForSelector('#kitsune-mirror');
    const providers = await page.$$eval('#kitsune-provider option', (o) => o.map((v) => v.textContent));
    await page.select('#kitsune-provider', '1');
    await page.waitForSelector('#kitsune-mirror');
    await page.select('#kitsune-mirror', '1');
    return providers.includes('aniwaves') && providers.includes('senshi') && await page.$eval('#stage iframe', (e) => e.src === 'https://senshi-embed.test/two');
  })());
  check('watch → MKissa sources are selectable', await (async () => {
    await page.$eval('[data-src="mkissa"]', (e) => e.click());
    try { await page.waitForSelector('#kitsune-mirror', { timeout: 4000 }); } catch { throw new Error(`MKissa: ${await text('#panel')}; errors: ${errors.join(' | ')}`); }
    const options = await page.$$eval('#kitsune-mirror option', (o) => o.map((v) => v.textContent));
    const proxy = await page.$eval('#stage video', (v) => v.src);
    await page.select('#kitsune-mirror', '1');
    const embed = await page.$eval('#stage iframe', (e) => e.src);
    return options.length === 2 && proxy.includes('url=https%3A%2F%2Fmedia.test%2Fmkissa.mp4') && embed === 'https://senshi-embed.test/one';
  })());
  check('watch → Senshi switches retrieved mirrors', await (async () => {
    await __activate('[data-src="senshi"]');
    await page.waitForSelector('#senshi-server');
    await page.select('#senshi-server', '1');
    return await page.$eval('#stage iframe', (e) => e.src === 'https://senshi-embed.test/two');
  })());
  check('watch → AniPub search, title and episode', await (async () => {
    await __activate('[data-src="anipub"]');
    try { await page.waitForSelector('#anipub-search', { timeout: 2000 }); }
    catch { throw new Error(`AniPub tab did not open; active=${await page.$eval('#tabs [aria-selected="true"]', (e) => e.dataset.src)}; page errors=${errors.join(' | ')}`); }
    await page.click('#anipub-search button');
    await page.waitForSelector('#anipub-play');
    await page.click('#anipub-play');
    await page.waitForFunction(() => document.querySelector('#stage iframe')?.src.endsWith('/video-embed'));
    return (await page.$eval('#stage iframe', (f) => f.src)).endsWith('/video-embed') && !!(await page.$('#anipub-link a'));
  })());
  check('AniPub direct video source is extracted', await page.evaluate(async () => {
    const { anipubSource } = await import('./js/api/community.js');
    const source = await anipubSource('https://anipub.test', 42, 2, 'sub');
    return source.kind === 'video' && source.url === 'https://anipub.test/videos/episode.mp4';
  }));
  check('TV mode reaches the server slider and episode strip with arrow keys', await (async () => {
    mockProviderEndpoints = false;
    await visit('/watch/1000/1', '#tabs [data-src]');
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('tvMode', true));
    await page.focus('#server-slider [data-src="instant"]');
    await page.keyboard.press('ArrowRight');
    const onServer = await page.evaluate(() => document.activeElement?.matches?.('.source-tabs [data-src], .server-slider .rail-btn'));
    await page.focus('#episode-strip .ep-chip.current');
    await page.keyboard.press('ArrowRight');
    const onEpisode = await page.evaluate(() => document.activeElement?.matches?.('.ep-chip, .episode-strip .rail-btn'));
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('tvMode', null));
    return !!onServer && !!onEpisode;
  })());
  mockProviderEndpoints = false;
  check('watch → free library tab lists results', await (async () => { await page.click('[data-src="library"]'); await page.waitForSelector('.lib-item', { timeout: 6000 }); return true; })());
  check('watch → library item plays in custom player', await (async () => { await page.click('.lib-item'); await page.waitForSelector('.vp video', { timeout: 6000 }); return true; })());
  check('built-in player plays and seeks real video with TV remote controls', await page.evaluate(async () => {
    const { createPlayer } = await import('./js/player.js');
    const html = document.documentElement, prior = html.dataset.tvMode; html.dataset.tvMode = 'on';
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:10px;top:10px;width:320px;height:180px;z-index:999'; document.body.appendChild(host);
    const player = createPlayer(host, { src: new URL('./tests/fixtures/movie_5.webm', location.href).href });
    const video = player.video, root = host.querySelector('.vp'); video.muted = true;
    const until = (event) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 6000); video.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true }); });
    try {
      if (video.readyState < 1) await until('loadedmetadata');
      root.focus(); root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      if (video.paused) await until('playing');
      await new Promise((resolve) => setTimeout(resolve, 300));
      const started = !video.paused && video.currentTime > .05;
      video.currentTime = 2;
      if (video.seeking) await until('seeked');
      const position = video.currentTime;
      await new Promise((resolve) => setTimeout(resolve, 300));
      const continued = !video.paused && video.currentTime > position + .05;
      const native = host.querySelector('.vp-native-toggle'); native.click();
      const enabled = video.controls && native.getAttribute('aria-pressed') === 'true' && document.activeElement === video;
      video.dispatchEvent(new KeyboardEvent('keydown', { key: 'BrowserBack', bubbles: true, cancelable: true }));
      const disabled = !video.controls && native.getAttribute('aria-pressed') === 'false' && document.activeElement === root;
      video.pause(); let calls = 0;
      video.play = () => { calls++; return undefined; };
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 415, bubbles: true, cancelable: true }));
      video.play = () => Promise.reject(new Error('blocked'));
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      const reported = host.querySelector('.vp-msg').textContent.includes('Playback could not start');
      return started && continued && enabled && disabled && calls === 1 && reported;
    } finally { player.destroy(); host.remove(); html.dataset.tvMode = prior; }
  }));
  check('TV directional navigation can reach both the built-in and embedded players', await page.evaluate(async () => {
    const { createPlayer } = await import('./js/player.js');
    const html = document.documentElement, prior = html.dataset.tvMode; html.dataset.tvMode = 'on';
    const existing = [...document.body.children]; const visibility = existing.map((node) => node.style.visibility);
    existing.forEach((node) => { node.style.visibility = 'hidden'; });
    const wrap = document.createElement('div'); wrap.style.cssText = 'position:fixed;left:40px;top:40px;width:350px;height:320px;z-index:9999';
    const button = document.createElement('button'); button.textContent = 'Above'; button.style.cssText = 'position:absolute;top:0;left:0;width:320px;height:40px'; wrap.appendChild(button);
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;top:70px;left:0;width:320px;height:180px'; wrap.appendChild(host); document.body.appendChild(wrap);
    const player = createPlayer(host, { src: new URL('./tests/fixtures/movie_5.webm', location.href).href });
    try {
      button.focus(); button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const builtIn = document.activeElement === host.querySelector('.vp');
      player.destroy(); host.innerHTML = '<iframe title="Embedded episode player" src="about:blank" style="width:320px;height:180px"></iframe>';
      button.focus(); button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return builtIn && document.activeElement === host.querySelector('iframe');
    } finally { wrap.remove(); existing.forEach((node, i) => { node.style.visibility = visibility[i]; }); html.dataset.tvMode = prior; }
  }));
  check('player shortcuts do not steal arrows from other controls', await page.evaluate(() => {
    const range = document.querySelector('.vp-range'), mark = document.querySelector('#markbtn');
    const event = () => new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    const a = event(), b = event(); range.dispatchEvent(a); mark.dispatchEvent(b);
    return !a.defaultPrevented && !b.defaultPrevented;
  }));
  check('mark watched updates tracker', await (async () => {
    await visit('/watch/1000/2', '#markbtn');
    await __activate('#markbtn');
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('nx:marks') || '{}')['anime:1000'] || []).includes(2), { timeout: 4000 }).catch(() => {});
    const s = JSON.parse(await page.evaluate(() => localStorage.getItem('nx:marks') || '{}'));
    return s['anime:1000']?.includes(2);
  })());
  check('search page', await visit('/search?type=anime&q=frieren', '.grid .card', { shot: 'search' }));
  check('browse by genre', await visit('/search?type=anime&genre=Action', '.grid .card'));
  check('search previews matching anime while typing', await (async () => {
    await visit('/search?type=anime', '#sform input');
    await page.type('#sform input', 'frieren');
    await page.waitForSelector('#search-suggestions a.pal-item', { visible: true, timeout: 8000 });
    const preview = await page.$eval('#search-suggestions a.pal-item', (a) => ({ text: a.textContent, href: a.getAttribute('href'), img: !!a.querySelector('img') }));
    await page.$eval('#sform input', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
    return /frieren/i.test(preview.text) && preview.href === '#/anime/1000' && preview.img && await page.$eval('#search-suggestions', (e) => e.hidden);
  })());
  check('recent episodes are paginated and link to the episode', await (async () => {
    if (!(await visit('/releases', '#release-grid .card'))) return false;
    const href = await page.$eval('#release-grid .poster', (e) => e.getAttribute('href'));
    const banner = await page.$eval('#release-grid .poster img', (e) => e.src.includes('/banner/'));
    if (await count('#release-grid .card') < 12) await page.$eval('#release-load', (e) => e.click());
    await page.waitForFunction(() => document.querySelectorAll('#release-grid .card').length === 12);
    return href === '#/watch/1000/1' && banner && releaseQueries.some((r) => r.variables.from === 0 && r.query.includes('sort: TIME_DESC')) && await page.$eval('#release-more', (e) => e.hidden);
  })());
  check('schedule', await visit('/schedule', '.sched-row', { shot: 'schedule' }));

  console.log('Manga');
  check('manga remains usable when MangaDex returns 403', await (async () => {
    blockMangaDex = true;
    await page.evaluate(() => sessionStorage.clear());
    const shown = await visit('/manga', '#asura-fallback .card', { timeout: 12000 });
    const sources = await page.$$('a[href="#/scans/vortex"]');
    const message = (await page.$eval('#manga-loading', (el) => el.textContent)).includes('MangaDex is unavailable');
    const href = await page.$eval('#asura-fallback .poster', (a) => a.getAttribute('href'));
    await visit('/search?type=manga&q=mock', '#results .empty', { timeout: 12000 });
    const fallbackLink = await page.$eval('#results a[href^="#/asura"]', (a) => a.getAttribute('href'));
    blockMangaDex = false;
    return shown && sources.length > 0 && message && href === '#/asura/mock-series' && fallbackLink === '#/asura?q=mock';
  })());
  check('manga Popular and Latest use provider sorts and keep the search', await (async () => {
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga', '#comic-grid');
    if (!(await page.$('#comic-sort a.on[aria-current="page"]'))) return false;
    const requestStart = networkRequests.length;
    await page.click('#comic-sort a[href*="popular"]');
    await page.waitForFunction(() => location.hash.includes('sort=popular') && document.querySelector('#comic-sort .on')?.textContent === 'Popular' && !!document.querySelector('#comic-grid') && !document.querySelector('#comic-status').textContent.includes('Checking'));
    const requests = networkRequests.slice(requestStart).map((url) => new URL(url));
    const order = await page.$$eval('#comic-grid .poster', (links) => links.slice(0, 3).map((link) => link.getAttribute('href').split('/')[2]));
    const mixedSources = order.join(',') === 'asura,vortex,mangadex';
    const correctSorts = requests.some((u) => u.hostname === 'api.asurascans.com' && u.searchParams.get('sort') === 'popular') &&
      requests.some((u) => u.hostname === 'api.vortexscans.org' && u.searchParams.get('orderBy') === 'totalViews') &&
      requests.some((u) => u.hostname === 'api.mangadex.org' && u.searchParams.get('order[followedCount]') === 'desc');
    await page.type('#comic-query', 'Mock');
    await page.click('#comic-search button');
    await page.waitForFunction(() => location.hash.includes('q=Mock') && document.querySelector('#comic-discovery h2')?.textContent.includes('Mock') && !!document.querySelector('#comic-grid') && !document.querySelector('#comic-status').textContent.includes('Checking'));
    const keptPopular = await page.evaluate(() => location.hash.includes('sort=popular'));
    const latestStart = networkRequests.length;
    await page.click('#comic-sort a:not(.on)');
    await page.waitForFunction(() => location.hash.includes('q=Mock') && !location.hash.includes('sort=popular') && document.querySelector('#comic-sort .on')?.textContent === 'Latest' && !!document.querySelector('#comic-grid') && !document.querySelector('#comic-status').textContent.includes('Checking'));
    const latestRequests = networkRequests.slice(latestStart).map((url) => new URL(url));
    return mixedSources && correctSorts && keptPopular && latestRequests.some((u) => u.hostname === 'api.asurascans.com' && u.searchParams.get('sort') === 'latest') &&
      latestRequests.some((u) => u.hostname === 'api.vortexscans.org' && u.searchParams.get('orderBy') === 'latestChapter') &&
      latestRequests.some((u) => u.hostname === 'api.mangadex.org' && u.searchParams.get('order[latestUploadedChapter]') === 'desc');
  })());

  check('manga source filters isolate requests and retain search and sort', await (async () => {
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga?q=Mock&sort=popular', '#comic-grid');
    await page.evaluate(async () => (await import('./js/cache.js')).clearCache());
    const start = networkRequests.length;
    await page.click('.comic-sources a[href*="source=vortex"]');
    await page.waitForFunction(() => location.hash.includes('source=vortex') && document.querySelector('.comic-sources .on')?.textContent === 'Vortex' && !!document.querySelector('#comic-grid') && !document.querySelector('#comic-status').textContent.includes('Checking'));
    const urls = networkRequests.slice(start).map((u) => new URL(u));
    const onlyVortex = urls.some((u) => u.hostname === 'api.vortexscans.org') && !urls.some((u) => ['api.asurascans.com', 'api.mangadex.org'].includes(u.hostname));
    const current = await page.$eval('.comic-sources .on', (el) => el.getAttribute('aria-current') === 'page' && el.textContent === 'Vortex');
    const badges = await page.$$eval('#comic-grid .card .sub', (items) => items.length > 0 && items.every((el) => el.textContent.includes('Vortex')));
    const kept = await page.evaluate(() => location.hash.includes('q=Mock') && location.hash.includes('sort=popular'));
    await page.click('#comic-sort a:not(.on)');
    await page.waitForFunction(() => location.hash.includes('source=vortex') && !location.hash.includes('sort=popular') && document.querySelector('#comic-sort .on')?.textContent === 'Latest' && !!document.querySelector('#comic-grid'));
    return onlyVortex && current && badges && kept && await page.evaluate(() => location.hash.includes('q=Mock'));
  })());

  check('comic format tabs preserve search and send MangaDex origin filter', await (async () => {
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga?q=Mock&sort=popular', '#comic-grid');
    await page.evaluate(async () => (await import('./js/cache.js')).clearCache());
    const start = networkRequests.length;
    await page.click('.comic-formats a[href*="format=manhwa"]');
    await page.waitForFunction(() => document.querySelector('.comic-formats .active')?.textContent === 'Manhwa' && !document.querySelector('#comic-status')?.textContent.includes('Checking'));
    const requests = networkRequests.slice(start).map((url) => new URL(url));
    const selected = await page.$eval('.comic-formats .active', (e) => e.getAttribute('aria-current') === 'page');
    return selected && await page.evaluate(() => location.hash.includes('q=Mock') && location.hash.includes('sort=popular')) && requests.some((u) => u.hostname === 'api.mangadex.org' && u.searchParams.getAll('originalLanguage[]').includes('ko'));
  })());

  check('Hivetoons is an opt-in experimental catalogue', await (async () => {
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga?source=hive&q=Mock', '#comic-grid');
    const warning = (await text('.comic-discovery .notice')).includes('experimental');
    const link = await page.$eval('#comic-grid .poster', (e) => e.getAttribute('href'));
    await page.click('#comic-grid .poster');
    await page.waitForSelector('#comic-providers [data-provider="hive"]', { timeout: 10000 });
    return warning && link.startsWith('#/comic/hive/') && await page.$eval('#comic-providers [data-provider="hive"]', (e) => e.getAttribute('aria-pressed') === 'true');
  })());

  check('manga connection check distinguishes blocked catalogues and sample images', await (async () => {
    blockAllManga = true;
    blockSampleImage = true;
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga?q=connectiontest', '#comic-check');
    await page.waitForFunction(() => document.querySelector('#comic-status')?.textContent.includes('Asura, Vortex, MangaDex'));
    const failure = await page.$('[data-action="retry"]');
    await page.click('.comic-diagnostic summary');
    await page.click('#comic-check');
    await page.waitForFunction(() => document.querySelectorAll('#comic-check-results li').length === 5 && !document.querySelector('#comic-check-results').textContent.includes('Checking…'));
    const lines = await page.$$eval('#comic-check-results li', (items) => items.map((it) => it.textContent));
    blockAllManga = false;
    blockSampleImage = false;
    return !!failure && lines.slice(0, 3).every((line) => line.includes('HTTP 403')) && lines[3].includes('Could not load') && lines[4].includes('Loaded') && await page.$eval('#comic-check', (button) => !button.disabled);
  })());

  check('configured manga gateway recovers blocked catalogues and unlocked readers', await (async () => {
    mockMangaGateway = true;
    blockAllManga = true;
    await page.evaluate(() => sessionStorage.clear());
    const start = networkRequests.length;
    await visit('/manga', '#comic-grid .card', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('#comic-grid a[href^="#/comic/vortex/"]'), { timeout: 20000 });
    await page.click('.comic-diagnostic summary');
    await page.click('#comic-check');
    await page.waitForFunction(() => document.querySelectorAll('#comic-check-results li').length === 7 && !document.querySelector('#comic-check-results').textContent.includes('Checking…'));
    const relayChecks = await page.$$eval('#comic-check-results li', (lines) => lines.filter((line) => line.textContent.includes('through relay')).every((line) => line.textContent.includes('Connected')));
    const hasAsura = await page.$('#comic-grid a[href^="#/comic/asura/"]');
    const hasVortex = await page.$('#comic-grid a[href^="#/comic/vortex/"]');
    await visit('/asura/mock-series/1', '.reader .rpage', { timeout: 20000 });
    const asuraPages = await count('.reader .rpage');
    await visit('/scans/vortex/mock-iken/1', '.reader .rpage', { timeout: 20000 });
    const vortexPages = await count('.reader .rpage');
    const gatewayCalls = networkRequests.slice(start).filter((url) => url.startsWith('https://manga-gateway.test/'));
    mockMangaGateway = false;
    blockAllManga = false;
    return relayChecks && !!hasAsura && !!hasVortex && asuraPages === 3 && vortexPages === 2 && gatewayCalls.some((url) => url.includes('/asura/series/mock-series/chapters/1')) && gatewayCalls.some((url) => url.includes('/vortex/api/chapter?'));
  })());

  check('unified manga discovery survives MangaDex 403 and searches providers after opening a title', await (async () => {
    blockMangaDex = true;
    await page.evaluate(() => sessionStorage.clear());
    await visit('/manga', '#comic-grid .card', { timeout: 15000 });
    const hasAsura = await page.$('#comic-grid a[href^="#/comic/asura/"]');
    await page.$eval('#comic-grid a[href^="#/comic/asura/"]', (a) => a.click());
    await page.waitForSelector('#comic-provider-results .ch-list .ch', { timeout: 15000 });
    const original = await page.$$eval('#comic-provider-results .ch', (links) => links.map((a) => a.getAttribute('href')));
    await page.$eval('[data-provider="vortex"]', (button) => button.click());
    await page.waitForSelector('#comic-provider-results [data-match]', { timeout: 15000 });
    await page.$eval('#comic-provider-results [data-match]', (button) => button.click());
    await page.waitForSelector('#comic-provider-results .ch-list .ch', { timeout: 15000 });
    const chapters = await page.$$eval('#comic-provider-results .ch', (links) => links.map((a) => a.getAttribute('href')));
    const noFire = (await text('#comic-providers')).includes('MangaFire · unavailable');
    blockMangaDex = false;
    return !!hasAsura && original.length === 1 && original[0] === '#/asura/mock-series/1' && chapters.length === 1 && chapters[0] === '#/scans/vortex/mock-iken/1' && noFire;
  })());
  check('manga home', await visit('/manga', '.mhero-slide.active', { shot: 'manga' }) && (await count('.rail .card')) > 30);
  check('manga discovery ranks trending, new, upcoming and top in order', await (async () => {
    await page.waitForFunction(() => document.querySelector('#manga-trending')?.textContent.includes('Trending now') && document.querySelector('#manga-upcoming')?.textContent.includes('Upcoming releases'), { timeout: 8000 });
    return await page.evaluate(() => {
      const ids = ['manga-trending', 'manga-releases', 'manga-upcoming', 'manga-top'];
      const nodes = ids.map((id) => document.getElementById(id));
      return nodes.every((n, i) => i === 0 || !!(nodes[i - 1].compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) && nodes[0].textContent.includes('AniList') && nodes[1].textContent.includes('New releases') && nodes[2].textContent.includes('chapters may not be available') && nodes[3].textContent.includes('Top rated');
    });
  })());
  check('manga carousel loads other slides on demand', await (async () => {
    const before = await page.$$eval('.mhero-slide:not(.active) img[data-hero-src]', (imgs) => imgs.length);
    await page.$eval('#mhero [data-dot="1"]', (e) => e.click());
    const slides = await count('.mhero-slide');
    return before === 2 * (slides - 1) && await page.$eval('.mhero-slide.active .mhero-bg', (img) => !!img.getAttribute('src'));
  })());
  check('Asura catalogue, unlocked chapters and reader', await (async () => {
    await page.$eval('a[href="#/asura"]', (e) => e.click());
    await page.waitForSelector('#asura-grid .card', { timeout: 10000 });
    await page.$eval('#asura-grid .poster', (e) => e.click());
    await page.waitForSelector('.asura-detail', { timeout: 10000 });
    const chapterLinks = await page.$$eval('.ch-list .ch', (links) => links.map((a) => a.getAttribute('href')));
    await page.$eval('.ch-list .ch', (e) => e.click());
    await page.waitForSelector('.reader .rpage', { timeout: 10000 });
    const images = await page.$$eval('.reader .rpage', (imgs) => imgs.map((img) => img.getAttribute('src')));
    const lazy = await page.$$eval('.reader .rpage', (imgs) => imgs.at(-1)?.getAttribute('loading'));
    return chapterLinks.length === 1 && chapterLinks[0] === '#/asura/mock-series/1' && images.length === 3 && images[0].startsWith('https://cdn.asurascans.com/asura-images/') && lazy === 'lazy';
  })());
  check('source reader records a chapter only after a loaded last page', await (async () => {
    await page.evaluate(async () => (await import('./js/store.js')).toggleMark('manga', 'asura:mock-series', '1', false));
    await visit('/asura/mock-series/1', '.reader-tools', { timeout: 10000 });
    await page.$eval('.reader-tools summary', (e) => e.click());
    await page.$eval('[data-reader-mode="ltr"]', (e) => e.click());
    await page.$eval('[data-reader-next]', (e) => e.click());
    await page.$eval('[data-reader-next]', (e) => e.click());
    await page.waitForFunction(async () => (await import('./js/store.js')).getMarks('manga', 'asura:mock-series').has('1'), { timeout: 5000 });
    return await page.evaluate(async () => {
      const s = await import('./js/store.js'), p = await import('./js/profile.js'), before = p.getProfile().xp;
      s.toggleMark('manga', 'asura:mock-series', '1', false); s.toggleMark('manga', 'asura:mock-series', '1', true);
      s.setSetting('readerMode', 'vertical');
      return p.getProfile().xp === before;
    });
  })());
  check('scan reader history works even when MangaDex is blocked', await (async () => {
    blockMangaDex = true;
    await visit('/manga', '#comic-discovery');
    const found = !!(await page.$('a[href="#/asura/mock-series/1"]'));
    blockMangaDex = false;
    return found;
  })());
  for (const source of ['vortex', 'hive']) {
    check(`${source} catalogue and free chapter reader`, await (async () => {
      await visit(`/scans/${source}`, '#scans-grid .card', { timeout: 10000 });
      await page.$eval('#scans-grid .poster', (e) => e.click());
      await page.waitForSelector('.ch-list .ch', { timeout: 10000 });
      const chapters = await page.$$eval('.ch-list .ch', (links) => links.map((a) => a.getAttribute('href')));
      await page.$eval('.ch-list .ch', (e) => e.click());
      await page.waitForSelector('.reader .rpage', { timeout: 10000 });
      const images = await page.$$eval('.reader .rpage', (imgs) => imgs.map((img) => img.getAttribute('src')));
      return chapters.length === 1 && chapters[0].endsWith('/mock-iken/1') && images.length === 2 && images[0].endsWith('/1.webp');
    })());
  }
  check('locked Vortex chapter is not requested directly', await (async () => {
    const before = networkRequests.filter((u) => u.includes('/api/chapter?chapterId=2')).length;
    await visit('/scans/vortex/mock-iken/2', '.page');
    await page.waitForFunction(() => document.querySelector('.page')?.textContent.includes('unavailable or locked'), { timeout: 10000 });
    const after = networkRequests.filter((u) => u.includes('/api/chapter?chapterId=2')).length;
    return before === after;
  })());
  check('Omega is blocked by default without network requests', await (async () => {
    const before = networkRequests.filter((u) => u.includes('api.omegascans.org')).length;
    await visit('/scans/omega/mock-omega/chapter-1', '.page h1');
    const after = networkRequests.filter((u) => u.includes('api.omegascans.org')).length;
    return before === after && (await text('.page h1')).includes('Adults only');
  })());
  check('manga detail with chapters', await visit('/manga/00000000-0000-4000-8000-000000000000', '.ch', { shot: 'manga-detail' }) && (await count('.ch')) === 30);
  check('manga read mark toggles once after repeated redraws', await (async () => {
    for (let i = 0; i < 3; i++) await page.$eval('.ch [data-read]', (e) => e.click());
    return (await page.$eval('.ch [data-read]', (e) => e.getAttribute('aria-label'))) === 'Mark unread';
  })());
  check('manga search (type filter)', await visit('/search?type=manga&origin=ko', '.grid .card'));
  check('reader (vertical)', await visit('/read/00000000-0000-4000-8000-000000000000/11111111-0000-4000-8000-000000000005', '.reader .rwrap', { shot: 'reader' }) && (await count('.rwrap')) === 8);
  check('failed reader pages keep the original URL and retry', await (async () => {
    blockReaderImages = true;
    await visit('/read/00000000-0000-4000-8000-000000000000/11111111-0000-4000-8000-000000000006', '.reader .rpage');
    await page.waitForSelector('.reader img.rpage.failed', { timeout: 10000 });
    const src = await page.$eval('.reader img.rpage.failed', (img) => img.src);
    blockReaderImages = false;
    await page.$eval('.reader img.rpage.failed', (img) => img.click());
    await page.waitForFunction(() => { const img = document.querySelector('.reader img.rpage'); return img && img.complete && img.naturalWidth > 0; }, { timeout: 10000 });
    return src.startsWith('https://uploads.mangadex.org/data/') && !src.includes('cover-placeholder');
  })());
  await page.evaluate(() => localStorage.setItem('nx:settings', JSON.stringify({ readerMode: 'rtl' })));
  check('reader (paged RTL) + keyboard', await (async () => {
    await visit('/read/00000000-0000-4000-8000-000000000000/11111111-0000-4000-8000-000000000005', '.paged-wrap');
    const a = await text('#rcount'); await page.keyboard.press('ArrowLeft'); await new Promise((r) => setTimeout(r, 250)); const b = await text('#rcount');
    return a === '1 / 8' && b === '2 / 8';
  })());
  await page.evaluate(() => localStorage.removeItem('nx:settings'));

  check('adult manga is blocked by default, including direct reader links', await (async () => {
    const adultId = '00000000-0000-4000-8000-000000000009';
    const chapter = '11111111-0000-4000-8000-000000009001';
    await visit(`/manga/${adultId}`, '.empty');
    const detailBlocked = (await text('.empty')).includes('18+ manga is off');
    const before = networkRequests.filter((u) => u.includes(`/at-home/server/${chapter}`)).length;
    await visit(`/read/${adultId}/${chapter}`, '.empty');
    const after = networkRequests.filter((u) => u.includes(`/at-home/server/${chapter}`)).length;
    return detailBlocked && (await text('.empty')).includes('18+ manga is off') && before === after;
  })());
  check('adult section and anime direct routes are gated by default', await (async () => {
    const before = adultQueries.length;
    await visit('/adult?sort=latest&genre=Fantasy', '.empty');
    const noAdultFetch = adultQueries.length === before;
    const gated = (await text('.empty')).includes('off') && await count('[data-nav="adult"]') === 0;
    await visit('/anime/1099', '.empty');
    const detailGated = (await text('.empty')).includes('Not available');
    await visit('/watch/1099/1', '.hero-slide.active');
    return noAdultFetch && gated && detailGated && !(await page.$('#stage'));
  })());
  check('adult confirmation rejects wrong answers and supports cancellation', await (async () => {
    await visit('/settings', '[data-tg="adultManga"]');
    await page.$eval('[data-tg="adultManga"]', (e) => e.click());
    const answer = await page.$eval('#adult-question', (e) => { const [a, b, c] = e.textContent.match(/\d+/g).map(Number); return a * b - c; });
    await page.$eval('#adult-answer', (e, n) => { e.value = n; }, answer);
    await page.$eval('#adult-gate', (e) => e.requestSubmit());
    const noDeclaration = (await text('#adult-error')).includes('confirm') && await count('[data-nav="adult"]') === 0;
    await page.$eval('#adult-declare', (e) => e.click());
    await page.$eval('#adult-answer', (e) => { e.value = '-1'; });
    await page.$eval('#adult-gate', (e) => e.requestSubmit());
    const denied = (await text('#adult-error')).includes('correct') && await count('[data-nav="adult"]') === 0;
    await page.$eval('#adult-cancel', (e) => e.click());
    return noDeclaration && denied && await page.$eval('#adult-gate', (e) => e.hidden) && !(await page.$eval('[data-tg="adultManga"]', (e) => e.checked));
  })());
  check('18+ opt-in enables adult search and reader; turning it off hides history', await (async () => {
    await visit('/settings', '[data-tg="adultManga"]');
    await page.$eval('[data-tg="adultManga"]', (e) => e.click());
    await page.$eval('#adult-declare', (e) => e.click());
    const answer = await page.$eval('#adult-question', (e) => { const [a, b, c] = e.textContent.match(/\d+/g).map(Number); return a * b - c; });
    await page.$eval('#adult-answer', (e, n) => { e.value = n; }, answer);
    await page.$eval('#adult-gate', (e) => e.requestSubmit());
    await visit('/adult', '#adult-grid .card');
    const noExternalLinks = await count('.adult-sources a') === 0;
    const defaultQuery = adultQueries.at(-1);
    const defaultCorrect = defaultQuery?.variables.sort[0] === 'POPULARITY_DESC';
    await page.$eval('.adult-sort a[href*="sort=latest"]', (e) => e.click());
    await page.waitForFunction(() => location.hash.includes('sort=latest'));
    await page.waitForFunction(() => document.querySelector('#adult-count')?.textContent.includes('shown'));
    const latestQuery = adultQueries.at(-1);
    const latest = latestQuery?.variables.sort[0] === 'START_DATE_DESC' && (await text('.adult-filter-note')).includes('not episode upload');
    await page.select('[data-filter="genre"]', 'Fantasy');
    await page.waitForFunction(() => location.hash.includes('genre=Fantasy'));
    await page.waitForFunction(() => document.querySelector('#adult-count')?.textContent.includes('shown'));
    const genreQuery = adultQueries.at(-1);
    const genreOk = genreQuery?.variables.genre === 'Fantasy' && genreQuery?.variables.sort[0] === 'START_DATE_DESC';
    await page.select('[data-filter="format"]', 'OVA');
    await page.waitForFunction(() => location.hash.includes('format=OVA'));
    await page.waitForFunction(() => document.querySelector('#adult-count')?.textContent.includes('shown'));
    const formatQuery = adultQueries.at(-1);
    const formatOk = formatQuery?.variables.format === 'OVA' && formatQuery?.variables.genre === 'Fantasy';
    await page.$eval('#adult-more', (e) => e.click());
    await page.waitForFunction(() => document.querySelectorAll('#adult-grid .card').length === 2);
    const paged = adultQueries.at(-1)?.variables.page === 2;
    const versionNote = (await text('.adult-filter-note')).includes('uncensored editions');
    await visit('/adult', '#adult-grid .card');
    const filtersOk = defaultCorrect && latest && genreOk && formatOk && paged && versionNote;
    const nav = await count('[data-nav="adult"]') === 2;
    const adultBadge = (await text('#adult-grid .card')).includes('18+');
    await page.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true });
    await page.waitForSelector('#tabbar [data-nav="adult"]', { timeout: 10000 });
    const mobileNav = await page.$eval('#tabbar [data-nav="adult"]', (el) => { const r = el.getBoundingClientRect(); return getComputedStyle(el.parentElement).display === 'flex' && r.left >= 0 && r.right <= innerWidth; });
    await page.setViewport({ width: 1440, height: 900 });
    await visit('/watch/1099/1', '#markbtn');
    const adultServer = await page.$eval('#stage iframe', (e) => { const u = new URL(e.src); return u.hostname === 'megavid.buzz' && u.pathname === '/ani/1099/1/sub' && e.hasAttribute('sandbox'); });
    const separated = (await text('.adult-player-notice')).includes('not verified') && await count('#tabs [data-src="library"]') === 0 && await count('#tabs [data-src="megavid"]') === 1;
    await page.$eval('#tabs [data-src="supaplay"]', (e) => e.click());
    const switched = await page.$eval('#stage iframe', (e) => { const u = new URL(e.src); return u.hostname === 'supaplay.fun' && u.pathname === '/stream/ani/1099/1/sub' && e.hasAttribute('sandbox'); });
    await page.$eval('#markbtn', (e) => e.click());
    await visit('/search?type=manga&rating=adult', '.grid .card');
    const badge = (await text('.grid .card')).includes('18+');
    await visit('/scans/omega', '#scans-grid .card', { timeout: 10000 });
    await page.$eval('#scans-grid .poster', (e) => e.click());
    await page.waitForSelector('.ch-list .ch', { timeout: 10000 });
    const omegaChapters = await page.$$eval('.ch-list .ch', (links) => links.map((a) => a.getAttribute('href')));
    await page.$eval('.ch-list .ch', (e) => e.click());
    await page.waitForSelector('.reader .rpage', { timeout: 10000 });
    const omegaPages = await page.$$eval('.reader .rpage', (imgs) => imgs.map((img) => img.getAttribute('src')));
    const omegaOk = omegaChapters.length === 1 && omegaChapters[0].endsWith('/chapter-1') && omegaPages.length === 1 && omegaPages[0].startsWith('https://media.omegascans.org/');
    const adultId = '00000000-0000-4000-8000-000000000009';
    const chapter = '11111111-0000-4000-8000-000000009001';
    const requested = networkRequests.some((u) => u.includes('/manga?') && new URL(u).searchParams.getAll('contentRating[]').includes('pornographic'));
    await visit(`/read/${adultId}/${chapter}`, '.reader .rwrap');
    const pages = (await count('.rwrap')) === 8;
    await visit('/settings', '[data-tg="adultManga"]');
    await page.$eval('[data-tg="adultManga"]', (e) => e.click());
    const hidden = await page.evaluate(async () => !(await import('./js/store.js')).getHistory('manga').some((h) => h.contentRating === 'erotica'));
    const animeHidden = await page.evaluate(async () => !(await import('./js/store.js')).getHistory('anime').some((h) => h.id === '1099') && !(await import('./js/store.js')).allEntries('anime').some((e) => e.id === '1099'));
    return badge && requested && pages && hidden && omegaOk && nav && mobileNav && adultBadge && animeHidden && filtersOk && noExternalLinks && adultServer && separated && switched;
  })());

  check('backup import never enables adult mode', await (async () => {
    return page.evaluate(async () => {
      const store = await import('./js/store.js');
      store.importAll({ app: 'Neurem', settings: { adultManga: true, adultConfirmation: true } });
      return !store.getSettings().adultManga && !store.getSettings().adultConfirmation && !document.querySelector('[data-nav="adult"]');
    });
  })());
  check('listing view persists across anime and manga', await (async () => {
    await visit('/search?type=anime', '#grid .card');
    await page.$eval('[data-layout="list"]', (e) => e.click());
    const list = await page.$eval('#grid', (e) => e.classList.contains('list-view'));
    await visit('/manga', '#comic-grid .card', { timeout: 10000 });
    const persisted = await page.$eval('#comic-grid', (e) => e.classList.contains('list-view'));
    await page.$eval('[data-layout="grid"]', (e) => e.click());
    return list && persisted && !(await page.$eval('#comic-grid', (e) => e.classList.contains('list-view')));
  })());
  check('reader tools change width and jump to a page', await (async () => {
    await visit('/read/00000000-0000-4000-8000-000000000000/11111111-0000-4000-8000-000000000001', '.reader .rwrap');
    const oneSettings = await page.$$eval('[aria-label="Open reader settings"], #rset, [data-reader-settings]', (els) => els.length === 1) && !!(await page.$('#reader-saver'));
    await page.$eval('.reader-tools summary', (e) => e.click());
    await page.$eval('#reader-width', (e) => { e.value = '70'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval('#reader-page', (e) => { e.value = '3'; });
    await page.$eval('#reader-jump', (e) => e.requestSubmit());
    const width = await page.$eval('.reader', (e) => e.style.getPropertyValue('--reader-page-width') === '70%') && await page.evaluate(async () => (await import('./js/store.js')).getSettings().readerWidth === 70);
    await page.$eval('#modes [data-mode="rtl"]', (e) => e.click());
    await page.$eval('.reader-tools summary', (e) => e.click());
    await page.$eval('#reader-page', (e) => { e.value = '3'; });
    await page.$eval('#reader-jump', (e) => e.requestSubmit());
    const paged = await page.$eval('#rcount', (e) => e.textContent.startsWith('3 /'));
    await visit('/scans/vortex/mock-iken/1', '.reader-tools', { timeout: 10000 });
    const scan = await page.$eval('.reader', (e) => e.style.getPropertyValue('--reader-page-width') === '70%');
    await visit('/asura/mock-series/1', '.reader', { timeout: 10000 });
    const asura = !!(await page.$('.reader-tools'));
    return oneSettings && width && paged && scan && asura;
  })());

  check('reader dock layouts and controls work across source readers', await (async () => {
    await visit('/scans/vortex/mock-iken/1', '.reader-dock', { timeout: 10000 });
    await page.$eval('.reader-tools summary', (e) => e.click());
    await page.$eval('[data-reader-mode="ltr"]', (e) => e.click());
    const first = await page.$eval('.source-reader', (e) => e.dataset.mode === 'ltr' && e.querySelectorAll('.reader-current').length === 1);
    await page.$eval('[data-reader-next]', (e) => e.click());
    const next = await page.$eval('[data-reader-count]', (e) => e.textContent.startsWith('2 /'));
    await page.$eval('[data-reader-fit="height"]', (e) => e.click());
    const fit = await page.$eval('.reader', (e) => e.dataset.fit === 'height');
    await page.$eval('#reader-gap', (e) => { e.value = '20'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    const gap = await page.$eval('.reader', (e) => e.style.getPropertyValue('--reader-page-gap') === '20px');
    await page.$eval('[data-reader-mode="vertical"]', (e) => e.click());
    await page.$eval('[data-reader-fit="width"]', (e) => e.click());
    return first && next && fit && gap;
  })());
  check('reader dock stays in the viewport and settings respect reduced motion', await (async () => {
    await visit('/asura/mock-series/1', '.reader-dock', { timeout: 10000 });
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    const inView = await page.$eval('.reader-dock', (e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.$eval('.reader-tools summary', (e) => e.click());
    const reduced = await page.$eval('.reader-tools-panel', (e) => getComputedStyle(e).animationName === 'none');
    await page.keyboard.press('Escape');
    const closed = await page.$eval('.reader-tools', (e) => !e.open);
    await page.emulateMediaFeatures([]); return inView && reduced && closed;
  })());
  check('reader fullscreen enters and exits without replacing the scrolling root', await (async () => {
    await visit('/asura/mock-series/1', '.reader-dock', { timeout: 10000 });
    await page.click('[data-reader-full]');
    await page.waitForFunction(() => !!document.fullscreenElement, { timeout: 5000 });
    const entered = await page.evaluate(() => document.fullscreenElement === document.documentElement);
    await page.click('[data-reader-full]');
    await page.waitForFunction(() => !document.fullscreenElement && document.querySelector('[data-reader-full]')?.getAttribute('aria-label') === 'Enter fullscreen', { timeout: 5000 });
    return entered && await page.$eval('[data-reader-full]', (e) => e.getAttribute('aria-label') === 'Enter fullscreen');
  })());
  check('reader auto-scroll starts, pauses and stops on navigation', await (async () => {
    await visit('/asura/mock-series/1', '.reader-dock', { timeout: 10000 });
    await page.evaluate(() => { document.querySelectorAll('.rwrap').forEach((el) => el.style.minHeight = '1000px'); window.scrollTo({ top: 0, behavior: 'instant' }); });
    await page.click('[data-reader-auto]');
    await new Promise((r) => setTimeout(r, 500));
    const running = await page.evaluate(() => window.scrollY > 0 && document.querySelector('[data-reader-auto]').getAttribute('aria-pressed') === 'true');
    await page.click('[data-reader-auto]');
    const paused = await page.$eval('[data-reader-auto]', (e) => e.getAttribute('aria-pressed') === 'false');
    return running && paused;
  })());
  check('reader auto-scroll waits for lazy pages and resumes when they expand the strip', await (async () => {
    const held = { match: (url) => url.includes('/chapters/mock-series/1/3.webp'), requests: [] };
    heldImage = held;
    try {
      // Install the hold before navigating so the third page can never finish early.
      await visit('/asura/mock-series/1', '.reader-dock', { timeout: 10000 });
      const before = await page.evaluate(async () => {
        const s = await import('./js/store.js');
        s.setSetting('readerSpeed', 250);
        const imgs = document.querySelectorAll('.reader-view .rpage');
        for (const img of [imgs[0], imgs[1]]) { img.style.minHeight = '150px'; img.style.height = '150px'; }
        window.scrollTo({ top: 0, behavior: 'instant' });
        return { complete: [imgs[0].complete, imgs[1].complete, imgs[2].complete] };
      });
      await page.click('[data-reader-auto]');
      await new Promise((r) => setTimeout(r, 1500));
      // Auto-scroll has caught up with the bottom of the rendered strip, but page 3 is still downloading.
      const stalled = await page.evaluate(() => {
        const doc = document.scrollingElement, third = document.querySelectorAll('.reader-view .rpage')[2], btn = document.querySelector('[data-reader-auto]');
        return { pressed: btn.getAttribute('aria-pressed'), y: window.scrollY, bottom: window.scrollY + innerHeight >= doc.scrollHeight - 2, thirdComplete: third.complete };
      });
      for (let i = 0; i < 40 && !held.requests.length; i++) await new Promise((r) => setTimeout(r, 50));
      const requested = held.requests.length;
      heldImage = null;
      for (const req of held.requests.splice(0)) req.respond({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: imageFor(req.url()) }).catch(() => {});
      await page.waitForFunction(() => { const i = document.querySelectorAll('.reader-view .rpage')[2]; return i.complete && i.naturalWidth > 0; }, { timeout: 10000 });
      const afterLoad = await page.evaluate(() => {
        const r = document.querySelectorAll('.reader-view .rpage')[2].getBoundingClientRect();
        return { pressed: document.querySelector('[data-reader-auto]').getAttribute('aria-pressed'), y: window.scrollY, bottom: r.bottom, vh: innerHeight };
      });
      await page.waitForFunction((y0) => window.scrollY > y0 + 120, { timeout: 6000 }, afterLoad.y);
      const resumed = await page.evaluate(() => ({ pressed: document.querySelector('[data-reader-auto]').getAttribute('aria-pressed'), y: window.scrollY }));
      await page.click('[data-reader-auto]');
      const paused = await page.evaluate(async () => {
        const s = await import('./js/store.js');
        s.setSetting('readerSpeed', 100);
        window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' });
        return document.querySelector('[data-reader-auto]').getAttribute('aria-pressed') === 'false';
      });
      // At the true end (all pages loaded) auto-scroll still stops on its own.
      await page.click('[data-reader-auto]');
      await page.waitForFunction(() => { const b = document.querySelector('[data-reader-auto]'); return b.getAttribute('aria-pressed') === 'false' && b.getAttribute('aria-label') === 'Start auto-scroll'; }, { timeout: 4000 });
      const stoppedAtEnd = await page.$eval('[data-reader-auto]', (e) => e.getAttribute('aria-pressed') === 'false');
      return before.complete[0] && before.complete[1] && before.complete[2] === false && requested > 0
        && stalled.pressed === 'true' && stalled.bottom && !stalled.thirdComplete
        && afterLoad.pressed === 'true' && afterLoad.bottom > afterLoad.vh + 100 && afterLoad.y <= stalled.y + 100
        && resumed.pressed === 'true' && resumed.y > afterLoad.y + 120 && paused && stoppedAtEnd;
    } finally { heldImage = null; }
  })());
  check('auto-scroll transitions to the next chapter and keeps scrolling', await (async () => {
    const mangaId = '00000000-0000-4000-8000-000000000000';
    const ch1 = `/read/${mangaId}/11111111-0000-4000-8000-000000000001`;
    const ch2Id = '11111111-0000-4000-8000-000000000002';
    await visit(ch1, '.reader-dock', { timeout: 10000 });
    const toggleWorks = await page.evaluate(() => {
      const toggle = document.querySelector('#reader-autonext');
      if (!toggle) return false;
      const byDefault = toggle.checked;
      toggle.checked = false; toggle.dispatchEvent(new Event('change', { bubbles: true }));
      const off = JSON.parse(localStorage.getItem('nx:settings') || '{}').readerAutoNext === false;
      toggle.checked = true; toggle.dispatchEvent(new Event('change', { bubbles: true }));
      const on = JSON.parse(localStorage.getItem('nx:settings') || '{}').readerAutoNext === true;
      return byDefault && off && on;
    });
    const shorten = async () => page.evaluate(async () => {
      const s = await import('./js/store.js');
      s.setSetting('readerSpeed', 250);
      document.querySelectorAll('.reader-view .rpage').forEach((img) => { img.style.minHeight = '90px'; img.style.height = '90px'; });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await shorten();
    await page.click('[data-reader-auto]');
    await page.waitForSelector('.reader-next', { timeout: 8000 });
    const card = await page.$eval('.reader-next', (e) => {
      const r = e.getBoundingClientRect(), dock = document.querySelector('.reader-dock').getBoundingClientRect();
      return {
        text: e.textContent,
        inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
        aboveDock: r.bottom <= dock.top + 1,
        count: e.querySelector('.reader-next-count')?.textContent || '',
        stopped: document.querySelector('[data-reader-auto]').getAttribute('aria-pressed') === 'false',
      };
    });
    // "Stay here" cancels the transition and leaves the reader on this chapter.
    await page.$eval('.reader-next [data-next-cancel]', (e) => e.click());
    const cancelled = await page.evaluate((want) => !document.querySelector('.reader-next') && location.hash.endsWith(want) && document.querySelector('[data-reader-auto]').getAttribute('aria-pressed') === 'false', ch1.split('/').pop());
    // Start again and let the countdown finish this time.
    await shorten();
    await page.click('[data-reader-auto]');
    await page.waitForSelector('.reader-next', { timeout: 8000 });
    await page.waitForFunction((want) => location.hash.endsWith(want) && document.querySelectorAll('.reader-view .rpage').length === 8, { timeout: 10000 }, ch2Id);
    const arrived = await page.evaluate((want) => ({ hashOk: location.hash.endsWith(want), title: document.title, cardGone: !document.querySelector('.reader-next') }), ch2Id);
    await page.waitForFunction(() => document.querySelector('[data-reader-auto]')?.getAttribute('aria-pressed') === 'true', { timeout: 5000 });
    const y0 = await page.evaluate(() => window.scrollY);
    await page.waitForFunction((y) => window.scrollY > y + 80, { timeout: 6000 }, y0);
    const resumed = await page.evaluate(() => ({ pressed: document.querySelector('[data-reader-auto]').getAttribute('aria-pressed'), y: window.scrollY }));
    await page.click('[data-reader-auto]');
    await page.evaluate(async () => { (await import('./js/store.js')).setSetting('readerSpeed', 100); });
    return toggleWorks && card.text.includes('Next chapter') && card.inView && card.aboveDock && ['3', '2', '1'].includes(card.count) && card.stopped
      && cancelled && arrived.hashOk && arrived.title.includes('Ch. 2') && arrived.cardGone
      && resumed.pressed === 'true' && resumed.y > y0 + 80;
  })());

  console.log('Tracker, discover, settings');
  check('add to list from card menu', await (async () => {
    await visit('/', '.rail .card .quick');
    await page.evaluate(() => document.querySelector('.rail .card .quick').click());
    await page.waitForSelector('.popover button[data-status="current"]'); await page.evaluate(() => document.querySelector('.popover button[data-status="current"]').click());
    await new Promise((r) => setTimeout(r, 200));
    return Object.keys(JSON.parse(await page.evaluate(() => localStorage.getItem('nx:library')))).length >= 2;
  })());
  check('library shows the entry', await visit('/library', '.lib-card', { shot: 'library' }));
  check('library +1 progress', await (async () => { await page.click('[data-step="1"]'); await new Promise((r) => setTimeout(r, 250)); return (await text('.lib-card b')) === '1'; })());
  check('discover directory', await visit('/discover', '.dir-card', { shot: 'discover' }) && (await count('.dir-card')) > 30);
  check('free streaming directory lists official services', await (async () => {
    await visit('/free', '.free-card');
    const cards = await page.$$eval('.free-page #services .free-card', (a) => a.map((x) => ({ href: x.querySelector('.free-actions a')?.getAttribute('href') || '', target: x.querySelector('.free-actions a')?.getAttribute('target') || '', text: x.textContent })));
    const filters = await count('[data-filter]');
    return cards.length >= 10 && filters >= 4 && cards.every((c) => c.href.startsWith('https://') || c.href.startsWith('#/')) && cards.some((c) => c.text.includes('Free with ads')) && cards.some((c) => c.text.includes('Play here'));
  })());
  check('free directory search rewrites links to the searched title', await (async () => {
    await page.$eval('#q', (e) => { e.value = 'Bocchi the Rock'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForFunction(() => document.querySelector('.free-page #services .free-card .free-actions a')?.getAttribute('href')?.includes('Bocchi'), { timeout: 5000 });
    return await page.$eval('.free-page', (e) => e.textContent.includes('to search for “Bocchi the Rock”'));
  })());
  check('anime detail shows a free streaming rail with slider arrows', await (async () => {
    await visit('/anime/1002', '.free-streams .free-card');
    const cards = await count('.free-streams .free-card');
    const arrows = await count('.free-streams [data-rail]');
    return cards >= 4 && arrows === 2;
  })());
  check('free library page', await visit('/free', '.lib-item', { shot: 'free' }));
  check('settings', await visit('/settings', '.set-card', { shot: 'settings' }));
  check('route navigation replaces the delegated-listener root', await (async () => {
    await page.evaluate(() => { window.oldRouteRoot = document.querySelector('.route-root'); location.hash = '#/discover'; });
    await page.waitForSelector('.dir-card');
    return await page.evaluate(() => !window.oldRouteRoot.isConnected && window.oldRouteRoot !== document.querySelector('.route-root'));
  })());
  await visit('/settings', '.set-card');
  check('lightweight effects can be manually overridden', await (async () => {
    await page.$eval('[data-set="performanceMode"][data-v="on"]', (e) => e.click());
    const on = await page.$eval('html', (e) => e.dataset.performance === 'on');
    const noBlur = await page.$eval('.set-card', (e) => getComputedStyle(e).backdropFilter === 'none');
    await page.$eval('[data-set="performanceMode"][data-v="off"]', (e) => e.click());
    const off = await page.$eval('html', (e) => e.dataset.performance === 'off');
    await page.$eval('[data-set="performanceMode"][data-v="auto"]', (e) => e.click());
    return on && noBlur && off;
  })());
  check('settings: change accent', await (async () => { await page.click('[data-set="accent"][data-v="rose"]'); return (await page.$eval('html', (e) => e.dataset.accent)) === 'rose'; })());
  check('TV mode enables directional navigation', await (async () => {
    await page.$eval('[data-tv="on"]', (e) => e.click());
    if (!(await page.$eval('html', (e) => e.dataset.tvMode === 'on'))) return false;
    await visit('/', '.nav a[data-nav="anime"]');
    await page.focus('.nav a[data-nav="anime"]'); await page.keyboard.press('ArrowRight');
    const moved = await page.evaluate(() => document.activeElement?.dataset.nav === 'manga');
    await visit('/settings', '[data-tv="off"]');
    await page.$eval('[data-tv="off"]', (e) => e.click());
    return moved && (await page.$eval('html', (e) => e.dataset.tvMode === 'off'));
  })());
  check('TV auto detection can be manually overridden', await (async () => {
    const ua = await page.evaluate(() => navigator.userAgent);
    await page.$eval('[data-tv="auto"]', (e) => e.click());
    await page.setUserAgent('Mozilla/5.0 (SMART-TV; Tizen 7.0)');
    await visit('/settings', '[data-tv="off"]');
    const automatic = await page.$eval('html', (e) => e.dataset.device === 'tv' && e.dataset.tvMode === 'on');
    await page.$eval('[data-tv="off"]', (e) => e.click());
    const overridden = await page.$eval('html', (e) => e.dataset.tvMode === 'off');
    await page.$eval('[data-tv="auto"]', (e) => e.click());
    await page.setUserAgent(ua);
    await visit('/settings', '[data-tv="auto"]');
    return automatic && overridden;
  })());
  check('brand animation respects reduced motion and lightweight mode', await (async () => {
    await page.evaluate(async () => { const s = await import('./js/store.js'); s.setSetting('performanceMode', 'off'); s.setSetting('reduceMotion', false); });
    const normal = await page.$eval('.topbar .brand img', (e) => getComputedStyle(e).animationName);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const reduced = await page.$eval('.topbar .brand img', (e) => getComputedStyle(e).animationName);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'on'));
    const light = await page.$eval('.topbar .brand img', (e) => getComputedStyle(e).animationName);
    await page.evaluate(async () => (await import('./js/store.js')).setSetting('performanceMode', 'auto'));
    return normal === 'brand-flourish' && reduced === 'none' && light === 'none';
  })());
  check('footer glitch respects reduced motion', await (async () => {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const result = await page.$eval('.dev-name', (e) => getComputedStyle(e, '::before').animationName === 'none');
    await page.emulateMediaFeatures([]); return result;
  })());
  check('footer credits Gab accessibly', await page.$eval('.dev-signature', (e) => e.getAttribute('aria-label') === 'Developed by Gab' && e.querySelector('.dev-name')?.textContent === 'Gab'));
  check('about', await visit('/about', '.prose'));
  check('404 route', await visit('/nope', '.empty'));

  console.log('Search palette');
  check('Ctrl+K opens palette and finds results', await (async () => {
    await visit('/', '.hero-slide.active');
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    await page.waitForSelector('#pal-input'); await page.type('#pal-input', 'bocchi');
    await page.waitForSelector('.pal-item[href]', { timeout: 6000 });
    if (SHOTS) await page.screenshot({ path: new URL('./__screens__/palette.png', import.meta.url).pathname });
    return true;
  })());
  check('command palette idle state offers working quick actions', await (async () => {
    // The previous check leaves the palette open with a query; close it so the next
    // open starts in the idle state (visiting '/' again is a same-document navigation).
    await page.keyboard.press('Escape');
    await visit('/', '.hero-slide.active');
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    await page.waitForSelector('#palette .pal-act');
    const labels = await page.$$eval('#palette .pal-act', (els) => els.map((el) => el.textContent.trim()).join(' | '));
    const before = await page.evaluate(async () => (await import('./js/store.js')).getSettings().theme);
    await page.$$eval('#palette .pal-act', (els) => { els.find((el) => el.textContent.includes('Switch theme'))?.click(); });
    await new Promise((r) => setTimeout(r, 80));
    const after = await page.evaluate(async () => ({ open: !!document.querySelector('#palette'), theme: (await import('./js/store.js')).getSettings().theme, html: document.documentElement.dataset.theme }));
    for (let i = 0; i < 3; i++) {
      const current = await page.evaluate(async () => (await import('./js/store.js')).getSettings().theme);
      if (current === before) break;
      await page.$eval('[data-action="theme"]', (e) => e.click());
    }
    await page.evaluate(() => { const t = document.querySelector('#toasts'); if (t) t.innerHTML = ''; });
    return labels.includes('Continue watching') && labels.includes('Switch theme to') && labels.includes('Keyboard shortcuts')
      && !after.open && after.theme !== before && after.html === after.theme;
  })());
  check('topbar theme control cycles dark → OLED → light and back', await (async () => {
    const start = await page.evaluate(async () => (await import('./js/store.js')).getSettings().theme);
    const seen = [];
    for (let i = 0; i < 3; i++) {
      await page.$eval('[data-action="theme"]', (e) => e.click());
      seen.push(await page.evaluate(async () => { const s = (await import('./js/store.js')).getSettings().theme; return document.documentElement.dataset.theme === s ? s : 'mismatch'; }));
    }
    await page.evaluate(() => { const t = document.querySelector('#toasts'); if (t) t.innerHTML = ''; });
    return start === 'dark' && seen.join(',') === 'oled,light,dark';
  })());

  console.log('Mobile');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  check('mobile home + tab bar', await visit('/', '.hero-slide.active', { shot: 'mobile-home' }) && (await page.$eval('.tabbar', (e) => getComputedStyle(e).display)) === 'flex');
  check('mobile device hint is automatic', await page.$eval('html', (e) => e.dataset.device === 'phone'));
  check('mobile release blocks have two columns and visible titles', await (async () => {
    await visit('/releases', '#release-grid .card');
    return await page.$eval('#release-grid', (grid) => { const a = grid.querySelectorAll('.card'); return a.length >= 2 && a[0].getBoundingClientRect().top === a[1].getBoundingClientRect().top && !!a[0].querySelector('.title').textContent && document.documentElement.scrollWidth <= window.innerWidth + 1; });
  })());
  check('mobile detail', await visit('/anime/1002', '.detail-title', { shot: 'mobile-anime' }));
  check('no horizontal overflow on mobile', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true });
  check('update window fits a small phone and closes with OK', await (async () => {
    await page.$eval('[data-action="whats-new"]', (el) => el.click());
    const fits = await page.$eval('.update-window', (el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
    await page.click('.update-ok');
    return fits && !(await page.$('#update-notice'));
  })());
  check('small phone home stays within viewport', await visit('/', '.hero-slide.active') && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('small phone watch page stays within viewport', await visit('/watch/1000/1', '#stage') && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('small phone manga sorting and connection check fit the screen', await (async () => {
    await visit('/manga?q=Mock', '#comic-grid');
    await page.click('.comic-diagnostic summary');
    await page.$eval('#comic-check', (el) => el.scrollIntoView({ block: 'center' }));
    await new Promise((r) => setTimeout(r, 500));
    // Provider responses can reflow the grid while it loads; activate the intended control.
    await page.$eval('#comic-check', (el) => el.click());
    try { await page.waitForFunction(() => document.querySelectorAll('#comic-check-results li').length >= 5 && !document.querySelector('#comic-check-results').textContent.includes('Checking…'), { timeout: 12000 }); } catch (error) { console.error('Diagnostic state:', await page.evaluate(() => ({ hash: location.hash, text: document.querySelector('#comic-check-results')?.textContent, app: document.querySelector('#app')?.textContent.slice(0, 300) }))); throw error; }
    return await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && !!document.querySelector('#comic-sort a.on') && !document.querySelector('#comic-check').disabled);
  })());
  check('small phone scan reader stays within viewport', await visit('/scans/vortex/mock-iken/1', '.reader .rpage', { timeout: 10000 }) && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  check('profile tracks completions once and shows a private local identity', await (async () => {
    await visit('/profile', '.profile-page');
    return await page.evaluate(async () => {
      const store = await import('./js/store.js'); const profile = await import('./js/profile.js');
      const before = profile.getProfile();
      store.toggleMark('anime', 'test-profile-item', 987654, true);
      store.toggleMark('anime', 'test-profile-item', 987654, false);
      store.toggleMark('anime', 'test-profile-item', 987654, true);
      const after = profile.getProfile(), backup = store.exportAll();
      return after.xp === before.xp + 20 && after.id === before.id && !('id' in backup.profile) && document.querySelector('.profile-note').textContent.includes('not a hardware ID');
    });
  })());
  check('level-up notice is non-blocking and dismissible', await (async () => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('nx:level-up', { detail: { level: 8, title: 'Page Seeker' } })));
    const shown = await page.$eval('.level-notice', (el) => el.getAttribute('role') === 'status' && el.textContent.includes('Level 8 unlocked') && el.textContent.includes('Page Seeker'));
    await page.$eval('.level-notice button', (el) => el.click());
    return shown && !(await page.$('.level-notice'));
  })());
  check('profile name is saved and rendered safely', await (async () => {
    await page.$eval('#profile-name', (el) => { el.value = '<img src=x onerror=alert(1)>'; });
    await page.$eval('#profile-name-form', (el) => el.requestSubmit());
    return await page.$eval('.profile-intro h1', (el) => el.textContent.includes('<img') && !el.querySelector('img'));
  })());

  check('no uncaught JS / console errors', errors.length === 0, `\n    ${errors.slice(0, 6).join('\n    ')}`);
  failed = results.filter((r) => !r.ok).length;
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} check(s) failed` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
