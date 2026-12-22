import assert from 'node:assert/strict';
import { baseUrl, instantEmbed, aniweebEmbed, extraEmbed, EXTRA_PLAYERS, anipmEmbed, vidlinkEmbed, babastreamEmbed, strmEmbed, strmConnectMessage, strmHostEvent, STRM_ORIGIN, STRM_TRACKS, fouranimoDirect, animeheavenSearch, animeheavenEpisodes, animeheavenWatch, anizoneSearch, anizoneEpisodes, anizoneWatch, animeggSearch, animeggEpisodes, animeggWatch, senshiWatch, anipubSearch, anipubPlayer } from '../js/api/community.js';

assert.equal(instantEmbed(154587, 2), 'https://megaplay.buzz/stream/ani/154587/2/sub');
assert.equal(instantEmbed('154587', 2, 'dub'), 'https://megaplay.buzz/stream/ani/154587/2/dub');
for (const args of [['../1', 1], [0, 1], [1, -1], [1, 1, 'raw'], [1, 1.5]]) assert.throws(() => instantEmbed(...args));
assert.equal(aniweebEmbed(154587, 2, 'dub', 2), 'https://api.aniweeb.net/embed/ani/154587/2?track=dub&server=2');
for (const args of [['../1', 1], [0, 1], [1, -1], [1, 1, 'raw'], [1, 1, 'sub', 3]]) assert.throws(() => aniweebEmbed(...args));
assert.equal(extraEmbed('supaplay', 154587, 2, 'sub'), 'https://supaplay.fun/stream/ani/154587/2/sub');
assert.equal(extraEmbed('aniembed', 154587, 2, 'dub'), 'https://aniembed.se/e/154587/2?lang=dub');
assert.equal(extraEmbed('nexus', 154587, 2, 'sub'), 'https://www.moviesnexus.fun/anime/154587/2/sub');
assert.equal(extraEmbed('megavid', 154587, 2, 'dub'), 'https://megavid.buzz/ani/154587/2/dub');
assert.equal(extraEmbed('shonen', 154587, 2, 'sub', 'https://nuerem.github.io'), 'https://shonen.to/embed/anilist/154587/2?language=sub&parentOrigin=https%3A%2F%2Fnuerem.github.io');
assert.throws(() => extraEmbed('shonen', 1, 1, 'sub', 'https://evil.test/path'));
assert.throws(() => extraEmbed('shonen', 1, 1, 'sub', 'javascript:alert(1)'));
for (const args of [['other', 1, 1], ['supaplay', '../1', 1], ['nexus', 1, -1], ['aniembed', 1, 1, 'raw']]) assert.throws(() => extraEmbed(...args));
for (const id of ['fouranimo', 'vidnest_pahe', 'anilink']) assert.ok(EXTRA_PLAYERS[id]);
assert.equal(extraEmbed('fouranimo', 154587, 2, 'sub'), 'https://cdn.4animo.xyz/embed/ani/154587/2/sub?k=1');
assert.equal(extraEmbed('vidnest_pahe', 154587, 2, 'dub'), 'https://vidnest.fun/animepahe/154587/2/dub');
assert.equal(extraEmbed('anilink', 154587, 2, 'sub'), 'https://anilink.cc/watch/154587/2?variant=sub');
assert.throws(() => extraEmbed('anilink', 154587, 2, 'hindi'));

// New open-source GitHub player embeds (VidLink, Ani.pm, BabaStream).
assert.equal(anipmEmbed(154587, 2, 'sub'), 'https://ani.pm/embed/ani/154587/2/sub');
assert.equal(anipmEmbed(154587, 2, 'dub', { hardsub: true }), 'https://ani.pm/embed/ani/154587/2/dub?hardsub=1');
for (const args of [['../1', 1], [0, 1], [1, 0], [1, 1, 'raw']]) assert.throws(() => anipmEmbed(...args));
assert.equal(babastreamEmbed(21, 3, 'dub'), 'https://babastream.top/embed/21/3/dub');
for (const args of [['../1', 1], [0, 1], [1, 0], [1, 1, 'hindi']]) assert.throws(() => babastreamEmbed(...args));
assert.equal(vidlinkEmbed(21, 3, 'sub'), 'https://vidlink.pro/anime/21/3/sub?fallback=true&nextbutton=true');
const vidlink = new URL(vidlinkEmbed(21, 3, 'hindi', { autoplay: true, primaryColor: '8b5cf6', startAt: 125.9 }));
assert.equal(vidlink.hostname, 'vidlink.pro');
assert.equal(vidlink.searchParams.get('autoplay'), 'true');
assert.equal(vidlink.searchParams.get('primaryColor'), '8b5cf6');
assert.equal(vidlink.searchParams.get('startAt'), '125');
assert.equal(vidlink.searchParams.get('nextbutton'), 'true');
assert.ok(!new URL(vidlinkEmbed(21, 1, 'dub', { autoplay: false, startAt: 2 })).searchParams.has('startAt'));
assert.throws(() => vidlinkEmbed(21, 1, 'raw'));
assert.throws(() => vidlinkEmbed('../1', 1, 'sub'));
assert.equal(vidlinkEmbed(21, 1, 'sub', { primaryColor: 'javascript:x' }).includes('primaryColor'), false);

// Strm.cx embed builder + host-protocol helpers.
assert.equal(strmEmbed(154587, 2), 'https://strm.cx/stream/anilist/154587/2/sub');
assert.equal(strmEmbed('154587', 2, { audio: 'dub' }), 'https://strm.cx/stream/anilist/154587/2/dub');
assert.equal(strmEmbed(154587, 2, { track: 'dub' }), 'https://strm.cx/stream/anilist/154587/2/dub');
assert.equal(strmEmbed(21, 3, { track: 'hsub' }), 'https://strm.cx/stream/anilist/21/3/hsub');
assert.equal(strmEmbed(21, 3, { track: 'ssub', catalog: 'mal' }), 'https://strm.cx/stream/mal/21/3/ssub');
const strm = new URL(strmEmbed(21, 3, { track: 'hsub', color: '8B5CF6', autoplay: true, startAt: 125.9 }));
assert.equal(strm.origin, 'https://strm.cx');
assert.equal(strm.pathname, '/stream/anilist/21/3/hsub');
assert.equal(strm.searchParams.get('color'), '8b5cf6');
assert.equal(strm.searchParams.get('autoplay'), '1');
assert.equal(strm.searchParams.get('start'), '125');
assert.equal(strmEmbed(21, 1, { autoplay: false }), 'https://strm.cx/stream/anilist/21/1/sub?autoplay=0');
assert.ok(!new URL(strmEmbed(21, 1, { startAt: 4, color: 'red' })).searchParams.has('start'), 'tiny saved positions and invalid colors are skipped');
assert.ok(!new URL(strmEmbed(21, 1, { color: 'javascript' })).searchParams.has('color'));
for (const args of [['../1', 1], [0, 1], [1, 0], [1, 1.5], [1, 1, { track: 'raw' }], [1, 1, { catalog: 'kitsu' }]]) assert.throws(() => strmEmbed(...args));
assert.equal(STRM_ORIGIN, 'https://strm.cx');
assert.deepEqual(STRM_TRACKS, ['sub', 'hsub', 'ssub', 'dub']);
assert.deepEqual(strmConnectMessage(), { protocol: 'strmcx/v1', type: 'connect' });
assert.deepEqual(strmHostEvent({ protocol: 'strmcx/v1', type: 'event', event: 'strmcx-time-update', payload: { currentTime: 12, duration: 100 } }), { event: 'strmcx-time-update', payload: { currentTime: 12, duration: 100 } });
assert.deepEqual(strmHostEvent({ protocol: 'strmcx/v1', type: 'event', event: 'strmcx-ended' }), { event: 'strmcx-ended', payload: {} });
for (const bad of [null, 'strmcx-ended', { protocol: 'other', type: 'event', event: 'strmcx-ended' }, { protocol: 'strmcx/v1', type: 'command', command: 'seek' }, { protocol: 'strmcx/v1', type: 'event', event: 'timeupdate' }]) assert.equal(strmHostEvent(bad), null);

// AnimeHeaven & AniZone worker clients.
assert.throws(() => animeheavenSearch('https://example.org', 'a'));
assert.throws(() => animeheavenEpisodes('https://example.org', '../x'));
assert.throws(() => animeheavenWatch('https://example.org', 'bad key'));
assert.throws(() => anizoneSearch('https://example.org', 'x'));
assert.throws(() => anizoneEpisodes('https://example.org', '../x'));
assert.throws(() => anizoneWatch('https://example.org', 'slug', 0));

// 4Animo enhanced worker playback.
globalThis.fetch = async (url) => new Response(JSON.stringify({ url: 'https://cdn.example/4a.m3u8', tracks: [{ file: 'https://cdn.example/en.vtt', label: 'English', default: true }, { file: 'http://127.0.0.1/bad.vtt' }], intro: { start: 12, end: 102 }, outro: { start: 1300, end: 1390 } }), { status: 200 });
const direct = await fouranimoDirect('https://worker.example', 154587, 2, 'dub');
assert.equal(direct.type, 'hls');
assert.deepEqual(direct.intro, { start: 12, end: 102 });
assert.deepEqual(direct.outro, { start: 1300, end: 1390 });
assert.deepEqual(direct.tracks, [{ url: 'https://cdn.example/en.vtt', label: 'English', lang: 'en', default: true }]);
globalThis.fetch = async () => new Response(JSON.stringify({ url: 'http://127.0.0.1/secret.m3u8' }), { status: 200 });
await assert.rejects(() => fouranimoDirect('https://worker.example', 154587, 2, 'sub'), /No playable stream/);
await assert.rejects(() => fouranimoDirect('https://worker.example', '../1', 2, 'sub'), /Invalid title/);
await assert.rejects(() => fouranimoDirect('https://worker.example', 1, 2, 'raw'), /Invalid title/);
assert.equal(baseUrl('https://example.org/root/'), 'https://example.org/root');
for (const bad of ['http://example.org', 'https://a:b@example.org', 'javascript:alert(1)', 'https://example.org/?secret=x']) assert.throws(() => baseUrl(bad));
assert.throws(() => senshiWatch('https://example.org', '../private', 1, 'sub'));
assert.throws(() => senshiWatch('https://example.org', 1, 0, 'sub'));
assert.throws(() => animeggEpisodes('https://example.org', '../private'));
assert.throws(() => animeggWatch('https://example.org', 'series', 0, 'sub'));
assert.equal(anipubPlayer('https://example.org', 12, 2, 'dub'), 'https://example.org/AniPlayer/12/1?type=dub');
assert.throws(() => anipubPlayer('https://example.org', '../../x', 1));
const oldFetch = globalThis.fetch;
globalThis.fetch = async () => new Response(JSON.stringify({ Name: 'Test', Id: 3 }), { status: 200 });
assert.equal((await anipubSearch('https://example.org', 'Test'))[0].Id, 3);
assert.equal((await animeggSearch('https://example.org', 'Test')).Id, 3);
assert.equal((await senshiWatch('https://example.org', 12, 1, 'sub')).Id, 3);
const requested = [];
globalThis.fetch = async (url) => {
  requested.push(String(url));
  if (String(url).includes('/animeheaven/search')) return new Response(JSON.stringify({ results: [{ id: 'abc', title: 'Test' }] }));
  if (String(url).includes('/animeheaven/series')) return new Response(JSON.stringify({ episodes: [{ number: 1, key: 'k1' }] }));
  if (String(url).includes('/animeheaven/watch')) return new Response(JSON.stringify({ streams: [{ url: 'https://worker.example/media?token=t', type: 'mp4', server: 'AnimeHeaven' }] }));
  if (String(url).includes('/anizone/search')) return new Response(JSON.stringify({ results: [{ slug: 'test', title: 'Test' }] }));
  if (String(url).includes('/anizone/series')) return new Response(JSON.stringify({ episodes: [{ number: 1, title: 'One' }] }));
  return new Response(JSON.stringify({ streams: [{ url: 'https://worker.example/media?token=t', type: 'hls', server: 'AniZone', tracks: [] }] }));
};
assert.equal((await animeheavenSearch('https://example.org', 'Test')).results[0].id, 'abc');
assert.equal((await animeheavenEpisodes('https://example.org', 'abc')).episodes[0].key, 'k1');
assert.equal((await animeheavenWatch('https://example.org', 'k1')).streams[0].server, 'AnimeHeaven');
assert.equal((await anizoneSearch('https://example.org', 'Test')).results[0].slug, 'test');
assert.equal((await anizoneEpisodes('https://example.org', 'test')).episodes[0].number, 1);
assert.equal((await anizoneWatch('https://example.org', 'test', 1)).streams[0].server, 'AniZone');
assert.deepEqual(requested, [
  'https://example.org/animeheaven/search?q=Test',
  'https://example.org/animeheaven/series?id=abc',
  'https://example.org/animeheaven/watch?key=k1',
  'https://example.org/anizone/search?q=Test',
  'https://example.org/anizone/series?slug=test',
  'https://example.org/anizone/watch?slug=test&episode=1',
]);
globalThis.fetch = oldFetch;
console.log('Community provider client checks passed');
