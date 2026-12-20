// Free, legal places to watch anime.
//
// Every entry points at an official ad-supported service, a public broadcaster,
// a library-funded catalogue or an official YouTube upload — NullxAnime never
// hosts video and never scrapes these sites. Links open the service's own search
// page for the title the viewer was already looking at.
//
// Region availability, catalogue and pricing are controlled by each service and
// change over time; treat the labels here as a starting point, not a promise.

export const ACCESS = Object.freeze({
  ads: 'Free with ads',
  free: 'Free',
  official: 'Official free uploads',
  library: 'Free with a library card',
});

const search = (base, param = 'q=') => (query) => `${base}${param}${encodeURIComponent(query)}`;

/**
 * `id` is stable (used in URLs and settings), `note` explains what the viewer
 * gets, and `access` tells them how it stays free.
 */
export const FREE_STREAM_SERVICES = Object.freeze([
  {
    id: 'crunchyroll',
    label: 'Crunchyroll',
    access: ACCESS.ads,
    region: 'Select regions',
    color: '#f47521',
    home: 'https://www.crunchyroll.com/',
    search: search('https://www.crunchyroll.com/search?q='),
    note: 'A rotating selection of episodes is free with ads; the rest needs a subscription.',
  },
  {
    id: 'tubi',
    label: 'Tubi',
    access: ACCESS.ads,
    region: 'US · CA · UK · AU · MX',
    color: '#ff5c1c',
    home: 'https://tubitv.com/',
    search: search('https://tubitv.com/search/'),
    note: 'Ad-supported anime, films and classic animation. An account is optional.',
  },
  {
    id: 'pluto',
    label: 'Pluto TV',
    access: ACCESS.ads,
    region: 'US · UK · EU · LatAm',
    color: '#ffea00',
    home: 'https://pluto.tv/',
    search: search('https://pluto.tv/en/search?q='),
    note: 'Free anime channels and on-demand titles; no account required.',
  },
  {
    id: 'roku',
    label: 'The Roku Channel',
    access: ACCESS.ads,
    region: 'US · CA · UK · MX',
    color: '#6f1ab1',
    home: 'https://therokuchannel.roku.com/',
    search: search('https://therokuchannel.roku.com/search/'),
    note: 'Free ad-supported anime and movies; a free Roku account signs you in.',
  },
  {
    id: 'muse',
    label: 'Muse Asia (YouTube)',
    access: ACCESS.official,
    region: 'Worldwide (region-locked titles)',
    color: '#e11d48',
    home: 'https://www.youtube.com/@MuseAsia',
    search: search('https://www.youtube.com/@MuseAsia/search?query='),
    note: 'Official free episodes from a licensed distributor, mostly in South Asia.',
  },
  {
    id: 'anione',
    label: 'Ani-One Asia (YouTube)',
    access: ACCESS.official,
    region: 'South & South-East Asia',
    color: '#ef4444',
    home: 'https://www.youtube.com/@AniOneAsia',
    search: search('https://www.youtube.com/@AniOneAsia/search?query='),
    note: 'Official simulcasts with ads; some titles are member-only.',
  },
  {
    id: 'animelog',
    label: 'AnimeLog (YouTube)',
    access: ACCESS.official,
    region: 'Worldwide',
    color: '#3b82f6',
    home: 'https://www.youtube.com/@AnimeLogJP',
    search: search('https://www.youtube.com/@AnimeLogJP/search?query='),
    note: 'Free official episodes provided by Japanese rights holders.',
  },
  {
    id: 'retrocrush',
    label: 'RetroCrush',
    access: ACCESS.ads,
    region: 'US · CA',
    color: '#c026d3',
    home: 'https://www.retrocrush.tv/',
    search: search('https://www.retrocrush.tv/search?query='),
    note: 'Classic and retro anime licensed for free ad-supported streaming.',
  },
  {
    id: 'plex',
    label: 'Plex',
    access: ACCESS.ads,
    region: 'Worldwide (catalogue varies)',
    color: '#e5a00d',
    home: 'https://watch.plex.tv/',
    search: search('https://watch.plex.tv/search?query='),
    note: 'Free ad-supported films and series; a free Plex account is required.',
  },
  {
    id: 'bilibili',
    label: 'Bilibili',
    access: ACCESS.ads,
    region: 'SEA · select regions',
    color: '#00a1d6',
    home: 'https://www.bilibili.tv/',
    search: search('https://www.bilibili.tv/en/search-result?q='),
    note: 'Licensed simulcasts with a free tier; some episodes need a membership.',
  },
  {
    id: 'iqiyi',
    label: 'iQIYI',
    access: ACCESS.ads,
    region: 'SEA · select regions',
    color: '#00be06',
    home: 'https://www.iq.com/',
    search: search('https://www.iq.com/search?query='),
    note: 'Free episodes with ads alongside a paid tier.',
  },
  {
    id: 'kanopy',
    label: 'Kanopy',
    access: ACCESS.library,
    region: 'Partner libraries & universities',
    color: '#4f46e5',
    home: 'https://www.kanopy.com/',
    search: search('https://www.kanopy.com/en/search?query='),
    note: 'Free with a participating library card; includes world cinema and animation.',
  },
  {
    id: 'hoopla',
    label: 'hoopla',
    access: ACCESS.library,
    region: 'Partner libraries',
    color: '#0ea5e9',
    home: 'https://www.hoopladigital.com/',
    search: search('https://www.hoopladigital.com/search?q='),
    note: 'Borrow films and series free with a library card.',
  },
  {
    id: 'archive',
    label: 'Internet Archive',
    access: ACCESS.free,
    region: 'Worldwide',
    color: '#8b5cf6',
    home: '#/free',
    search: (query) => `#/free?q=${encodeURIComponent(query)}`,
    note: 'Public-domain and Creative-Commons video, playable in the built-in player.',
  },
]);

const byId = new Map(FREE_STREAM_SERVICES.map((service) => [service.id, service]));
export const freeService = (id) => byId.get(id) || null;

/** Search links for one title, in the order the service list defines. */
export function freeStreamLinks(title) {
  const query = String(title || '').trim();
  if (!query) return [];
  return FREE_STREAM_SERVICES.map((service) => ({
    id: service.id,
    label: service.label,
    access: service.access,
    region: service.region,
    color: service.color,
    home: service.home,
    note: service.note,
    url: service.search(query),
  }));
}

/** The services worth showing first for a compact “where to watch free” strip. */
export const HEADLINE_FREE_IDS = Object.freeze(['crunchyroll', 'tubi', 'muse', 'retrocrush', 'archive']);
export function headlineFreeLinks(title) {
  const links = freeStreamLinks(title);
  const rank = (link) => {
    const index = HEADLINE_FREE_IDS.indexOf(link.id);
    return index === -1 ? HEADLINE_FREE_IDS.length : index;
  };
  return links.sort((a, b) => rank(a) - rank(b)).slice(0, HEADLINE_FREE_IDS.length);
}
