import assert from 'node:assert/strict';
import worker, { parseSearch, parseSeries, parseTabs, parseSources, parseHeavenSearch, parseHeavenEpisodes, parseHeavenSources, parseAnizoneSearch, parseAnizonePlayer } from '../streaming/worker.js';

const search = `<a href="/series/mock-series" class="mse"><strong>Mock &amp; Friends</strong></a>`;
const series = `<li><a class="anm_det_pop" href="/mock-series-episode-1"><strong>Episode 1</strong></a><i class="anititle">Pilot</i><span class="btn-subbed"></span></li>`;
const episode = `<a data-toggle="tab" data-id="123" data-version="subbed" data-mirror="Main"></a>`;
const embed = `var videoSources = [{file:'https://cdn.example/stream.m3u8',label:'720p'}];`;
assert.deepEqual(parseSearch(search), [{ slug: 'mock-series', title: 'Mock & Friends' }]);
assert.equal(parseSeries(series)[0].number, 1);
assert.equal(parseSeries(series)[0].sub, true);
assert.deepEqual(parseTabs(episode, 'dub'), []);
assert.equal(parseSources(embed)[0].type, 'hls');
assert.deepEqual(parseSources("var videoSources = [{file:'http://127.0.0.1/secret'}];"), []);
assert.deepEqual(parseSources('var videoSources = [{label:"bad"}];'), []);
// AnimeHeaven and AniZone parsers (adapted from Anivexa-API).
assert.deepEqual(parseHeavenSearch(`<a href="anime.php?abc_1"><img alt="Mock Show"><span class="fastname">Mock Show</span></a><a href="/other">No</a>`), [{ id: 'abc_1', title: 'Mock Show' }]);
assert.deepEqual(parseHeavenEpisodes(`<a onmouseover="gateh('xy_9')"><span class="watch2">9</span></a><a href="gate.php?key=zz_2">Episode 2</a>`), [{ number: 2, title: 'Episode 2', key: 'zz_2' }, { number: 9, title: 'Episode 9', key: 'xy_9' }]);
assert.deepEqual(parseHeavenSources(`<video><source src="//cdn.example/a.mp4"><source src="https://cdn.example/a.mp4"><source src="http://127.0.0.1/x.mp4"></video>`), ['https://cdn.example/a.mp4']);
const azJson = JSON.stringify([{ slug: 'mock-show', title_list: { 1: 'Mock Show' }, episode_count: 12 }]).replace(/'/g, "\\'");
assert.deepEqual(parseAnizoneSearch(`items: JSON.parse('${azJson}')`), [{ slug: 'mock-show', title: 'Mock Show', episodeCount: 12 }]);
assert.deepEqual(parseAnizoneSearch('items: JSON.parse(\'[{"slug":"../bad"}]\')'), []);
const azEpisodes = JSON.stringify([{ slug: '1', title_list: { 1: 'Episode 1' } }]).replace(/'/g, "\\'");
const azPlayer = { src: 'https://cdn.example/master.m3u8', subtitles: [{ file: 'https://cdn.example/en.vtt', title: 'English', default: true }, { file: 'http://127.0.0.1/bad.vtt', title: 'Bad' }] };
const azRaw = JSON.stringify(azPlayer).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
assert.deepEqual(parseAnizonePlayer(`vidstackPlayer(JSON.parse('${azRaw}'))`), { url: 'https://cdn.example/master.m3u8', tracks: [{ file: 'https://cdn.example/en.vtt', label: 'English', default: true }] });
assert.equal(parseAnizonePlayer('nothing'), null);

const env = { TOKEN_SECRET: 'this-test-secret-is-more-than-32-characters', ALLOWED_ORIGINS: 'https://site.example' };
const request = (path, extra = {}) => new Request(`https://worker.example${path}`, { headers: { Origin: 'https://site.example', ...extra } });
const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (input, options) => {
  const url = new URL(input); calls.push([url.href, options]);
  if (url.href === 'https://senshi.to/episode-embeds/5000/1') return new Response(JSON.stringify([
    { status: 'sub', url: 'https://embed.example/a', server2: 'https://embed.example/b', serverFM: 'http://127.0.0.1/private' },
    { status: 'dub', url: 'https://embed.example/dub' },
    { status: 'sub', url: 'https://embed.example/a', server2: 'https://user:pass@embed.example/a' },
  ]));
  if (url.pathname === '/search/') return new Response(search);
  if (url.pathname === '/series/mock-series') return new Response(series);
  if (url.pathname === '/mock-series-episode-1') return new Response(episode);
  if (url.pathname === '/embed/123') return new Response(embed);
  if (url.pathname === '/fastsearch.php') return new Response(`<a href="anime.php?mock_show"><span class="fastname">Mock Show</span></a>`);
  if (url.pathname === '/anime.php') return new Response(`<a onmouseover="gateh('key_1')"><span class="watch2">1</span></a>`);
  if (url.pathname === '/gate.php') return new Response(`<video><source src="https://cdn.example/ah.mp4"></video>`);
  if (url.pathname === '/anime') return new Response(`items: JSON.parse('${azJson}')`);
  if (url.pathname === '/anime/mock-show') return new Response(`items: JSON.parse('${azEpisodes}')`);
  if (url.pathname === '/anime/mock-show/1') return new Response(`vidstackPlayer(JSON.parse('${azRaw}'))`);
  if (url.pathname === '/embed/ani/154587/1/sub') return new Response(`<script>sourcesUrl = "/api/sources?id=1";</script>`);
  if (url.pathname === '/api/sources') return new Response(JSON.stringify({ sources: [{ file: 'https://cdn.example/4a.m3u8' }], tracks: [{ file: 'https://cdn.example/4a-en.vtt', label: 'English', default: true }], intro: { start: 5, end: 35 }, outro: { start: 1300, end: 1380 } }), { headers: { 'content-type': 'application/json' } });
  if (url.href === 'https://cdn.example/stream.m3u8') return new Response('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.key"\nsegment.ts\n', { headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
  if (url.href === 'https://cdn.example/segment.ts') return new Response('video', { status: 206, headers: { 'content-range': 'bytes 0-4/5' } });
  if (url.href === 'https://cdn.example/key.key') return new Response('key');
  throw new Error(`Unexpected upstream ${url.href}`);
};
try {
  assert.equal((await worker.fetch(new Request('https://worker.example/search?q=mock', { headers: { Origin: 'https://evil.example' } }), env)).status, 403);
  assert.equal((await worker.fetch(request('/search?q=mock'), {})).status, 403);
  assert.equal((await worker.fetch(request('/series?slug=..%2Fprivate'), env)).status, 400);
  assert.equal((await worker.fetch(request('/senshi?mal=0&episode=1&audio=sub'), env)).status, 400);
  assert.equal((await worker.fetch(request('/senshi?mal=5000&episode=1&audio=raw'), env)).status, 400);
  const senshi = await (await worker.fetch(request('/senshi?mal=5000&episode=1&audio=sub'), env)).json();
  assert.deepEqual(senshi.streams.map((s) => s.server), ['Senshi', 'StreamNin']);
  const dub = await (await worker.fetch(request('/senshi?mal=5000&episode=1&audio=dub'), env)).json();
  assert.equal(dub.streams[0].url, 'https://embed.example/dub');
  assert.equal((await (await worker.fetch(request('/search?q=mock'), env)).json()).results[0].slug, 'mock-series');
  assert.equal((await (await worker.fetch(request('/series?slug=mock-series'), env)).json()).episodes[0].number, 1);
  assert.equal((await worker.fetch(request('/watch?slug=mock-series&episode=1&audio=dub'), env)).status, 404);
  const result = await (await worker.fetch(request('/watch?slug=mock-series&episode=1&audio=sub'), env)).json();
  assert.equal(result.streams.length, 1);
  const stream = new URL(result.streams[0].url);
  assert.equal(stream.hostname, 'worker.example');
  const manifest = await (await worker.fetch(request(`${stream.pathname}${stream.search}`), env)).text();
  const keyUrl = new URL(manifest.match(/URI="([^"]+)"/)[1]);
  const segment = new URL(manifest.trim().split('\n').at(-1));
  assert.equal(await (await worker.fetch(request(`${keyUrl.pathname}${keyUrl.search}`), env)).text(), 'key');
  const segmentResponse = await worker.fetch(request(`${segment.pathname}${segment.search}`, { Range: 'bytes=0-4' }), env);
  assert.equal(segmentResponse.status, 206);
  assert.equal(segmentResponse.headers.get('content-range'), 'bytes 0-4/5');
  assert.equal(calls.at(-1)[1].headers.Range, 'bytes=0-4');
  stream.searchParams.set('token', stream.searchParams.get('token') + 'x');
  assert.equal((await worker.fetch(request(`${stream.pathname}${stream.search}`), env)).status, 502);

  // AnimeHeaven routes.
  assert.equal((await worker.fetch(request('/animeheaven/search?q=a'), env)).status, 400);
  assert.equal((await worker.fetch(request('/animeheaven/search?q=mock'), env)).status, 200);
  assert.equal((await (await worker.fetch(request('/animeheaven/search?q=mock'), env)).json()).results[0].id, 'mock_show');
  assert.equal((await worker.fetch(request('/animeheaven/series?id=..%2Fbad'), env)).status, 400);
  assert.deepEqual((await (await worker.fetch(request('/animeheaven/series?id=mock_show'), env)).json()).episodes, [{ number: 1, title: 'Episode 1', key: 'key_1' }]);
  assert.equal((await worker.fetch(request('/animeheaven/watch?key=bad%20key'), env)).status, 400);
  const ah = await (await worker.fetch(request('/animeheaven/watch?key=key_1'), env)).json();
  assert.equal(ah.streams[0].type, 'mp4');
  assert.equal(new URL(ah.streams[0].url).hostname, 'worker.example');

  // AniZone routes.
  assert.equal((await worker.fetch(request('/anizone/search?q=x'), env)).status, 400);
  assert.equal((await (await worker.fetch(request('/anizone/search?q=mock'), env)).json()).results[0].slug, 'mock-show');
  assert.equal((await worker.fetch(request('/anizone/series?slug=../bad'), env)).status, 400);
  assert.equal((await (await worker.fetch(request('/anizone/series?slug=mock-show'), env)).json()).episodes.length > 0, true);
  assert.equal((await worker.fetch(request('/anizone/watch?slug=mock-show&episode=0'), env)).status, 400);
  const az = await (await worker.fetch(request('/anizone/watch?slug=mock-show&episode=1'), env)).json();
  assert.equal(az.streams[0].type, 'hls');
  assert.equal(az.streams[0].tracks.length, 1);
  assert.equal(az.streams[0].tracks[0].label, 'English');

  // 4Animo enhanced stream.
  assert.equal((await worker.fetch(request('/4animo?anilist=0&episode=1&audio=sub'), env)).status, 400);
  assert.equal((await worker.fetch(request('/4animo?anilist=154587&episode=1&audio=raw'), env)).status, 400);
  const four = await (await worker.fetch(request('/4animo?anilist=154587&episode=1&audio=sub'), env)).json();
  assert.equal(new URL(four.url).pathname, '/media');
  assert.deepEqual(four.intro, { start: 5, end: 35 });
  assert.deepEqual(four.outro, { start: 1300, end: 1380 });
  assert.equal(four.tracks[0].label, 'English');
} finally { globalThis.fetch = originalFetch; }
console.log('Streaming worker checks passed');
