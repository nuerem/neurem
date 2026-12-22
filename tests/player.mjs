// Player subtitle conversion and enhanced Instant play crypto checks (no browser needed).
import assert from 'node:assert/strict';
import { srtToVtt, segmentMarks } from '../js/player.js';
import { instantEmbed, withAutoplay, decryptInstantSource, signInstantUrl } from '../js/api/community.js';

/* ---- SRT → WebVTT conversion (the caption pipeline) ---- */
const vtt = srtToVtt('1\r\n00:00:01,500 --> 00:00:04,000\r\nHello there\r\n\r\n2\r\n00:01:02,7 --> 00:01:05,009\r\nSecond cue');
assert.ok(vtt.startsWith('WEBVTT'), 'always emits a WebVTT header');
assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.000'), 'comma decimals become dots');
assert.ok(vtt.includes('00:01:02.700 --> 00:01:05.009'), 'short milliseconds are padded to three digits');
assert.ok(vtt.includes('Hello there'), 'cue text survives');
// Pass-through and BOM handling.
const passthrough = srtToVtt('\uFEFFWEBVTT\n\n00:01.250 --> 00:03.000\nHi');
assert.ok(passthrough.startsWith('WEBVTT') && !passthrough.includes('\uFEFF'), 'BOM is stripped');
assert.ok(passthrough.includes('00:01.250 --> 00:03.000'), 'short VTT stamps pass through unchanged');
assert.equal(srtToVtt(''), 'WEBVTT\n\n', 'empty input still yields a valid document');

/* ---- Instant play embed URLs ---- */
assert.equal(instantEmbed(154587, 2, 'sub', { server: 1, autoplay: true }), 'https://megaplay.buzz/stream/ani/154587/2/sub?s=1&autoplay=1');
assert.equal(instantEmbed(154587, 2, 'dub', { server: 3, autoplay: false }), 'https://megaplay.buzz/stream/ani/154587/2/dub?s=3&autoplay=0');
assert.throws(() => instantEmbed(1, 1, 'sub', { server: 0 }), 'servers are 1–9');
assert.throws(() => instantEmbed(1, 1, 'sub', { server: 10 }));
assert.equal(withAutoplay('https://api.aniweeb.net/embed/ani/1/1?track=sub&server=1', true), 'https://api.aniweeb.net/embed/ani/1/1?track=sub&server=1&autoplay=1');
assert.equal(withAutoplay('https://zokoanime.video/stream/anilist/1/1/sub?autoplay=0', true), 'https://zokoanime.video/stream/anilist/1/1/sub?autoplay=1', 'existing autoplay params are replaced');
assert.equal(withAutoplay('https://example.test/x', false), 'https://example.test/x?autoplay=0');

/* ---- Provider source decryption + CDN token signing ---- */
const key = new Uint8Array(32);
key.set(new TextEncoder().encode('i?LMTAx0Q6,:}50U'));
const aes = await crypto.subtle.importKey('raw', key, { name: 'AES-CBC' }, false, ['encrypt']);
const iv = new TextEncoder().encode("W0;27ToaUpl_P%'c");
const plain = new TextEncoder().encode(JSON.stringify({ file: 'https://cdn.example/aa32hex/bb32hex/stream.m3u8' }));
const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aes, plain));
assert.equal(await decryptInstantSource(Buffer.from(enc).toString('base64url')), 'https://cdn.example/aa32hex/bb32hex/stream.m3u8', 'encrypted sources decrypt back to the file URL');
assert.equal(await decryptInstantSource('!!!'), null, 'garbage never throws');

const path1 = 'a'.repeat(32), path2 = 'b'.repeat(32);
const signed = await signInstantUrl(`https://cdn.example/${path1}/${path2}/master.m3u8`);
assert.ok(/[?&]token=/.test(signed), 'tokenizable stream URLs get a token');
assert.equal(await signInstantUrl('https://cdn.example/plain.m3u8'), 'https://cdn.example/plain.m3u8', 'plain URLs pass through');
assert.equal(await signInstantUrl('https://cdn.example/master.m3u8?token=keep'), 'https://cdn.example/master.m3u8?token=keep', 'existing tokens are not duplicated');

/* ---- Seek-bar intro / outro segment marks ---- */
assert.deepEqual(segmentMarks(0, 12, 102, 1300, 1390), [], 'no duration → no marks');
assert.deepEqual(segmentMarks(NaN, 0, 90), [], 'invalid duration → no marks');
assert.deepEqual(segmentMarks(-5, 0, 90), [], 'negative duration → no marks');
assert.deepEqual(segmentMarks(1000, 100, 190, 800, 900), [
  { kind: 'intro', start: 10, end: 19 },
  { kind: 'outro', start: 80, end: 90 },
], 'intro and outro map to percentages of the media duration');
assert.deepEqual(segmentMarks(1000, 0, 90), [{ kind: 'intro', start: 0, end: 9 }], 'an intro starting at zero is kept');
assert.deepEqual(segmentMarks(100, 0, 0.5, 0, 0), [], 'sub-second spans are dropped');
assert.deepEqual(segmentMarks(100, 0, 0, 0, 0), [], 'empty spans are dropped');
assert.deepEqual(segmentMarks(100, 50, 400, -10, 0), [{ kind: 'intro', start: 50, end: 100 }], 'marks clamp to the media duration');
assert.deepEqual(segmentMarks(100, 10, 20, 90, 500), [{ kind: 'intro', start: 10, end: 20 }, { kind: 'outro', start: 90, end: 100 }], 'an outro running past the end clamps at 100%');

console.log('Player caption and enhanced playback checks passed');
