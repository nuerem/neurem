// Clients for Kitsune-compatible and Anivexa-API (github.com/walterwhite-69/Anivexa-API) deployments.
// No upstream website is embedded.
import { baseUrl } from './community.js';

export const KITSUNE_PROVIDERS = Object.freeze(['mkissa', 'reanime', 'anikoto', 'animegg', 'animenosub', 'anizone', 'aniwaves', 'senshi', 'kaa', 'animedunya', 'animeonsen', 'anipm']);
export const ANIVEXA_PROVIDERS = Object.freeze([
  'anihq', 'pahenime', 'animesalt', 'animeheaven', 'mmani',
  'reanime', 'anikoto', 'animegg', 'animenosub', 'anizone', 'kaa', 'animedunya', 'animeonsen', 'anipm',
]);
const ALL_PROVIDERS = Object.freeze([...new Set([...KITSUNE_PROVIDERS, ...ANIVEXA_PROVIDERS])]);
const validId = (v) => /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)) && Number(v) > 0;
const validEpisode = (v) => Number.isSafeInteger(v) && v > 0 && v <= 10000;
const validAudio = (v) => v === 'sub' || v === 'dub';

// Only accept public-looking HTTPS destinations; the backend must also enforce egress controls.
export function publicMediaUrl(value) {
  try {
    const u = new URL(value), host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || u.port || host.includes(':') || /^[\d.]+$/.test(host) || !host.includes('.') || /(?:^|\.)(?:localhost|local|internal|home|lan)$/.test(host)) return '';
    return u.href;
  } catch { return ''; }
}
async function getJson(url, signal) {
  let response;
  try { response = await fetch(url, { signal, credentials: 'omit' }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Provider API unavailable. Check its HTTPS URL, CORS and deployment.'); }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) {
    if (data?.code === 'NEED_CAPTCHA' || /\bcaptcha\b/i.test(String(data?.error || ''))) throw new Error('MKissa requires a security check. Complete it with the provider and try again, or use another source.');
    throw new Error(typeof data?.error === 'string' ? data.error.slice(0, 200) : `Provider API returned HTTP ${response.status}.`);
  }
  if (!data || typeof data !== 'object') throw new Error('Invalid provider API response.');
  return data;
}
export function kitsuneEpisodes(base, id, signal, provider = '') {
  if (!validId(id) || (provider && !ALL_PROVIDERS.includes(provider))) throw new Error('Invalid anime ID or provider.');
  const path = provider ? `episodes/${provider}/${Number(id)}?map=false` : `episodes/${Number(id)}`;
  return getJson(`${baseUrl(base)}/${path}`, signal);
}
export function kitsuneChoices(data, id, episode, audio) {
  if (!validId(id) || !validEpisode(episode) || !validAudio(audio)) throw new Error('Invalid title, episode or audio.');
  const providers = data?.providers || {};
  return ALL_PROVIDERS.flatMap((name) => {
    const entries = providers[name]?.episodes?.[audio];
    if (!Array.isArray(entries)) return [];
    const expected = `watch/${name}/${Number(id)}/${audio}/${name}-${episode}`;
    const entry = entries.find((item) => Number(item?.number) === episode && String(item?.id || '').replace(/^\//, '') === expected);
    return entry ? [{ name, path: expected }] : [];
  });
}
export function kitsuneWatch(base, path, signal) {
  const match = String(path).match(/^watch\/([a-z]+)\/(\d+)\/(sub|dub)\/([a-z]+)-(\d+)$/);
  if (!match || !ALL_PROVIDERS.includes(match[1]) || match[1] !== match[4] || !validId(match[2]) || !validEpisode(Number(match[5]))) throw new Error('Invalid provider episode.');
  return getJson(`${baseUrl(base)}/${path}`, signal);
}
function normalizeSubtitles(tracks) {
  const seen = new Set();
  return tracks.flatMap((track) => {
    const url = publicMediaUrl(track?.url || track?.file || '');
    if (!url || !/\.(?:vtt|srt)(?:[?#]|$)/i.test(url) || seen.has(url)) return [];
    seen.add(url);
    const label = String(track?.label || track?.language || track?.srclang || track?.lang || 'Subtitles').slice(0, 60);
    const lang = String(track?.srclang || track?.lang || (/english/i.test(label) ? 'en' : label.slice(0, 2))).toLowerCase();
    return [{ url, label, lang, default: track?.default === true || /^(en|eng|english)\b/i.test(label) }];
  });
}
export function kitsuneStreams(data) {
  // MKissa uses `sources` with extractedUrl/extractedType; Anivexa/Kitsune use `streams` + optional `downloads`.
  const rawStreams = Array.isArray(data?.streams) ? data.streams : [];
  const rawSources = Array.isArray(data?.sources) ? data.sources : [];
  const candidates = [
    ...rawStreams,
    ...rawSources.flatMap((s) => [
      ...(s?.extractedUrl && !(String(s.type).toLowerCase() === 'player' && s.extractedType === 'direct' && s.extractedUrl === s.url) ? [{ ...s, url: s.extractedUrl, type: s.extractedType, server: s.name }] : []),
      ...(['player', 'embed', 'iframe'].includes(String(s?.type || '').toLowerCase()) ? [{ ...s, type: 'embed', server: s.name }] : []),
    ]),
  ].slice(0, 100);
  const seen = new Set();
  return candidates.flatMap((s) => {
    const url = publicMediaUrl(s?.url);
    if (!url) return [];
    const type = String(s.type || '').toLowerCase();
    const format = type === 'embed' ? 'embed' : type === 'hls' || type === 'm3u8' || /\.m3u8(?:[?#]|$)/i.test(url) ? 'hls' : type === 'mp4' || type === 'video' || type === 'direct' || /\.(mp4|webm)(?:[?#]|$)/i.test(url) ? 'video' : '';
    if (format === 'embed' && /(^|\.)mkissa\.to$/i.test(new URL(url).hostname)) return [];
    if (!format || seen.has(`${format}:${url}`)) return [];
    seen.add(`${format}:${url}`);
    const referer = publicMediaUrl(s.referer || s.headers?.Referer || s.headers?.referer || data.headers?.Referer || data.headers?.referer || '');
    const playlistKey = typeof (s.playlist_key || s.key) === 'string' ? (s.playlist_key || s.key).slice(0, 2048) : '';
    const tracks = normalizeSubtitles([...(Array.isArray(s.subtitles) ? s.subtitles : []), ...(Array.isArray(data.subtitles) ? data.subtitles : [])]);
    const english = tracks.find((t) => /^(en|eng|english)\b/i.test(t.label) || t.lang === 'en') || tracks[0];
    const subtitle = english?.url || '';
    const download = publicMediaUrl(s.download || '');
    return [{ url, format, referer, playlistKey, subtitle, subtitles: tracks, download, server: String(s.server || s.name || 'Mirror').slice(0, 100), quality: String(s.quality || 'Auto').slice(0, 40) }];
  });
}
// Compatible upstream proxy supports playlist rewriting and referer. Do not forward arbitrary headers.
export function kitsuneProxy(base, stream) {
  const target = publicMediaUrl(stream.url);
  if (!target) throw new Error('Invalid stream URL.');
  const params = new URLSearchParams({ url: target });
  if (stream.referer) {
    const referer = publicMediaUrl(stream.referer);
    if (referer) params.set('referer', referer);
  }
  if (stream.playlistKey) params.set('playlist_key', stream.playlistKey);
  return `${baseUrl(base)}/proxy?${params}`;
}

/** Anivexa-API helpers (same contract, supports 14 providers & direct non-proxied MP4/HLS when open). */
export function anivexaEpisodes(base, id, signal, provider = '') {
  if (!validId(id) || (provider && !ANIVEXA_PROVIDERS.includes(provider))) throw new Error('Invalid anime ID or Anivexa provider.');
  const path = provider ? `episodes/${provider}/${Number(id)}` : `episodes/${Number(id)}`;
  return getJson(`${baseUrl(base)}/${path}`, signal);
}
export function anivexaWatch(base, path, signal) {
  return kitsuneWatch(base, path, signal);
}
export const anivexaChoices = kitsuneChoices;
export const anivexaStreams = kitsuneStreams;
