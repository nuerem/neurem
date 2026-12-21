import assert from 'node:assert/strict';
import { clearCache } from '../js/cache.js';
import { anizipMappings, aniskipTimes, traceMoeSearch } from '../js/api/companion.js';
import { hianimeSearch, hianimeEpisodes, hianimeServers, hianimeSources } from '../js/api/hianime.js';

const oldFetch = globalThis.fetch;
const calls = [];
try {
  clearCache();
  globalThis.fetch = async (input, opts = {}) => {
    const url = String(input); calls.push([url, opts]);
    if (url.startsWith('https://api.ani.zip/mappings?anilist_id=154587')) {
      return new Response(JSON.stringify({
        mappings: { mal_id: 21, kitsu_id: 12, anidb_id: 5, themoviedb_id: 99, imdb_id: 'tt123' },
        episodes: {
          1: { episodeNumber: 1, title: { en: 'Pilot', 'x-jat': 'Pilot JP' }, image: 'https://img.example/1.jpg', overview: 'A beginning. Source: Manga', airDate: '1999-10-20', runtime: 24, rating: 8.1 },
          '2': { episode: '2', title: { ja: '第二話' }, overview: 'Second.', runtime: '23' },
          bad: { episodeNumber: 'x' },
        },
      }), { status: 200 });
    }
    if (url.startsWith('https://api.aniskip.com/v2/skip-times/21/1')) {
      return new Response(JSON.stringify({ results: [
        { skipType: 'op', interval: { startTime: 14.5, endTime: 104 } },
        { skipType: 'ed', interval: { startTime: 1300, endTime: 1390 } },
      ] }), { status: 200 });
    }
    if (url.startsWith('https://api.aniskip.com/v2/skip-times/21/2')) {
      return new Response(JSON.stringify({ results: [{ skipType: 'op', interval: { startTime: 10, endTime: 12 } }] }), { status: 200 });
    }
    if (url.startsWith('https://api.trace.moe/search')) {
      return new Response(JSON.stringify({ result: [
        { anilist: { id: 154587, title: { romaji: 'Frieren', english: 'Frieren: Beyond Journey’s End' }, isAdult: false }, episode: 3, from: 61.2, to: 63.1, similarity: 0.9512, image: 'https://img.example/frame.jpg', video: 'https://img.example/frame.mp4' },
        { anilist: { id: 99, title: { native: '成人' }, isAdult: true }, episode: 1, from: 0, similarity: 0.8, image: 'https://img.example/ad.jpg' },
        { anilist: 0, filename: 'unknown.mkv', similarity: 0.5 },
      ] }), { status: 200 });
    }
    if (url.startsWith('https://hianime.test/api/v2/hianime/search?q=error')) {
      return new Response(JSON.stringify({ success: false, message: 'Rate limited' }), { status: 200 });
    }
    if (url.startsWith('https://hianime.test/api/v2/hianime/search')) {
      assert.ok(url.includes('q=one%20piece'));
      return new Response(JSON.stringify({ success: true, data: { animes: [
        { id: 'one-piece-100', name: 'One Piece', poster: 'https://img.example/op.jpg', episodes: { sub: 1000, dub: 500 } },
        { id: '', name: 'Broken' },
      ] } }), { status: 200 });
    }
    if (url === 'https://hianime.test/api/v2/hianime/anime/one-piece-100/episodes') {
      return new Response(JSON.stringify({ success: true, data: { episodes: [
        { number: 1, title: 'Romance Dawn', episodeId: 'one-piece-100?ep=1', isFiller: false },
        { number: 2, episodeId: 'one-piece-100?ep=2', isFiller: true },
      ] } }), { status: 200 });
    }
    if (url === 'https://hianime.test/api/v2/hianime/episode/servers?animeEpisodeId=one-piece-100%3Fep%3D1') {
      return new Response(JSON.stringify({ success: true, data: { sub: [{ serverName: 'HD-1' }, { serverName: 'HD-2' }], dub: [{ serverName: 'HD-1' }] } }), { status: 200 });
    }
    if (url.startsWith('https://hianime.test/api/v2/hianime/episode/sources')) {
      return new Response(JSON.stringify({ success: true, data: {
        sources: [
          { url: 'https://cdn.example/master.m3u8', isM3U8: true },
          { url: 'https://cdn.example/file.mp4', isM3U8: false },
          { url: 'http://127.0.0.1/secret.mp4' },
        ],
        tracks: [
          { file: 'https://cdn.example/en.vtt', label: 'English', kind: 'captions', default: true },
          { file: 'https://cdn.example/thumb.jpg', kind: 'thumbnails' },
          { file: 'https://cdn.example/sp.vtt', label: 'Spanish', lang: 'es' },
        ],
        intro: { start: 12, end: 102 },
        outro: { start: 1300, end: 1310 },
        headers: { Referer: 'https://hianime.test/' },
      } }), { status: 200 });
    }
    throw new Error(`Unexpected fetch ${url}`);
  };

  // AniZip mappings and episode metadata.
  const az = await anizipMappings(154587);
  assert.equal(az.mappings.malId, 21);
  assert.equal(az.mappings.kitsuId, 12);
  assert.equal(az.mappings.tmdbId, '99');
  assert.equal(az.episodes.size, 2);
  assert.deepEqual(az.episodes.get(1), { ep: 1, name: 'Pilot', thumbnail: 'https://img.example/1.jpg', overview: 'A beginning. Source: Manga', airDate: '1999-10-20', runtime: 24, rating: '8.1' });
  assert.equal(az.episodes.get(2).name, '第二話');
  assert.equal(az.episodes.get(2).runtime, 23);
  assert.equal(await anizipMappings(0), null);
  assert.equal(calls.filter(([u]) => u.includes('api.ani.zip')).length, 1, 'mappings fetch is cached');

  // AniSkip timings.
  assert.deepEqual(await aniskipTimes(21, 1), { op: { start: 14.5, end: 104 }, ed: { start: 1300, end: 1390 } });
  assert.deepEqual(await aniskipTimes(21, 2), { op: null, ed: null }, 'segments under 5 seconds are ignored');
  assert.deepEqual(await aniskipTimes(0, 1), { op: null, ed: null });
  assert.deepEqual(await aniskipTimes(21, 0), { op: null, ed: null });
  const skipUrl = calls.find(([u]) => u.includes('/skip-times/21/1'))[0];
  assert.ok(skipUrl.includes('types%5B%5D=op') && skipUrl.includes('types%5B%5D=ed'));
  assert.equal(calls.find(([u]) => u.includes('api.aniskip.com'))[1].credentials, 'omit');

  // trace.moe scene search (URL and upload).
  const scenes = await traceMoeSearch({ url: 'https://img.example/scene.png?x=1' });
  const searchCall = calls.find(([u]) => u.includes('trace.moe/search'));
  assert.equal(searchCall[0], 'https://api.trace.moe/search?anilistInfo&url=https%3A%2F%2Fimg.example%2Fscene.png%3Fx%3D1');
  assert.equal(scenes.length, 2, 'entries without an AniList ID are dropped');
  assert.deepEqual(scenes[0], { anilistId: 154587, title: 'Frieren: Beyond Journey’s End', nativeTitle: '', isAdult: false, episode: 3, from: 61.2, to: 63.1, similarity: 95.1, image: 'https://img.example/frame.jpg', video: 'https://img.example/frame.mp4' });
  assert.equal(scenes[1].title, '成人');
  assert.equal(scenes[1].isAdult, true);
  await assert.rejects(() => traceMoeSearch({ url: 'http://img.example/insecure.png' }), /HTTPS image URL/);
  await assert.rejects(() => traceMoeSearch({ url: 'javascript:alert(1)' }), /HTTPS image URL/);
  await assert.rejects(() => traceMoeSearch({ file: { size: 26 * 1024 * 1024 } }), /under 25 MB/);
  const upload = await traceMoeSearch({ file: new Blob(['fake-image'], { type: 'image/png' }) });
  assert.equal(upload.length, 2);
  const uploadCall = calls.filter(([u]) => u.includes('trace.moe/search')).at(-1);
  assert.equal(uploadCall[1].method, 'POST');
  assert.ok(uploadCall[1].body instanceof FormData);

  // HiAnime-API client.
  await assert.rejects(() => hianimeSearch('https://hianime.test', 'a'), /at least 2 characters/);
  const found = await hianimeSearch('https://hianime.test', 'one piece');
  assert.deepEqual(found, [{ id: 'one-piece-100', name: 'One Piece', poster: 'https://img.example/op.jpg', episodes: { sub: 1000, dub: 500 } }]);
  const eps = await hianimeEpisodes('https://hianime.test', 'one-piece-100');
  assert.deepEqual(eps, [
    { number: 1, title: 'Romance Dawn', episodeId: 'one-piece-100?ep=1', isFiller: false },
    { number: 2, title: 'Episode 2', episodeId: 'one-piece-100?ep=2', isFiller: true },
  ]);
  await assert.rejects(() => hianimeEpisodes('https://hianime.test', '../x'), /Invalid anime ID/);
  assert.deepEqual(await hianimeServers('https://hianime.test', 'one-piece-100?ep=1'), { sub: ['HD-1', 'HD-2'], dub: ['HD-1'] });
  const src = await hianimeSources('https://hianime.test', 'one-piece-100?ep=1', 'hd-1', 'sub');
  assert.deepEqual(src.sources, [
    { url: 'https://cdn.example/master.m3u8', type: 'hls' },
    { url: 'https://cdn.example/file.mp4', type: 'video' },
  ]);
  assert.deepEqual(src.tracks.map((t) => t.label), ['English', 'Spanish']);
  assert.equal(src.tracks[0].default, true);
  assert.equal(src.tracks[0].lang, 'en');
  assert.equal(src.tracks[1].lang, 'es');
  assert.deepEqual(src.intro, { start: 12, end: 102 });
  assert.deepEqual(src.outro, { start: 1300, end: 1310 });
  assert.equal(src.referer, 'https://hianime.test/');
  await assert.rejects(() => hianimeSources('https://hianime.test', '', 'hd-1', 'sub'), /Invalid HiAnime/);
  await assert.rejects(() => hianimeSources('https://hianime.test', 'one-piece-100?ep=1', 'hd-1', 'bad'), /Invalid HiAnime/);
  await assert.rejects(() => hianimeSearch('https://hianime.test', 'error'), /Rate limited/);
} finally {
  globalThis.fetch = oldFetch;
  clearCache();
}
console.log('Companion API checks passed');
