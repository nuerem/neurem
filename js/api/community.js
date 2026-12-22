// Clients for community streaming embeds, enhanced direct playback, and worker extractors.
import { safeUrl } from '../util.js';

export function baseUrl(value) {
  const url = safeUrl(String(value || '').trim());
  if (!url) throw new Error('Enter a valid HTTPS deployment URL.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Use an HTTPS deployment URL without credentials, a query or a fragment.');
  }
  return parsed.href.replace(/\/+$/, '');
}

async function json(url, signal) {
  let response;
  try { response = await fetch(url, { signal, credentials: 'omit' }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Could not reach the deployment. Check its URL, HTTPS and CORS settings.'); }
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(typeof detail?.error === 'string' ? detail.error : `Deployment returned HTTP ${response.status}.`);
  }
  const data = await response.json();
  if (data?.error) throw new Error(String(data.error));
  return data;
}

export async function anipubSearch(base, query, signal) {
  const text = String(query || '').trim();
  if (text.length < 3) throw new Error('Search for at least three characters.');
  const data = await json(`${baseUrl(base)}/api/search/${encodeURIComponent(text)}`, signal);
  return (Array.isArray(data) ? data : [data]).filter((item) => /^\d+$/.test(String(item?.Id)) && item?.Name).slice(0, 50);
}

export function anipubPlayer(base, id, episode, audio = 'sub') {
  if (!/^\d+$/.test(String(id)) || !Number.isInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid AniPub title or episode.');
  return `${baseUrl(base)}/AniPlayer/${id}/${episode - 1}?type=${audio}`;
}

// The direct AniList/episode fallback used by Kitsune's watch player.
export const INSTANT_ORIGIN = 'https://megaplay.buzz';
export function instantEmbed(id, episode, audio = 'sub', opts = {}) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid title, episode or audio.');
  const url = new URL(`${INSTANT_ORIGIN}/stream/ani/${Number(id)}/${episode}/${audio}`);
  if (opts.server != null) {
    const s = Number(opts.server);
    if (!Number.isInteger(s) || s < 1 || s > 9) throw new Error('Invalid server number.');
    url.searchParams.set('s', String(s));
  }
  if (opts.autoplay != null) url.searchParams.set('autoplay', opts.autoplay ? '1' : '0');
  return url.href;
}

/** Append an autoplay hint to an embed URL. Providers may ignore it. */
export function withAutoplay(url, on) {
  try {
    const u = new URL(url);
    u.searchParams.set('autoplay', on ? '1' : '0');
    return u.href;
  } catch { return url; }
}

/* ---------- Enhanced Instant play & 4Animo ----------------------------------
   MegaPlay and 4Animo expose JSON source lists (getSources) with raw stream
   URLs, subtitle tracks and intro/outro markers. When CORS or the streaming
   worker succeeds, Neurem plays the raw stream in its built-in player. */

const INSTANT_KEY = 'i?LMTAx0Q6,:}50U';      // AES-256 key, zero-padded
const INSTANT_IV = "W0;27ToaUpl_P%'c";       // AES-CBC IV
const INSTANT_TOKEN_SECRET = 'MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s';

const b64urlToBytes = (value) => {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const bytesToB64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function aesImportKey() {
  const key = new Uint8Array(32);
  key.set(new TextEncoder().encode(INSTANT_KEY));
  return crypto.subtle.importKey('raw', key, { name: 'AES-CBC' }, false, ['decrypt']);
}

/** Decrypt MegaPlay's `enc` payload into the stream URL. */
export async function decryptInstantSource(enc) {
  try {
    const encrypted = b64urlToBytes(String(enc));
    if (!encrypted.length || encrypted.length % 16 !== 0) return null;
    const key = await aesImportKey();
    const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: new TextEncoder().encode(INSTANT_IV) }, key, encrypted);
    const data = JSON.parse(new TextDecoder().decode(plain));
    return typeof data?.file === 'string' ? data.file : null;
  } catch { return null; }
}

/** Sign a tokenized CDN stream URL the way the provider's player does. */
export async function signInstantUrl(m3u8) {
  if (typeof m3u8 !== 'string' || !m3u8 || /[?&]token=/.test(m3u8)) return m3u8;
  const match = m3u8.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!match) return m3u8;
  try {
    const pathKey = `${match[1].toLowerCase()}/${match[2].toLowerCase()}`;
    const payload = `${Math.floor(Date.now() / 1000) + 90}|${pathKey}`;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(INSTANT_TOKEN_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
    const url = new URL(m3u8);
    url.searchParams.set('token', `${bytesToB64url(new TextEncoder().encode(payload))}.${bytesToB64url(sig)}`);
    return url.href;
  } catch { return m3u8; }
}

async function fetchJson(url, signal) {
  const res = await fetch(url, { signal, credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function normalizeTrackList(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((t) => t && typeof t.file === 'string' && /^https:\/\//.test(t.file))
    .map((t) => ({
      url: t.file,
      label: String(t.label || 'Subtitles'),
      lang: /english/i.test(t.label || '') ? 'en' : String(t.label || 'en').slice(0, 2).toLowerCase(),
      default: !!t.default,
    }));
}

export async function instantDirect(id, episode, audio = 'sub', opts = {}) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid title, episode or audio.');
  const attempts = [];
  const query = new URLSearchParams({ anilist: String(Number(id)), episode: String(episode), audio });
  if (opts.server != null) query.set('s', String(Number(opts.server)));
  if (opts.proxy) attempts.push(`${String(opts.proxy).replace(/\/+$/, '')}/instant?${query}`);
  attempts.push(null);

  for (const base of attempts) {
    try {
      let payload;
      if (base) payload = await fetchJson(base, opts.signal);
      else {
        const pageRes = await fetch(instantEmbed(id, episode, audio, { server: opts.server }), { signal: opts.signal, credentials: 'omit' });
        if (!pageRes.ok) continue;
        const page = await pageRes.text();
        const doc = new DOMParser().parseFromString(page, 'text/html');
        const mediaId = doc.querySelector('.mg3-player > .fix-area')?.getAttribute('data-id')?.trim()
          || doc.querySelector('[data-id]')?.getAttribute('data-id')?.trim()
          || page.match(/File\s+(\d+)/i)?.[1]
          || page.match(/data-id="([\w-]+)"/)?.[1];
        if (!mediaId) continue;
        const q = new URLSearchParams({ id: mediaId });
        if (opts.server != null) q.set('s', String(Number(opts.server)));
        const data = await fetchJson(`${INSTANT_ORIGIN}/stream/getSources?${q}`, opts.signal);
        const raw = typeof data?.sources === 'string' ? data.sources : data?.sources?.file;
        const file = raw || await decryptInstantSource(data?.enc);
        if (!file) continue;
        payload = {
          url: await signInstantUrl(file),
          tracks: Array.isArray(data?.tracks) ? data.tracks : [],
          intro: data?.intro, outro: data?.outro,
        };
      }
      if (!payload?.url || !/^https:\/\//.test(payload.url)) continue;
      return {
        url: payload.url,
        type: /\.m3u8(\?|#|$)/i.test(payload.url) ? 'hls' : 'mp4',
        tracks: normalizeTrackList(payload.tracks),
        intro: normalizeMarker(payload.intro),
        outro: normalizeMarker(payload.outro),
      };
    } catch { /* try the next attempt */ }
  }
  return null;
}

/** Enhanced 4Animo playback via the optional streaming worker. */
export async function fouranimoDirect(base, id, episode, audio = 'sub', signal) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid title, episode or audio.');
  const payload = await json(`${baseUrl(base)}/4animo?${new URLSearchParams({ anilist: String(Number(id)), episode: String(episode), audio })}`, signal);
  if (!payload?.url || !/^https:\/\//.test(payload.url)) throw new Error('No playable stream returned.');
  return {
    url: payload.url,
    type: /\.m3u8(\?|#|$)/i.test(payload.url) ? 'hls' : 'mp4',
    tracks: normalizeTrackList(payload.tracks),
    intro: normalizeMarker(payload.intro),
    outro: normalizeMarker(payload.outro),
  };
}

function normalizeMarker(value) {
  const start = Number(value?.start), end = Number(value?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end < 0) return null;
  return { start: Math.max(0, start), end };
}

// Aniweeb publishes an AniList-keyed episode-player embed, with numbered servers.
export function aniweebEmbed(id, episode, audio = 'sub', server = 1) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio) || ![1, 2].includes(server)) throw new Error('Invalid title, episode, audio or server.');
  return `https://api.aniweeb.net/embed/ani/${Number(id)}/${episode}?${new URLSearchParams({ track: audio, server: String(server) })}`;
}

// Ani.pm publishes an AniList-keyed episode player with optional hardsub mode.
// Like Instant play, Ani.pm checks document.domain and rejects sandboxed iframes.
export function anipmEmbed(id, episode, audio = 'sub', opts = {}) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid title, episode or audio.');
  const url = new URL(`https://ani.pm/embed/ani/${Number(id)}/${episode}/${audio}`);
  if (opts.hardsub) url.searchParams.set('hardsub', '1');
  return url.href;
}

// MAL-ID keyed open-source GitHub documented episode players (VidLink, BabaStream).
export function vidlinkEmbed(malId, episode, audio = 'sub', opts = {}) {
  if (!/^\d+$/.test(String(malId)) || !Number.isSafeInteger(Number(malId)) || Number(malId) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub', 'hindi'].includes(audio)) {
    throw new Error('Invalid MAL ID, episode or audio.');
  }
  const url = new URL(`https://vidlink.pro/anime/${Number(malId)}/${episode}/${audio}`);
  url.searchParams.set('fallback', 'true');
  if (opts.primaryColor && /^[0-9a-f]{6}$/i.test(opts.primaryColor)) url.searchParams.set('primaryColor', opts.primaryColor);
  if (opts.secondaryColor && /^[0-9a-f]{6}$/i.test(opts.secondaryColor)) url.searchParams.set('secondaryColor', opts.secondaryColor);
  if (opts.autoplay != null) url.searchParams.set('autoplay', opts.autoplay ? 'true' : 'false');
  url.searchParams.set('nextbutton', 'true');
  if (opts.startAt > 5) url.searchParams.set('startAt', String(Math.floor(opts.startAt)));
  return url.href;
}

export function babastreamEmbed(malId, episode, audio = 'sub') {
  if (!/^\d+$/.test(String(malId)) || !Number.isSafeInteger(Number(malId)) || Number(malId) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) {
    throw new Error('Invalid MAL ID, episode or audio.');
  }
  return `https://babastream.top/embed/${Number(malId)}/${episode}/${audio}`;
}

/* ---------- strm.cx ---------------------------------------------------------
   AniList/MAL-keyed embed with four tracks (sub, hsub, ssub, dub). The player
   exposes a host integration protocol over a MessageChannel port for progress,
   completion, fullscreen requests and key forwarding. */
export const STRM_ORIGIN = 'https://strm.cx';
export const STRM_PROTOCOL = 'strmcx/v1';
export const STRM_TRACKS = Object.freeze(['sub', 'hsub', 'ssub', 'dub']);

export function strmEmbed(id, episode, opts = {}) {
  const track = opts.track || (opts.audio === 'dub' ? 'dub' : 'sub');
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !STRM_TRACKS.includes(track)) {
    throw new Error('Invalid title, episode or track.');
  }
  const catalog = opts.catalog || 'anilist';
  if (!['anilist', 'mal'].includes(catalog)) throw new Error('Invalid catalog.');
  const url = new URL(`${STRM_ORIGIN}/stream/${catalog}/${Number(id)}/${episode}/${track}`);
  if (opts.color && /^[0-9a-f]{6}$/i.test(opts.color)) url.searchParams.set('color', opts.color.toLowerCase());
  if (opts.autoplay != null) url.searchParams.set('autoplay', opts.autoplay ? '1' : '0');
  if (opts.startAt > 5) url.searchParams.set('start', String(Math.floor(opts.startAt)));
  return url.href;
}

/** Message posted to a strm.cx iframe (with a transferred port) once it loads. */
export function strmConnectMessage() {
  return { protocol: STRM_PROTOCOL, type: 'connect' };
}

/** Normalise an incoming strm.cx host-protocol event. Unknown shapes return null. */
export function strmHostEvent(data) {
  if (!data || typeof data !== 'object' || data.protocol !== STRM_PROTOCOL || data.type !== 'event') return null;
  const event = String(data.event || '');
  if (!event.startsWith('strmcx-')) return null;
  return { event, payload: data.payload && typeof data.payload === 'object' ? data.payload : {} };
}

// Separate, documented AniList episode-player endpoints; providers control the streams.
export const EXTRA_PLAYERS = Object.freeze({
  supaplay: { label: 'SupaPlay', base: 'https://supaplay.fun' },
  megavid: { label: 'MegaVid · experimental', base: 'https://megavid.buzz' },
  fouranimo: { label: '4Animo', base: 'https://cdn.4animo.xyz' },
  vidnest_pahe: { label: 'VidNest · Pahe', base: 'https://vidnest.fun' },
  anilink: { label: 'AniLink', base: 'https://anilink.cc' },
  vidnest: { label: 'VidNest · experimental', base: 'https://vidnest.fun' },
  zoko: { label: 'Zokoanime · experimental', base: 'https://zokoanime.video' },
  aniembed: { label: 'AniEmbed · may not work', base: 'https://aniembed.se' },
  nexus: { label: 'Movies Nexus · may not work', base: 'https://www.moviesnexus.fun' },
  shonen: { label: 'Shonen · experimental', base: 'https://shonen.to' },
});
export function extraEmbed(provider, id, episode, audio = 'sub', parentOrigin = '') {
  if (!Object.hasOwn(EXTRA_PLAYERS, provider) || !/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid player, title, episode or audio.');
  const base = EXTRA_PLAYERS[provider].base, title = Number(id);
  if (provider === 'supaplay') return `${base}/stream/ani/${title}/${episode}/${audio}`;
  if (provider === 'fouranimo') return `${base}/embed/ani/${title}/${episode}/${audio}?k=1`;
  if (provider === 'vidnest_pahe') return `${base}/animepahe/${title}/${episode}/${audio}`;
  if (provider === 'anilink') return `${base}/watch/${title}/${episode}?variant=${audio}`;
  if (provider === 'aniembed') return `${base}/e/${title}/${episode}?${new URLSearchParams({ lang: audio })}`;
  if (provider === 'megavid') return `${base}/ani/${title}/${episode}/${audio}`;
  if (provider === 'vidnest') return `${base}/anime/${title}/${episode}/${audio}`;
  if (provider === 'zoko') return `${base}/stream/anilist/${title}/${episode}/${audio}`;
  if (provider === 'shonen') {
    let origin;
    try { origin = new URL(parentOrigin); } catch { throw new Error('A valid embedding origin is required.'); }
    if (origin.origin !== parentOrigin || origin.username || origin.password || !(origin.protocol === 'https:' || (origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)))) throw new Error('A valid embedding origin is required.');
    return `${base}/embed/anilist/${title}/${episode}?${new URLSearchParams({ language: audio, parentOrigin })}`;
  }
  return `${base}/anime/${title}/${episode}/${audio}`;
}

/** Senshi embed mirrors exposed by the separately deployed worker. */
export function senshiWatch(base, mal, episode, audio, signal) {
  if (!Number.isSafeInteger(Number(mal)) || Number(mal) < 1 || !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid title, episode or audio.');
  return json(`${baseUrl(base)}/senshi?${new URLSearchParams({ mal: String(mal), episode: String(episode), audio })}`, signal);
}

/** Client for Neurem's own AnimeGG worker. */
export function animeggSearch(base, query, signal) {
  const q = String(query || '').trim();
  if (q.length < 3 || q.length > 150) throw new Error('Search for 3–150 characters.');
  return json(`${baseUrl(base)}/search?${new URLSearchParams({ q })}`, signal);
}
export function animeggEpisodes(base, slug, signal) {
  if (!/^[a-z\d][a-z\d-]{0,199}$/i.test(slug)) throw new Error('Invalid series.');
  return json(`${baseUrl(base)}/series?${new URLSearchParams({ slug })}`, signal);
}
export function animeggWatch(base, slug, episode, audio, signal) {
  if (!/^[a-z\d][a-z\d-]{0,199}$/i.test(slug) || !Number.isInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) throw new Error('Invalid episode.');
  return json(`${baseUrl(base)}/watch?${new URLSearchParams({ slug, episode: String(episode), audio })}`, signal);
}

/** Client for AnimeHeaven worker routes (adapted from Anivexa-API). */
export function animeheavenSearch(base, query, signal) {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 150) throw new Error('Search for 2–150 characters.');
  return json(`${baseUrl(base)}/animeheaven/search?${new URLSearchParams({ q })}`, signal);
}
export function animeheavenEpisodes(base, seriesId, signal) {
  if (!/^[a-z\d_-]{1,64}$/i.test(String(seriesId || ''))) throw new Error('Invalid AnimeHeaven series.');
  return json(`${baseUrl(base)}/animeheaven/series?${new URLSearchParams({ id: String(seriesId) })}`, signal);
}
export function animeheavenWatch(base, key, signal) {
  if (!/^[a-z\d_-]{1,128}$/i.test(String(key || ''))) throw new Error('Invalid AnimeHeaven episode key.');
  return json(`${baseUrl(base)}/animeheaven/watch?${new URLSearchParams({ key: String(key) })}`, signal);
}

/** Client for AniZone worker routes (adapted from Anivexa-API). */
export function anizoneSearch(base, query, signal) {
  const q = String(query || '').trim();
  if (q.length < 2 || q.length > 150) throw new Error('Search for 2–150 characters.');
  return json(`${baseUrl(base)}/anizone/search?${new URLSearchParams({ q })}`, signal);
}
export function anizoneEpisodes(base, slug, signal) {
  if (!/^[a-z\d][a-z\d-]{0,199}$/i.test(String(slug || ''))) throw new Error('Invalid AniZone series.');
  return json(`${baseUrl(base)}/anizone/series?${new URLSearchParams({ slug: String(slug) })}`, signal);
}
export function anizoneWatch(base, slug, episode, signal) {
  if (!/^[a-z\d][a-z\d-]{0,199}$/i.test(String(slug || '')) || !Number.isInteger(episode) || episode < 1) throw new Error('Invalid AniZone episode.');
  return json(`${baseUrl(base)}/anizone/watch?${new URLSearchParams({ slug: String(slug), episode: String(episode) })}`, signal);
}

/** Extract only the actual player source from AniPub's rendered episode page. */
export async function anipubSource(base, id, episode, audio, signal) {
  const pageUrl = anipubPlayer(base, id, episode, audio);
  let response;
  try { response = await fetch(pageUrl, { signal, credentials: 'omit' }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('AniPub episode could not be read. Check CORS and availability.'); }
  if (!response.ok) throw new Error(`AniPub returned HTTP ${response.status}.`);
  const limit = 2 * 1024 * 1024;
  if (Number(response.headers.get('content-length')) > limit) throw new Error('AniPub episode page is too large.');
  let page = '';
  if (response.body) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) { await reader.cancel(); throw new Error('AniPub episode page is too large.'); }
        page += decoder.decode(value, { stream: true });
      }
      page += decoder.decode();
    } finally { reader.releaseLock(); }
  }
  const document = new DOMParser().parseFromString(page, 'text/html');
  const video = document.querySelector('.video-section .video-container video');
  const frame = document.querySelector('.video-section .video-container > iframe');
  const raw = video?.querySelector('source[src]')?.getAttribute('src') || video?.getAttribute('src') || frame?.getAttribute('src');
  if (!raw) throw new Error('AniPub did not provide a player source for this episode.');
  const url = new URL(raw, pageUrl);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('AniPub returned an invalid or insecure player URL.');
  return { kind: video ? 'video' : 'embed', url: url.href, pageUrl };
}
