// Free streaming directory and carousel helper checks (no browser needed).
import assert from 'node:assert/strict';
import { FREE_STREAM_SERVICES, ACCESS, freeService, freeStreamLinks, headlineFreeLinks } from '../js/data/freeStreams.js';
import { pageStep, scrollByPage, revealInTrack, syncTrack } from '../js/ui/scrollRail.js';

/* ---------- data ---------- */
assert.ok(FREE_STREAM_SERVICES.length >= 12, 'expected a broad free-source directory');
const ids = new Set(FREE_STREAM_SERVICES.map((service) => service.id));
assert.equal(ids.size, FREE_STREAM_SERVICES.length, 'service ids must be unique');
for (const service of FREE_STREAM_SERVICES) {
  assert.ok(service.label && service.note && service.region, `${service.id} needs label, note and region`);
  assert.ok(Object.values(ACCESS).includes(service.access), `${service.id} has an unknown access type`);
  assert.match(service.color, /^#[0-9a-f]{6}$/i, `${service.id} needs a hex colour`);
  assert.equal(service.search('Cowboy Bebop'), service.search('Cowboy Bebop'), 'search links must be deterministic');
}
assert.equal(freeService('tubi').label, 'Tubi');
assert.equal(freeService('nope'), null);

const links = freeStreamLinks('  Frieren  ');
assert.equal(links.length, FREE_STREAM_SERVICES.length);
assert.ok(links.every((link) => link.url.includes(encodeURIComponent('Frieren'))), 'every link should carry the title');
assert.deepEqual(freeStreamLinks('   '), [], 'blank titles produce no links');

// The archive entry stays in-app and is URL-encoded.
const archive = links.find((link) => link.id === 'archive');
assert.ok(archive.url.startsWith('#/free?q='));

// Headline links lead with the widest-reach services.
const headline = headlineFreeLinks('One Piece');
assert.equal(headline.length, 5);
assert.equal(headline[0].id, 'crunchyroll');

/* ---------- carousel maths ---------- */
const track = { clientWidth: 400, scrollWidth: 1600, scrollLeft: 0, scrollTo: ({ left }) => { track.scrollLeft = left; } };
track.scrollTo = ({ left }) => { track.scrollLeft = left; };
assert.ok(pageStep(track) > 300 && pageStep(track) <= 400, 'a page should be most of the visible track');
assert.equal(pageStep({ clientWidth: 0 }), 0);

scrollByPage(track, 1);
assert.ok(track.scrollLeft > 0, 'right moves forward');
const forward = track.scrollLeft;
scrollByPage(track, -1);
assert.equal(track.scrollLeft, 0, 'left moves back');
track.scrollLeft = track.scrollWidth;
scrollByPage(track, 1);
assert.equal(track.scrollLeft, 1200, 'never scrolls past the last page');
assert.ok(forward === track.scrollLeft || forward > 0);

/* ---------- reveal + sync without a DOM ---------- */
const moves = [];
const fakeTrack = { clientWidth: 300, scrollLeft: 0, scrollTo: ({ left }) => moves.push(left) };
revealInTrack(fakeTrack, { offsetLeft: 500, offsetWidth: 80 });
assert.deepEqual(moves, [500 + 80 - 300 + 12], 'a card to the right scrolls into view');
revealInTrack(fakeTrack, { offsetLeft: 0, offsetWidth: 80 });
assert.equal(moves.length, 1, 'a visible card does not move the track');

const prev = { disabled: false, classList: { toggle: () => {} } };
const next = { disabled: false, classList: { toggle: () => {} } };
const parent = { querySelector: (selector) => (selector.includes('prev') ? prev : next) };
syncTrack({ parentElement: parent, clientWidth: 200, scrollWidth: 900, scrollLeft: 0 });
assert.equal(prev.disabled, true, 'prev is disabled at the start');
assert.equal(next.disabled, false, 'next stays enabled');
syncTrack({ parentElement: parent, clientWidth: 200, scrollWidth: 900, scrollLeft: 700 });
assert.equal(prev.disabled, false);
assert.equal(next.disabled, true, 'next is disabled at the end');
syncTrack({ parentElement: parent, clientWidth: 200, scrollWidth: 200, scrollLeft: 0 });
assert.equal(prev.disabled && next.disabled, true, 'no overflow disables both arrows');

console.log('Free streaming and carousel checks passed');
