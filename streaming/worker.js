// Streaming worker:
//   - AnimeGG & Senshi mirrors (adapted from Kitsune, MIT, commit cd05752f01d3365fdd5a600445703084383f3c78)
//   - AnimeHeaven & AniZone extractors (adapted from Anivexa-API, github.com/walterwhite-69/Anivexa-API)
//   - /instant (MegaPlay) and /4animo enhanced stream + caption + intro/outro resolvers
//   - Signed /media proxy for HLS manifests, keys, segments and byte-range MP4s
// This is a separately deployed Cloudflare Worker, not a GitHub Pages script.
const PROVIDER = 'https://www.animegg.org';
const INSTANT = 'https://megaplay.buzz';
const FOURANIMO = 'https://cdn.4animo.xyz';
const ANIMEHEAVEN = 'https://animeheaven.me';
const ANIZONE = 'https://anizone.to';
const INSTANT_ENC_KEY = 'i?LMTAx0Q6,:}50U';   // AES-256 key, zero-padded
const INSTANT_ENC_IV = "W0;27ToaUpl_P%'c";    // AES-CBC IV
const INSTANT_CDN_SECRET = 'MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s';
const MAX_HTML = 2 * 1024 * 1024;
const MAX_PLAYLIST = 2 * 1024 * 1024;
const TOKEN_LIFETIME = 6 * 3600;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const CORS_METHODS = 'GET, OPTIONS';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function headers(origin) {
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': CORS_METHODS, 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges', 'Vary': 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
}
function json(value, origin, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers(origin), 'Content-Type': 'application/json; charset=utf-8' } });
}
function safeTarget(value) {
  const url = new URL(value);
  const hostname = url.hostname.toLowerCase();
  // Workers must never proxy literal IPs, local names, credentials, or non-standard ports.
  if (url.href.length > 4096 || url.protocol !== 'https:' || url.username || url.password || url.port || hostname.includes(':') || /^[\d.]+$/.test(hostname) || !hostname.includes('.') || /(?:^|\.)(?:localhost|local|internal|home|lan)$/.test(hostname)) throw new Error('Invalid upstream URL');
  return url;
}
async function upstream(url, options = {}) {
  for (let i = 0; i < 5; i++) {
    const target = safeTarget(url);
    const response = await fetch(target.href, { ...options, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, url: target.href };
    const location = response.headers.get('location');
    if (!location) throw new Error('Invalid upstream redirect');
    await response.body?.cancel();
    url = new URL(location, target).href;
  }
  throw new Error('Too many upstream redirects');
}
async function boundedText(response, max) {
  if (Number(response.headers.get('content-length')) > max) throw new Error('Upstream response too large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  let size = 0, chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('Upstream response too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return decoder.decode(bytes);
}
async function html(url, referer = `${PROVIDER}/`, extraHeaders = {}) {
  const { response } = await upstream(url, { headers: { 'Referer': referer, 'Accept': 'text/html', 'User-Agent': USER_AGENT, ...extraHeaders }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
  return boundedText(response, MAX_HTML);
}
function entities(text = '') {
  return text.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
}
const strip = (text = '') => entities(text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
function attr(tag, name) {
  const match = tag.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
  return match ? entities(match[1]) : '';
}
// Inline JS handlers often contain quotes of the other kind, e.g. onclick="gate('abc')".
function handlerAttr(tag, name) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return match ? entities(match[1] ?? match[2] ?? '') : '';
}
function slugValid(value) { return /^[a-z\d][a-z\d-]{0,199}$/i.test(value); }
function episodePathValid(value) { return /^[a-z\d][a-z\d/_-]{0,250}$/i.test(value) && !value.split('/').some((p) => p === '.' || p === '..'); }

export function parseSearch(page) {
  const results = [];
  for (const m of page.matchAll(/<a\b[^>]*class=["'][^"']*\bmse\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = m[0].match(/<a\b[^>]*>/i)?.[0] ?? '';
    const slug = attr(tag, 'href').match(/^\/series\/([^/?#]+)/)?.[1];
    if (!slugValid(slug || '')) continue;
    const title = strip(m[0].match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? slug.replace(/-/g, ' '));
    if (!results.some((r) => r.slug === slug)) results.push({ slug, title });
    if (results.length >= 50) break;
  }
  return results;
}
export function parseSeries(page) {
  const episodes = [];
  const seen = new Set();
  for (const match of page.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const block = match[1];
    if (!/\banm_det_pop\b/.test(block)) continue;
    const tag = block.match(/<a\b[^>]*class=["'][^"']*anm_det_pop[^"']*["'][^>]*>/i)?.[0] ?? '';
    const path = attr(tag, 'href').replace(/#.*$/, '').replace(/^\//, '');
    const label = strip(block.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? '');
    const number = Number((label.match(/(\d+)-(\d+)\s*$/) || label.match(/(\d+)\s*$/))?.[1]);
    if (!number || number > 10000 || !episodePathValid(path)) continue;
    const title = strip(block.match(/<i\b[^>]*class=["'][^"']*anititle[^"']*["'][^>]*>([\s\S]*?)<\/i>/i)?.[1] ?? '') || label;
    if (!seen.has(number)) {
      seen.add(number);
      episodes.push({ number, title, path, sub: /\bbtn-subbed\b/.test(block), dub: /\bbtn-dubbed\b/.test(block) });
    }
    if (episodes.length >= 10000) break;
  }
  return episodes.sort((a, b) => a.number - b.number);
}
export function parseTabs(page, audio) {
  const tabs = [];
  for (const match of page.matchAll(/<a\b[^>]*data-toggle=["']tab["'][^>]*>/gi)) {
    const tag = match[0], id = attr(tag, 'data-id'), version = attr(tag, 'data-version') || 'subbed';
    if (/^[\w-]{1,200}$/.test(id) && (version.startsWith('dub') ? 'dub' : 'sub') === audio) tabs.push({ id, server: attr(tag, 'data-mirror') || 'AnimeGG' });
    if (tabs.length >= 20) break;
  }
  return tabs;
}
export function parseSources(page) {
  const match = page.match(/var\s+videoSources\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  try {
    const raw = match[1].replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":').replace(/:\s*'([^']*)'/g, ': "$1"');
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.slice(0, 30).flatMap((source) => {
      try {
        if (!source || typeof source.file !== 'string' || !source.file) return [];
        const url = safeTarget(new URL(source.file, PROVIDER).href).href;
        return [{ url, quality: String(source.label || 'Auto').slice(0, 100), type: /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : 'mp4' }];
      } catch { return []; }
    });
  } catch { return []; }
}

/* ---------- AnimeHeaven parsers (adapted from Anivexa-API) ---------- */
export function parseHeavenSearch(page) {
  const results = [];
  for (const m of page.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(`<a ${m[1]}>`, 'href');
    if (!/anime\.php\?/i.test(href)) continue;
    const id = href.split('?')[1]?.trim();
    if (!id || !/^[a-z\d_-]{1,64}$/i.test(id)) continue;
    const title = strip(m[2].match(/<[^>]*class=["'][^"']*\bfastname\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)?.[1] ?? '') || attr(m[2].match(/<img\b[^>]*>/i)?.[0] ?? '', 'alt');
    if (title && !results.some((r) => r.id === id)) results.push({ id, title });
    if (results.length >= 40) break;
  }
  return results;
}
export function parseHeavenEpisodes(page) {
  const episodes = [], seen = new Set();
  for (const m of page.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = m[1], inner = m[2], text = strip(inner);
    const combined = [handlerAttr(`<a ${attrs}>`, 'onmouseover'), handlerAttr(`<a ${attrs}>`, 'onclick'), attr(`<a ${attrs}>`, 'href')].join(' ');
    if (!/(?:gate[ha]\s*\(|gate\.php|episode)/i.test(`${combined} ${text}`)) continue;
    const key = combined.match(/gate[ha]\s*\(\s*["']([^"']+)["']/i)?.[1] || combined.match(/gate[ha]\s*\(\s*([^,)\s]+)/i)?.[1] || attr(`<a ${attrs}>`, 'href').match(/[?&](?:key|id)=([^&#]+)/i)?.[1];
    const watch2 = inner.match(/<[^>]*class=["'][^"']*\bwatch2\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)?.[1];
    const rawNum = (watch2 ? strip(watch2) : '') || text.match(/episode\s*(\d+)/i)?.[1] || text.match(/^(\d+)$/)?.[1] || '';
    const number = Number(rawNum);
    if (!key || !/^[a-z\d_-]{1,128}$/i.test(key) || !Number.isInteger(number) || number < 1 || seen.has(number)) continue;
    seen.add(number);
    episodes.push({ number, title: `Episode ${number}`, key });
  }
  return episodes.sort((a, b) => a.number - b.number);
}
export function parseHeavenSources(page) {
  const sources = [];
  for (const video of page.matchAll(/<video\b[\s\S]*?<\/video>/gi)) {
    for (const srcTag of video[0].matchAll(/<source\b[^>]*>/gi)) {
      let src = attr(srcTag[0], 'src').trim();
      if (src.startsWith('//')) src = `https:${src}`;
      try { sources.push(safeTarget(src).href); } catch { /* ignore invalid */ }
    }
  }
  return [...new Set(sources)].sort((a, b) => Number(/\.mp4(?:$|\?)/i.test(b)) - Number(/\.mp4(?:$|\?)/i.test(a)));
}

/* ---------- AniZone parsers (adapted from Anivexa-API) ---------- */
function decodeJsonArg(raw) {
  if (!raw) return null;
  const marker = '\x01U\x01';
  let value = String(raw).replace(/\\\\u([0-9a-fA-F]{4})/g, `${marker}$1`);
  value = value.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  value = value.replace(/\x01U\x01([0-9a-fA-F]{4})/g, '\\u$1');
  try { return JSON.parse(value); } catch { return null; }
}
export function parseAnizoneSearch(page) {
  const raw = String(page).match(/items\s*:\s*JSON\.parse\('((?:[^'\\]|\\.)*)'\)/i)?.[1];
  const items = decodeJsonArg(raw);
  if (!Array.isArray(items)) return [];
  return items.filter((it) => slugValid(String(it?.slug || ''))).slice(0, 40).map((it) => ({
    slug: String(it.slug),
    title: String(it.title_list?.['1'] || it.title_list?.['5'] || it.main_title || it.slug),
    episodeCount: Number(it.episode_count) || 0,
  }));
}
export function parseAnizonePlayer(page) {
  const raw = String(page).match(/vidstackPlayer\s*\(\s*JSON\.parse\('((?:[^'\\]|\\.)*)'\)\s*\)/i)?.[1];
  const player = decodeJsonArg(raw);
  if (!player?.src) return null;
  const url = safeTarget(String(player.src).replace(/\\+\//g, '/')).href;
  const tracks = (Array.isArray(player.subtitles) ? player.subtitles : []).flatMap((sub) => {
    try {
      const f = safeTarget(String(sub?.file || '').replace(/\\+\//g, '/')).href;
      return [{ file: f, label: String(sub.title || sub.language || 'Subtitles').slice(0, 60), default: Boolean(sub.default) }];
    } catch { return []; }
  });
  return { url, tracks };
}

function base64url(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function decode64(text) {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
async function key(secret) { return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
function refValid(value) {
  return typeof value === 'string' && value.length <= 200 && /^https:\/\/[a-z0-9.-]+(?::\d+)?\/$/i.test(value);
}
async function signUrl(url, secret, ref = '') {
  safeTarget(url);
  const payload = base64url(encoder.encode(JSON.stringify({ url, exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME, ...(refValid(ref) ? { ref } : {}) })));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(payload)));
  return `${payload}.${base64url(signature)}`;
}
async function verifyUrl(token, secret) {
  if (!token || token.length > 8192) throw new Error('Invalid stream token');
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[\w-]+$/.test(parts[0]) || !/^[\w-]+$/.test(parts[1])) throw new Error('Invalid stream token');
  if (!await crypto.subtle.verify('HMAC', await key(secret), decode64(parts[1]), encoder.encode(parts[0]))) throw new Error('Invalid stream token');
  const payload = JSON.parse(decoder.decode(decode64(parts[0])));
  if (!Number.isInteger(payload.exp) || payload.exp < Math.floor(Date.now() / 1000)) throw new Error('Stream token expired');
  return { url: safeTarget(payload.url).href, ref: refValid(payload.ref) ? payload.ref : `${PROVIDER}/` };
}
async function mediaUrl(url, secret, origin, ref = '') {
  return `${origin}/media?token=${encodeURIComponent(await signUrl(url, secret, ref))}`;
}
async function instantSignFresh(href) {
  if (/[?&]token=/.test(href)) return href;
  const match = href.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!match) return href;
  const pathKey = `${match[1].toLowerCase()}/${match[2].toLowerCase()}`;
  const payload = `${Math.floor(Date.now() / 1000) + 90}|${pathKey}`;
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(INSTANT_CDN_SECRET), encoder.encode(payload)));
  const url = new URL(href);
  url.searchParams.set('token', `${base64url(encoder.encode(payload))}.${base64url(signature)}`);
  return url.href;
}
async function instantDecrypt(enc) {
  try {
    const encrypted = decode64(String(enc));
    if (!encrypted.length || encrypted.length % 16 !== 0) return null;
    const rawKey = new Uint8Array(32);
    rawKey.set(encoder.encode(INSTANT_ENC_KEY));
    const k = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-CBC' }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: encoder.encode(INSTANT_ENC_IV) }, k, encrypted);
    const data = JSON.parse(decoder.decode(plain));
    return typeof data?.file === 'string' ? data.file : null;
  } catch { return null; }
}
async function rewritePlaylist(text, base, secret, origin, ref = '') {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const matches = [...lines[i].matchAll(/URI="([^"]+)"/g)];
      for (const match of matches) lines[i] = lines[i].replace(match[0], `URI="${await mediaUrl(new URL(match[1], base).href, secret, origin, ref)}"`);
    } else lines[i] = await mediaUrl(new URL(line, base).href, secret, origin, ref);
  }
  return lines.join('\n');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((v) => v.trim()).filter(Boolean);
    if (!allowed.includes(origin)) return new Response('Origin not allowed', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, origin, 405);
    if (typeof env.TOKEN_SECRET !== 'string' || env.TOKEN_SECRET.length < 32) return json({ error: 'Worker TOKEN_SECRET must be configured (at least 32 characters)' }, origin, 503);
    const url = new URL(request.url);
    try {
      // Senshi episode embeds are keyed by MAL ID. Return only validated public HTTPS URLs.
      if (url.pathname === '/senshi') {
        const mal = Number(url.searchParams.get('mal')), episode = Number(url.searchParams.get('episode')), audio = url.searchParams.get('audio');
        if (!Number.isSafeInteger(mal) || mal < 1 || !Number.isSafeInteger(episode) || episode < 1 || episode > 10000 || !['sub', 'dub'].includes(audio)) return json({ error: 'Invalid title, episode or audio' }, origin, 400);
        const { response } = await upstream(`https://senshi.to/episode-embeds/${mal}/${episode}`, { headers: { Referer: 'https://senshi.to/', Accept: 'application/json', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(`Senshi returned HTTP ${response.status}`);
        const data = JSON.parse(await boundedText(response, MAX_HTML));
        const streams = [], seen = new Set();
        for (const entry of Array.isArray(data) ? data.slice(0, 50) : []) {
          if ((String(entry.status || '').toLowerCase() === 'dub' ? 'dub' : 'sub') !== audio) continue;
          for (const [name, value] of [['Senshi', entry.url], ['StreamNin', entry.server2], ['FileMoon', entry.serverFM]]) {
            try {
              const target = safeTarget(value).href;
              if (seen.has(target)) continue;
              seen.add(target);
              streams.push({ server: name, url: target, type: /\.m3u8(?:[?#]|$)/i.test(target) ? 'hls' : /\.(?:mp4|webm)(?:[?#]|$)/i.test(target) ? 'video' : 'embed' });
            } catch { /* ignore invalid upstream links */ }
          }
        }
        return json({ streams }, origin);
      }
      if (url.pathname === '/search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 3 || q.length > 150) return json({ error: 'Search must contain 3–150 characters' }, origin, 400);
        return json({ results: parseSearch(await html(`${PROVIDER}/search/?q=${encodeURIComponent(q)}`)) }, origin);
      }
      if (url.pathname === '/series' || url.pathname === '/watch') {
        const slug = url.searchParams.get('slug') || '';
        if (!slugValid(slug)) return json({ error: 'Invalid series' }, origin, 400);
        const episodes = parseSeries(await html(`${PROVIDER}/series/${slug}`));
        if (url.pathname === '/series') return json({ episodes: episodes.map(({ path, ...ep }) => ep) }, origin);
        const number = Number(url.searchParams.get('episode')), audio = url.searchParams.get('audio');
        if (!Number.isInteger(number) || number < 1 || number > 10000 || !['sub', 'dub'].includes(audio)) return json({ error: 'Invalid episode or audio' }, origin, 400);
        const ep = episodes.find((e) => e.number === number && e[audio]);
        if (!ep) return json({ error: 'Episode not found for this audio' }, origin, 404);
        const tabs = parseTabs(await html(`${PROVIDER}/${ep.path}`), audio);
        const resolved = await Promise.allSettled(tabs.map(async (tab) => {
          const sources = parseSources(await html(`${PROVIDER}/embed/${tab.id}`));
          return Promise.all(sources.map(async (s) => ({ ...s, url: await mediaUrl(s.url, env.TOKEN_SECRET, url.origin), server: tab.server })));
        }));
        const streams = resolved.flatMap((r) => r.status === 'fulfilled' ? r.value : []);
        return json({ streams }, origin);
      }
      // AnimeHeaven extractor (adapted from Anivexa-API)
      if (url.pathname === '/animeheaven/search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 2 || q.length > 150) return json({ error: 'Search must contain 2–150 characters' }, origin, 400);
        const page = await html(`${ANIMEHEAVEN}/fastsearch.php?xhr=1&s=${encodeURIComponent(q)}`, `${ANIMEHEAVEN}/`);
        return json({ results: parseHeavenSearch(page) }, origin);
      }
      if (url.pathname === '/animeheaven/series') {
        const id = url.searchParams.get('id') || '';
        if (!/^[a-z\d_-]{1,64}$/i.test(id)) return json({ error: 'Invalid AnimeHeaven series' }, origin, 400);
        const page = await html(`${ANIMEHEAVEN}/anime.php?${encodeURIComponent(id)}`, `${ANIMEHEAVEN}/`);
        return json({ episodes: parseHeavenEpisodes(page) }, origin);
      }
      if (url.pathname === '/animeheaven/watch') {
        const epKey = url.searchParams.get('key') || '';
        if (!/^[a-z\d_-]{1,128}$/i.test(epKey)) return json({ error: 'Invalid AnimeHeaven episode key' }, origin, 400);
        const page = await html(`${ANIMEHEAVEN}/gate.php`, `${ANIMEHEAVEN}/`, { Cookie: `key=${epKey}` });
        const raw = parseHeavenSources(page);
        const streams = await Promise.all(raw.map(async (src) => ({ url: await mediaUrl(src, env.TOKEN_SECRET, url.origin, `${ANIMEHEAVEN}/`), type: /\.m3u8(?:[?#]|$)/i.test(src) ? 'hls' : 'mp4', server: 'AnimeHeaven' })));
        return json({ streams }, origin);
      }
      // AniZone extractor (adapted from Anivexa-API)
      if (url.pathname === '/anizone/search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 2 || q.length > 150) return json({ error: 'Search must contain 2–150 characters' }, origin, 400);
        const page = await html(`${ANIZONE}/anime?search=${encodeURIComponent(q)}`, `${ANIZONE}/`);
        return json({ results: parseAnizoneSearch(page) }, origin);
      }
      if (url.pathname === '/anizone/series') {
        const slug = url.searchParams.get('slug') || '';
        if (!slugValid(slug)) return json({ error: 'Invalid AniZone series' }, origin, 400);
        const page = await html(`${ANIZONE}/anime/${slug}`, `${ANIZONE}/`);
        const items = decodeJsonArg(String(page).match(/items\s*:\s*JSON\.parse\('((?:[^'\\]|\\.)*)'\)/i)?.[1]) || [];
        const episodes = (Array.isArray(items) ? items : []).map((it) => ({ number: Number(it?.slug) || 0, title: String(it?.title_list?.['1'] || `Episode ${it?.slug || ''}`) })).filter((e) => e.number > 0);
        return json({ episodes }, origin);
      }
      if (url.pathname === '/anizone/watch') {
        const slug = url.searchParams.get('slug') || '', ep = Number(url.searchParams.get('episode'));
        if (!slugValid(slug) || !Number.isInteger(ep) || ep < 1 || ep > 10000) return json({ error: 'Invalid AniZone episode' }, origin, 400);
        const parsed = parseAnizonePlayer(await html(`${ANIZONE}/anime/${slug}/${ep}`, `${ANIZONE}/anime/${slug}`));
        if (!parsed) return json({ error: 'No AniZone stream found for this episode' }, origin, 404);
        const tracks = await Promise.all(parsed.tracks.slice(0, 12).map(async (t) => ({ file: await mediaUrl(t.file, env.TOKEN_SECRET, url.origin, `${ANIZONE}/`), label: t.label, default: t.default })));
        return json({ streams: [{ url: await mediaUrl(parsed.url, env.TOKEN_SECRET, url.origin, `${ANIZONE}/`), type: 'hls', server: 'AniZone', tracks }] }, origin);
      }
      // Enhanced 4Animo play: raw HLS + multi-track captions + intro/outro markers
      if (url.pathname === '/4animo') {
        const anilist = Number(url.searchParams.get('anilist')), episode = Number(url.searchParams.get('episode')), audio = url.searchParams.get('audio');
        if (!Number.isSafeInteger(anilist) || anilist < 1 || !Number.isSafeInteger(episode) || episode < 1 || episode > 10000 || !['sub', 'dub'].includes(audio)) return json({ error: 'Invalid title, episode or audio' }, origin, 400);
        const pageUrl = `${FOURANIMO}/embed/ani/${anilist}/${episode}/${audio}?k=1`;
        const page = await html(pageUrl, `${FOURANIMO}/`);
        const srcPath = page.match(/sourcesUrl\s*=\s*["']([^"']+)["']/)?.[1];
        if (!srcPath) return json({ error: '4Animo source path not found' }, origin, 502);
        const target = new URL(srcPath, FOURANIMO);
        if (target.origin !== FOURANIMO) return json({ error: 'Invalid 4Animo source host' }, origin, 502);
        const { response: srcRes } = await upstream(target.href, { headers: { Referer: pageUrl, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
        if (!srcRes.ok) return json({ error: `4Animo returned HTTP ${srcRes.status}` }, origin, 502);
        const data = JSON.parse(await boundedText(srcRes, MAX_HTML));
        const rawFile = Array.isArray(data?.sources) ? data.sources[0]?.file : data?.sources?.file;
        if (typeof rawFile !== 'string' || !rawFile) return json({ error: 'No 4Animo stream source found' }, origin, 502);
        const resolvedFile = safeTarget(new URL(rawFile, FOURANIMO).href).href;
        const tracks = [];
        for (const t of Array.isArray(data?.tracks) ? data.tracks.slice(0, 12) : []) {
          if (!t?.file) continue;
          try {
            const trackUrl = safeTarget(new URL(t.file, FOURANIMO).href).href;
            tracks.push({ file: await mediaUrl(trackUrl, env.TOKEN_SECRET, url.origin, `${FOURANIMO}/`), label: String(t.label || 'Subtitles').slice(0, 80), default: t.default === true });
          } catch { /* skip invalid */ }
        }
        const marker = (v) => (Number.isFinite(Number(v?.start)) && Number.isFinite(Number(v?.end)) && Number(v.end) > Number(v.start) && Number(v.start) >= 0 ? { start: Number(v.start), end: Number(v.end) } : null);
        return json({ url: await mediaUrl(resolvedFile, env.TOKEN_SECRET, url.origin, `${FOURANIMO}/`), tracks, intro: marker(data?.intro), outro: marker(data?.outro) }, origin);
      }
      // Enhanced Instant play: raw stream + caption tracks + intro/outro markers.
      if (url.pathname === '/instant') {
        const anilist = Number(url.searchParams.get('anilist')), episode = Number(url.searchParams.get('episode')), audio = url.searchParams.get('audio');
        const server = url.searchParams.get('s') || '';
        if (!Number.isSafeInteger(anilist) || anilist < 1 || !Number.isSafeInteger(episode) || episode < 1 || episode > 10000 || !['sub', 'dub'].includes(audio)) return json({ error: 'Invalid title, episode or audio' }, origin, 400);
        if (server && !/^[1-9]$/.test(server)) return json({ error: 'Invalid server' }, origin, 400);
        const pageUrl = `${INSTANT}/stream/ani/${anilist}/${episode}/${audio}`;
        const { response: pageRes } = await upstream(pageUrl, { headers: { Referer: `${INSTANT}/`, Accept: 'text/html', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
        if (!pageRes.ok) return json({ error: `Provider returned HTTP ${pageRes.status}` }, origin, 502);
        const page = await boundedText(pageRes, MAX_HTML);
        const mediaId = (page.match(/class=["'][^"']*\bfix-area\b[^"']*["'][^>]*\bdata-id=["']([\w-]+)["']/i)
          || page.match(/File\s+(\d+)/i)
          || page.match(/\bdata-id=["']([\w-]+)["']/i))?.[1];
        if (!mediaId) return json({ error: 'Episode page did not expose a source id' }, origin, 502);
        const q = new URLSearchParams({ id: mediaId });
        if (server) q.set('s', server);
        const { response: srcRes } = await upstream(`${INSTANT}/stream/getSources?${q}`, { headers: { Referer: pageUrl, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
        if (!srcRes.ok) return json({ error: `Provider returned HTTP ${srcRes.status}` }, origin, 502);
        const data = JSON.parse(await boundedText(srcRes, MAX_HTML));
        const raw = typeof data?.sources === 'string' ? data.sources : data?.sources?.file;
        const file = raw || await instantDecrypt(data?.enc);
        if (typeof file !== 'string' || !/^https:\/\//.test(file)) return json({ error: 'No stream source for this episode' }, origin, 502);
        const source = safeTarget(file).href;
        const tracks = [];
        for (const track of Array.isArray(data?.tracks) ? data.tracks.slice(0, 12) : []) {
          if (!track || typeof track.file !== 'string' || !/^https:\/\//.test(track.file)) continue;
          try {
            tracks.push({ file: await mediaUrl(safeTarget(track.file).href, env.TOKEN_SECRET, url.origin, `${INSTANT}/`), label: String(track.label || 'Subtitles').slice(0, 80), default: track.default === true });
          } catch { /* skip invalid track URLs */ }
        }
        const marker = (v) => (Number.isFinite(Number(v?.start)) && Number.isFinite(Number(v?.end)) && Number(v.end) > Number(v.start) && Number(v.start) >= 0 ? { start: Number(v.start), end: Number(v.end) } : null);
        return json({
          url: await mediaUrl(source, env.TOKEN_SECRET, url.origin, `${INSTANT}/`),
          tracks,
          intro: marker(data?.intro),
          outro: marker(data?.outro),
        }, origin);
      }
      if (url.pathname === '/media') {
        const target = await verifyUrl(url.searchParams.get('token'), env.TOKEN_SECRET);
        const requestHeaders = { Referer: target.ref, Accept: '*/*' };
        const range = request.headers.get('Range');
        if (range && /^bytes=\d*-\d*$/.test(range)) requestHeaders.Range = range;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30000);
        let fetched;
        try { fetched = await upstream(await instantSignFresh(target.url), { headers: requestHeaders, signal: controller.signal }); }
        finally { clearTimeout(timeout); }
        const { response, url: finalUrl } = fetched;
        if (!response.ok && response.status !== 206) return json({ error: `Video host returned HTTP ${response.status}` }, origin, 502);
        const type = response.headers.get('content-type') || 'application/octet-stream';
        const playlist = /\.m3u8(?:[?#]|$)/i.test(finalUrl) || /(?:mpegurl)/i.test(type);
        if (playlist) {
          const text = await boundedText(response, MAX_PLAYLIST);
          if (!text.trimStart().startsWith('#EXTM3U')) throw new Error('Invalid HLS playlist');
          return new Response(await rewritePlaylist(text, finalUrl, env.TOKEN_SECRET, url.origin, target.ref), { headers: { ...headers(origin), 'Content-Type': 'application/vnd.apple.mpegurl' } });
        }
        const out = headers(origin);
        for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (response.headers.has(name)) out[name] = response.headers.get(name);
        return new Response(response.body, { status: response.status, headers: out });
      }
      return json({ error: 'Not found' }, origin, 404);
    } catch (error) { return json({ error: error.message || 'Provider error' }, origin, 502); }
  },
};
