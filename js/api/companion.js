// Companion open-source APIs that work directly from GitHub Pages (CORS *):
//   - AniZip (api.ani.zip / Fribb/anime-lists): episode titles, screencaps, synopses & cross-IDs
//   - AniSkip (api.aniskip.com / lexesjan/aniskip): community OP/ED skip timestamps
//   - trace.moe (api.trace.moe / soruly/trace.moe): screenshot-to-anime scene search

import { cached, MIN, HOUR } from '../cache.js';
import { safeUrl } from '../util.js';

const ANIZIP_BASE = 'https://api.ani.zip';
const ANISKIP_BASE = 'https://api.aniskip.com/v2';
const TRACEMOE_BASE = 'https://api.trace.moe';

/** Fetch episode metadata (titles, thumbnails, overviews) and cross-ID mappings for an AniList ID. */
export async function anizipMappings(anilistId, signal) {
  const id = Number(anilistId);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  try {
    const raw = await cached(`az:${id}`, 30 * MIN, async () => {
      const res = await fetch(`${ANIZIP_BASE}/mappings?anilist_id=${id}`, {
        signal: signal || AbortSignal.timeout?.(6000),
        credentials: 'omit',
      });
      if (!res.ok) throw new Error(`AniZip HTTP ${res.status}`);
      return res.json();
    });
    const episodes = new Map();
    if (raw?.episodes && typeof raw.episodes === 'object') {
      for (const [k, ep] of Object.entries(raw.episodes)) {
        const num = Number(ep?.episodeNumber || ep?.episode || k);
        if (!Number.isInteger(num) || num < 1) continue;
        const title = ep?.title?.en || ep?.title?.['x-jat'] || ep?.title?.ja || '';
        const image = safeUrl(ep?.image || '');
        const overview = typeof ep?.overview === 'string' ? ep.overview.trim() : typeof ep?.summary === 'string' ? ep.summary.replace(/\s*Source:.*$/i, '').trim() : '';
        episodes.set(num, {
          ep: num,
          name: title,
          thumbnail: image,
          overview,
          airDate: ep?.airDate || ep?.airdate || '',
          runtime: Number(ep?.runtime || ep?.length) || 0,
          rating: ep?.rating ? String(ep.rating) : '',
        });
      }
    }
    const m = raw?.mappings || {};
    return {
      mappings: {
        malId: Number(m.mal_id) || null,
        kitsuId: Number(m.kitsu_id) || null,
        anidbId: Number(m.anidb_id) || null,
        tmdbId: m.themoviedb_id ? String(m.themoviedb_id) : null,
        imdbId: m.imdb_id ? String(m.imdb_id) : null,
      },
      episodes,
    };
  } catch {
    return null;
  }
}

/** Fetch community-sourced opening and ending timestamps from AniSkip by MAL ID. */
export async function aniskipTimes(malId, episode, signal) {
  const mal = Number(malId), ep = Number(episode);
  if (!Number.isSafeInteger(mal) || mal < 1 || !Number.isSafeInteger(ep) || ep < 1) return { op: null, ed: null };
  try {
    return await cached(`askip:${mal}:${ep}`, 2 * HOUR, async () => {
      const q = new URLSearchParams();
      for (const t of ['op', 'mixed-op', 'ed', 'mixed-ed']) q.append('types[]', t);
      q.set('episodeLength', '0');
      const res = await fetch(`${ANISKIP_BASE}/skip-times/${mal}/${ep}?${q}`, {
        signal: signal || AbortSignal.timeout?.(5000),
        credentials: 'omit',
      });
      if (!res.ok) return { op: null, ed: null };
      const data = await res.json();
      const rows = Array.isArray(data?.results) ? data.results : [];
      const pick = (types) => {
        const hit = rows.find((r) => types.includes(r?.skipType) && Number.isFinite(Number(r?.interval?.startTime)) && Number.isFinite(Number(r?.interval?.endTime)));
        if (!hit) return null;
        const start = Math.max(0, Number(hit.interval.startTime));
        const end = Number(hit.interval.endTime);
        return end > start + 5 ? { start, end } : null;
      };
      return {
        op: pick(['op', 'mixed-op']),
        ed: pick(['ed', 'mixed-ed']),
      };
    });
  } catch {
    return { op: null, ed: null };
  }
}

/** Visual scene search using soruly/trace.moe. Accepts an image URL or File/Blob. */
export async function traceMoeSearch({ url = '', file = null } = {}, signal) {
  let res;
  if (file) {
    if (file.size > 25 * 1024 * 1024) throw new Error('Image must be under 25 MB.');
    const form = new FormData();
    form.append('image', file);
    res = await fetch(`${TRACEMOE_BASE}/search?anilistInfo`, { method: 'POST', body: form, signal, credentials: 'omit' });
  } else {
    const clean = safeUrl(String(url || '').trim());
    if (!clean || !clean.startsWith('https://')) throw new Error('Enter a valid HTTPS image URL.');
    res = await fetch(`${TRACEMOE_BASE}/search?anilistInfo&url=${encodeURIComponent(clean)}`, { signal, credentials: 'omit' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.error) throw new Error(data?.error || `trace.moe returned HTTP ${res.status}.`);
  const list = Array.isArray(data?.result) ? data.result : [];
  return list.slice(0, 10).map((r) => {
    const info = r?.anilist && typeof r.anilist === 'object' ? r.anilist : {};
    const titleObj = info?.title || {};
    const title = titleObj.english || titleObj.romaji || titleObj.native || r.filename || 'Unknown title';
    return {
      anilistId: Number(info.id || r.anilist) || 0,
      title,
      nativeTitle: titleObj.native || '',
      isAdult: info.isAdult === true,
      episode: Number(r.episode) || 1,
      from: Number(r.from) || 0,
      to: Number(r.to) || 0,
      similarity: Math.round((Number(r.similarity) || 0) * 1000) / 10,
      image: safeUrl(r.image || ''),
      video: safeUrl(r.video || ''),
    };
  }).filter((item) => item.anilistId > 0);
}
