// Client for HiAnime-API / Aniwatch-API deployments (github.com/ryanwtf7/hianime-api).
// Requires a separately hosted CORS-enabled instance configured in js/config.js.

import { baseUrl } from './community.js';
import { publicMediaUrl } from './kitsune.js';

async function getJson(url, signal) {
  let res;
  try { res = await fetch(url, { signal, credentials: 'omit' }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('HiAnime API unavailable. Check its HTTPS URL and CORS settings.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.success === false) throw new Error(data?.message || `HiAnime API returned HTTP ${res.status}.`);
  return data?.data || data;
}

export async function hianimeSearch(base, query, signal) {
  const q = String(query || '').trim();
  if (q.length < 2) throw new Error('Enter at least 2 characters.');
  const data = await getJson(`${baseUrl(base)}/api/v2/hianime/search?q=${encodeURIComponent(q)}`, signal);
  const list = Array.isArray(data?.animes) ? data.animes : [];
  return list.filter((a) => a?.id && a?.name).slice(0, 30).map((a) => ({
    id: String(a.id),
    name: String(a.name),
    poster: publicMediaUrl(a.poster || ''),
    episodes: a.episodes || {},
  }));
}

export async function hianimeEpisodes(base, animeId, signal) {
  const id = String(animeId || '').trim();
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('Invalid anime ID.');
  const data = await getJson(`${baseUrl(base)}/api/v2/hianime/anime/${encodeURIComponent(id)}/episodes`, signal);
  const list = Array.isArray(data?.episodes) ? data.episodes : [];
  return list.filter((e) => e?.episodeId && Number.isFinite(Number(e.number))).map((e) => ({
    number: Number(e.number),
    title: String(e.title || `Episode ${e.number}`),
    episodeId: String(e.episodeId),
    isFiller: !!e.isFiller,
  }));
}

export async function hianimeServers(base, episodeId, signal) {
  const id = String(episodeId || '').trim();
  if (!id) throw new Error('Invalid episode ID.');
  const data = await getJson(`${baseUrl(base)}/api/v2/hianime/episode/servers?animeEpisodeId=${encodeURIComponent(id)}`, signal);
  return {
    sub: Array.isArray(data?.sub) ? data.sub.map((s) => String(s.serverName || '')).filter(Boolean) : [],
    dub: Array.isArray(data?.dub) ? data.dub.map((s) => String(s.serverName || '')).filter(Boolean) : [],
  };
}

export async function hianimeSources(base, episodeId, server = 'hd-1', category = 'sub', signal) {
  const id = String(episodeId || '').trim();
  if (!id || !['sub', 'dub', 'raw'].includes(category)) throw new Error('Invalid HiAnime episode parameters.');
  const q = new URLSearchParams({ animeEpisodeId: id, server: String(server || 'hd-1'), category });
  const data = await getJson(`${baseUrl(base)}/api/v2/hianime/episode/sources?${q}`, signal);
  const sources = (Array.isArray(data?.sources) ? data.sources : [])
    .map((s) => ({ url: publicMediaUrl(s?.url), type: s?.isM3U8 || /\.m3u8(?:[?#]|$)/i.test(s?.url || '') ? 'hls' : 'video' }))
    .filter((s) => s.url);
  const tracks = (Array.isArray(data?.tracks) ? data.tracks : [])
    .filter((t) => t?.kind !== 'thumbnails' && publicMediaUrl(t?.file || t?.url))
    .map((t) => ({
      url: publicMediaUrl(t.file || t.url),
      label: String(t.label || t.lang || 'Subtitles'),
      lang: String(t.lang || 'en').slice(0, 2).toLowerCase(),
      default: !!t.default || /english/i.test(String(t.label || '')),
    }));
  const marker = (v) => (Number.isFinite(Number(v?.start)) && Number.isFinite(Number(v?.end)) && Number(v.end) > Number(v.start) ? { start: Math.max(0, Number(v.start)), end: Number(v.end) } : null);
  return {
    sources,
    tracks,
    intro: marker(data?.intro),
    outro: marker(data?.outro),
    referer: publicMediaUrl(data?.headers?.Referer || data?.headers?.referer || ''),
  };
}
