import { currentDevice, useLightweightEffects } from './ui/device.js';
import { recordCompletions, exportProfile, importProfile, resetProfile } from './profile.js';

// Local-first persistence. Everything lives in the browser's localStorage under the `nx:` prefix,
// so there are no accounts, no captcha and no server. Export / import JSON from Settings.

const P = 'nx:';
const listeners = new Set();

function read(key, fallback) {
  try { const v = localStorage.getItem(P + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(P + key, JSON.stringify(value)); } catch (e) { console.warn('storage full?', e); }
}
function emit(kind, detail) { listeners.forEach((fn) => { try { fn(kind, detail); } catch (e) { console.error(e); } }); }
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/* ---------------- Settings -------------------------------------------------- */
export const DEFAULT_SETTINGS = {
  theme: 'dark',          // dark | oled | light
  accent: 'violet',
  titleLang: 'romaji',    // romaji | english | native
  mangaLang: 'en',
  adultManga: false, // local opt-in, not age verification
  adultConfirmation: false,
  browseLayout: 'grid',
  readerWidth: 100,
  readerGap: 0,
  readerSpeed: 100,
  readerMode: 'vertical', // vertical | ltr | rtl
  readerFit: 'width',     // width | height | original
  readerDataSaver: false,
  readerAutoNext: true,   // auto-scroll continues into the next chapter after a short countdown
  autoNext: true,
  autoSkipIntro: false,
  aniskipEnabled: true,
  introLength: 90,         // seconds; fallback when provider/AniSkip lack markers
  captionSize: 'normal',   // small | normal | large | cinema
  captionBg: 'soft',       // soft | solid | clear
  theaterMode: false,
  instantAudio: 'sub',
  instantServer: 1,        // provider-side server number for Instant play
  instantPopupProtection: false, // opt-in: MegaPlay may refuse sandboxed playback
  aniweebAudio: 'sub',
  extraAudio: 'sub',
  vidlinkAudio: 'sub',
  anipmAudio: 'sub',
  anipmHardsub: false,
  anipmPopupProtection: false,
  babastreamAudio: 'sub',
  strmTrack: 'sub',        // strm.cx: sub | hsub | ssub | dub
  aniweebServer: 1,
  kitsuneAudio: 'sub',
  anivexaAudio: 'sub',
  hianimeAudio: 'sub',
  autoplay: true,
  reduceMotion: false,
  performanceMode: 'auto', // auto | on | off
  showCountdown: true,
  tvMode: null,           // null = auto; true / false = manual override
};
let settings = { ...DEFAULT_SETTINGS, ...read('settings', {}) };
// Previous versions used a different confirmation: require the new declaration and challenge.
if (settings.adultConfirmation !== true) settings.adultManga = false;
export const getSettings = () => settings;
export function setSetting(key, value) {
  settings = { ...settings, [key]: value };
  write('settings', settings);
  applySettings();
  emit('settings', { key, value });
}
export function applySettings() {
  const r = document.documentElement;
  r.dataset.theme = settings.theme;
  r.dataset.accent = settings.accent;
  r.dataset.captionSize = settings.captionSize || 'normal';
  r.dataset.captionBg = settings.captionBg || 'soft';
  const device = currentDevice();
  r.dataset.device = device;
  const lightweight = settings.performanceMode === 'on' || (settings.performanceMode !== 'off' && useLightweightEffects({ device, memory: navigator.deviceMemory, saveData: navigator.connection?.saveData }));
  r.dataset.performance = lightweight ? 'on' : 'off';
  r.dataset.tvMode = (settings.tvMode == null ? device === 'tv' : settings.tvMode === true) ? 'on' : 'off';
  r.classList.toggle('reduce-motion', !!settings.reduceMotion);
  const tc = { dark: '#06060c', oled: '#000000', light: '#f4f4fa' }[settings.theme] || '#06060c';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tc);
}

/* ---------------- Remembered browse preferences ------------------------------ */
let prefs = read('prefs', {});
export const getPref = (key, fallback = null) => (key in prefs ? prefs[key] : fallback);
export function setPref(key, value) {
  prefs = { ...prefs, [key]: value };
  write('prefs', prefs);
  return value;
}

/* ---------------- Library (the tracker) --------------------------------------- */
// entry = { type: 'anime'|'manga', id, title, cover, status, progress, total, score, notes, format, genres, addedAt, updatedAt }
export const STATUSES = ['current', 'planning', 'completed', 'paused', 'dropped'];
export const statusLabel = (status, type) => ({
  current: type === 'manga' ? 'Reading' : 'Watching',
  planning: type === 'manga' ? 'Plan to read' : 'Plan to watch',
  completed: 'Completed',
  paused: 'On hold',
  dropped: 'Dropped',
}[status] || status);

let library = read('library', {});
const libKey = (type, id) => `${type}:${id}`;
export const getEntry = (type, id) => library[libKey(type, id)] || null;
export const isAdultRating = (rating) => rating === 'erotica' || rating === 'pornographic';
const visibleEntry = (e) => settings.adultManga === true || !isAdultRating(e.contentRating);
export const allEntries = (type) => Object.values(library).filter((e) => (!type || e.type === type) && visibleEntry(e));
export function saveEntry(type, id, patch, base = {}) {
  const k = libKey(type, id);
  const prev = library[k];
  const now = Date.now();
  const next = {
    type, id: String(id), title: '', cover: '', status: 'planning', progress: 0, total: null, score: 0, notes: '', format: '',
    addedAt: now, ...base, ...prev, ...patch, updatedAt: now,
  };
  if (next.total && next.progress >= next.total && next.status === 'current') next.status = 'completed';
  library[k] = next;
  write('library', library);
  emit('library', { type, id, entry: next });
  return next;
}
export function removeEntry(type, id) {
  delete library[libKey(type, id)];
  write('library', library);
  emit('library', { type, id, entry: null });
}

/* ---------------- Custom Collections ----------------------------------------- */
// collections = { "Favorites": ["anime:154587", ...], ... }
let collections = read('collections', { Favorites: [], 'Rewatch Queue': [] });
export const getCollections = () => collections;
export function createCollection(name) {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean || collections[clean]) return false;
  collections = { ...collections, [clean]: [] };
  write('collections', collections);
  emit('collections', { name: clean });
  return true;
}
export function deleteCollection(name) {
  if (!collections[name]) return;
  const copy = { ...collections };
  delete copy[name];
  collections = copy;
  write('collections', collections);
  emit('collections', { name });
}
export function toggleCollectionItem(name, key) {
  if (!collections[name]) return false;
  const list = Array.isArray(collections[name]) ? [...collections[name]] : [];
  const idx = list.indexOf(key);
  const added = idx < 0;
  if (added) list.push(key); else list.splice(idx, 1);
  collections = { ...collections, [name]: list };
  write('collections', collections);
  emit('collections', { name, key, added });
  return added;
}
export function collectionsForItem(key) {
  return Object.entries(collections).filter(([, list]) => Array.isArray(list) && list.includes(key)).map(([name]) => name);
}

/* ---------------- Watch / read history ------------------------------------------ */
let history = read('history', []);
export const getHistory = (type) => history.filter((h) => (!type || h.type === type) && visibleEntry(h));
export function pushHistory(item) {
  history = history.filter((h) => !(h.type === item.type && String(h.id) === String(item.id)));
  history.unshift({ ...item, at: Date.now() });
  history = history.slice(0, 60);
  write('history', history);
  emit('history', item);
}
export function removeHistory(type, id) {
  history = history.filter((h) => !(h.type === type && String(h.id) === String(id)));
  write('history', history);
  emit('history', null);
}
export const lastHistory = (type, id) => history.find((h) => h.type === type && String(h.id) === String(id)) || null;

/* ---------------- Watched episodes / read chapters ------------------------------- */
let marks = read('marks', {}); // { 'anime:123': [1,2,3], 'manga:uuid': ['chapterId',...] }
export const getMarks = (type, id) => new Set(marks[libKey(type, id)] || []);
export function toggleMark(type, id, value, force, { award = true } = {}) {
  const k = libKey(type, id);
  const set = new Set(marks[k] || []);
  const has = set.has(value);
  const want = force == null ? !has : force;
  if (want) set.add(value); else set.delete(value);
  marks[k] = Array.from(set);
  if (want && !has && award) recordCompletions(type, id, [value]);
  write('marks', marks);
  emit('marks', { type, id, value, on: want });
  return want;
}
export function setMarks(type, id, values) {
  const previous = new Set(marks[libKey(type, id)] || []);
  marks[libKey(type, id)] = Array.from(values);
  recordCompletions(type, id, marks[libKey(type, id)].filter((value) => !previous.has(value)));
  write('marks', marks);
  emit('marks', { type, id });
}

/* ---------------- Player positions ----------------------------------------------- */
let positions = read('positions', {});
export const getPos = (key) => positions[key] || null;
export function setPos(key, pos, dur) {
  positions[key] = { pos: Math.floor(pos), dur: Math.floor(dur || 0), at: Date.now() };
  const keys = Object.keys(positions);
  if (keys.length > 300) {
    keys.sort((a, b) => positions[a].at - positions[b].at).slice(0, keys.length - 300).forEach((k) => delete positions[k]);
  }
  write('positions', positions);
}

/* ---------------- "My links" & Episode Notes ------------------------------------ */
let myLinks = read('mylinks', {});
export const getMyLink = (id, ep) => myLinks[`${id}:${ep}`] || null;
export function setMyLink(id, ep, data) {
  if (data) myLinks[`${id}:${ep}`] = data; else delete myLinks[`${id}:${ep}`];
  write('mylinks', myLinks);
  emit('mylinks', { id, ep });
}

let notes = read('notes', {});
export const getNote = (id, ep) => notes[`${id}:${ep}`] || '';
export function setNote(id, ep, text) {
  const clean = String(text || '').trim().slice(0, 1000);
  if (clean) notes[`${id}:${ep}`] = clean; else delete notes[`${id}:${ep}`];
  write('notes', notes);
  emit('notes', { id, ep });
}

/* ---------------- Search history --------------------------------------------------- */
let searches = read('searches', []);
export const getSearches = () => searches;
export function pushSearch(q) {
  q = q.trim(); if (!q) return;
  searches = [q, ...searches.filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  write('searches', searches);
}
export function clearSearches() { searches = []; write('searches', searches); }

/* ---------------- Backup ------------------------------------------------------------- */
const BACKUP_KEYS = ['settings', 'library', 'history', 'marks', 'positions', 'mylinks', 'notes', 'collections', 'searches', 'prefs'];
export function exportAll() {
  const data = { app: 'Neurem', version: 1, exportedAt: new Date().toISOString() };
  for (const k of BACKUP_KEYS) data[k] = read(k, null);
  data.profile = exportProfile();
  return data;
}
export function importAll(data, { merge = true } = {}) {
  if (!data || data.app !== 'Neurem') throw new Error('This file is not a Neurem backup.');
  if (data.settings) { settings = { ...DEFAULT_SETTINGS, ...data.settings, adultManga: false, adultConfirmation: false }; write('settings', settings); applySettings(); }
  if (data.library) { library = merge ? { ...library, ...data.library } : data.library; write('library', library); }
  if (data.history) { history = merge ? [...data.history, ...history].slice(0, 60) : data.history; write('history', history); }
  if (data.marks) {
    if (merge) for (const [k, v] of Object.entries(data.marks)) marks[k] = Array.from(new Set([...(marks[k] || []), ...v]));
    else marks = data.marks;
    write('marks', marks);
  }
  if (data.positions) { positions = merge ? { ...positions, ...data.positions } : data.positions; write('positions', positions); }
  if (data.mylinks) { myLinks = merge ? { ...myLinks, ...data.mylinks } : data.mylinks; write('mylinks', myLinks); }
  if (data.notes) { notes = merge ? { ...notes, ...data.notes } : data.notes; write('notes', notes); }
  if (data.collections && typeof data.collections === 'object') {
    if (merge) {
      for (const [c, items] of Object.entries(data.collections)) {
        if (Array.isArray(items)) collections[c] = Array.from(new Set([...(collections[c] || []), ...items]));
      }
    } else {
      collections = Object.fromEntries(Object.entries(data.collections)
        .filter(([name, items]) => String(name).trim() && Array.isArray(items))
        .map(([name, items]) => [String(name).trim().slice(0, 40), items.filter((k) => typeof k === 'string').slice(0, 500)]));
    }
    write('collections', collections);
  }
  if (data.prefs) { prefs = merge ? { ...prefs, ...data.prefs } : data.prefs; write('prefs', prefs); }
  if (data.profile) importProfile(data.profile, { merge });
  else if (data.marks && typeof data.marks === 'object') {
    for (const [key, values] of Object.entries(data.marks)) {
      const split = key.indexOf(':');
      if (split > 0 && Array.isArray(values)) recordCompletions(key.slice(0, split), key.slice(split + 1), values, { notify: false });
    }
  }
  emit('import', null);
}
export function wipeAll() {
  for (const k of BACKUP_KEYS) { try { localStorage.removeItem(P + k); } catch {} }
  resetProfile();
  settings = { ...DEFAULT_SETTINGS }; library = {}; history = []; marks = {}; positions = {}; myLinks = {}; notes = {}; collections = { Favorites: [], 'Rewatch Queue': [] }; searches = []; prefs = {};
  applySettings();
  emit('import', null);
}
