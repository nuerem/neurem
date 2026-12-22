// Lightweight custom video player (MP4 / WebM / HLS) with keyboard control, speed, quality, captions, PiP, Theater mode & AniSkip intro/outro.
// Used for the Internet Archive library, direct provider streams and worker-extracted streams.

import { html, esc, fmtClock, clamp, $, $$ } from './util.js';
import { icon } from './ui/icons.js';
import { fetchTextWithRelay } from './api/mangaTransport.js';

let hlsPromise;
export function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  hlsPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/hls.min.js', import.meta.url).href;
    s.onload = () => resolve(window.Hls);
    s.onerror = () => reject(new Error('Could not load the HLS engine.'));
    document.head.appendChild(s);
  });
  return hlsPromise;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const isHls = (u) => /\.m3u8(\?|#|$)/i.test(u);

/** Convert an SRT file's text to WebVTT. Tolerates BOMs, short stamps and missing hours. */
export function srtToVtt(srt) {
  const body = String(srt || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/(\d{1,2}:\d{2}(?::\d{2})?)[,.](\d{1,3})/g, (_, stamp, ms) => `${stamp}.${String(ms).padEnd(3, '0')}`)
    .trim();
  if (/^WEBVTT/i.test(body)) return body;
  return `WEBVTT\n\n${body}`;
}

/** Percent spans for the intro/outro segments on the seek bar (0–100). Invalid spans are dropped. */
export function segmentMarks(duration, introStart = 0, introEnd = 0, outroStart = 0, outroEnd = 0) {
  const d = Number(duration);
  if (!Number.isFinite(d) || d <= 0) return [];
  const marks = [];
  const pct = (v) => Math.round((v / d) * 10000) / 100;
  const add = (kind, a, b) => {
    const s = Math.min(d, Math.max(0, Number(a) || 0));
    const e = Math.min(d, Math.max(0, Number(b) || 0));
    if (e - s < 1) return;
    marks.push({ kind, start: pct(s), end: pct(e) });
  };
  add('intro', introStart, introEnd);
  add('outro', outroStart, outroEnd);
  return marks;
}

function shortTag(entry) {
  const tag = (entry.lang || entry.label || '').trim();
  if (!tag) return 'CC';
  return tag.slice(0, 2).toUpperCase();
}

export function createPlayer(host, opts = {}) {
  const { src, poster, subtitle, format, crossOrigin = false, startAt = 0, onProgress, onEnded, onError, onNext, onReplay, nextLabel = '', autoplay = false, label = '',
    introStart = 0, introEnd = 0, autoSkipIntro = false, outroStart = 0, outroEnd = 0, onOutroStart, onTheaterToggle, theater = false } = opts;
  host.innerHTML = html`<div class="vp" tabindex="0" aria-label="${label || 'Video player'}">
    <video playsinline webkit-playsinline preload="metadata" ${poster ? html`poster="${poster}"` : ''}></video>
    <button type="button" class="vp-native-toggle" hidden aria-pressed="false">TV controls</button>
    <div class="vp-center"><button class="vp-bigplay" aria-label="Play">${icon('play')}</button><div class="spinner vp-spin" hidden></div></div>
    <button type="button" class="vp-unmute" hidden>${icon('volume')} Tap for sound</button>
    <button type="button" class="vp-skip" hidden>Skip intro <kbd>S</kbd></button>
    <div class="vp-seekflash" hidden aria-hidden="true"></div>
    <div class="vp-ended" hidden><div class="vp-ended-card"><b>Finished</b>${label ? html`<span class="vp-ended-note">${label}</span>` : ''}<div class="vp-ended-actions"><button type="button" class="btn sm primary" data-ended="replay">${icon('refresh')} Replay</button>${onNext ? html`<button type="button" class="btn sm" data-ended="next">${icon('skipN')} ${nextLabel || 'Next episode'}</button>` : ''}</div></div></div>
    <div class="vp-msg" hidden></div>
    <div class="vp-controls">
      <div class="vp-seek"><div class="vp-buf"></div><div class="vp-marks" aria-hidden="true"></div><input type="range" class="vp-range" min="0" max="1000" value="0" step="1" aria-label="Seek"><span class="vp-tip" hidden></span></div>
      <div class="vp-row">
        <button data-c="play" aria-label="Play / pause">${icon('play')}</button>
        <button data-c="back" aria-label="Back 10 seconds" title="-10s (J)">${icon('rewind')}</button>
        <button data-c="fwd" aria-label="Forward 10 seconds" title="+10s (L)">${icon('forward')}</button>
        <div class="vp-vol"><button data-c="mute" aria-label="Mute">${icon('volume')}</button><input type="range" class="vp-volrange" min="0" max="1" step="0.02" value="1" aria-label="Volume"></div>
        <span class="vp-time">0:00 / 0:00</span>
        <span class="spacer"></span>
        <button data-c="cc" class="vp-txt" hidden aria-label="Subtitles">CC</button>
        <button data-c="quality" class="vp-txt" hidden aria-label="Quality">Auto</button>
        <button data-c="speed" class="vp-txt" aria-label="Playback speed">1×</button>
        ${onTheaterToggle ? html`<button data-c="theater" aria-label="Theater mode" aria-pressed="${theater ? 'true' : 'false'}" title="Theater mode (T)">${icon('theater')}</button>` : ''}
        <button data-c="pip" aria-label="Picture in picture" title="Picture in picture">${icon('pip')}</button>
        <button data-c="full" aria-label="Fullscreen" title="Fullscreen (F)">${icon('fullscreen')}</button>
      </div>
    </div></div>`.toString();

  const root = $('.vp', host);
  const v = $('video', root);
  if (crossOrigin) v.crossOrigin = 'anonymous';
  const range = $('.vp-range', root), volRange = $('.vp-volrange', root), time = $('.vp-time', root), tip = $('.vp-tip', root);
  const buf = $('.vp-buf', root), spin = $('.vp-spin', root), msg = $('.vp-msg', root), big = $('.vp-bigplay', root);
  const btn = (n) => $(`[data-c="${n}"]`, root), nativeToggle = $('.vp-native-toggle', root);
  const skipBtn = $('.vp-skip', root), unmuteBtn = $('.vp-unmute', root);
  const tvMode = document.documentElement.dataset.tvMode === 'on';
  if (tvMode) { nativeToggle.hidden = false; v.preload = 'auto'; }
  let hls = null, hideT, stallT, lastSave = 0, destroyed = false, seeking = false, levels = [], levelIdx = -1, speedI = 2, mediaRecoveries = 0;
  const blobs = [];

  let vol = 1, muted = false;
  try { vol = Number(localStorage.getItem('nx:vol') ?? 1); muted = localStorage.getItem('nx:muted') === '1'; } catch { /* storage may be disabled on a TV */ }
  v.volume = Number.isFinite(vol) ? clamp(vol, 0, 1) : 1; volRange.value = v.volume;
  v.muted = muted;
  // Remember the viewer's preferred playback speed across episodes and player instances.
  try { const savedSpeed = SPEEDS.indexOf(Number(localStorage.getItem('nx:speed'))); if (savedSpeed >= 0) speedI = savedSpeed; } catch { /* storage may be disabled on a TV */ }
  const applySpeed = () => {
    try { v.defaultPlaybackRate = SPEEDS[speedI]; v.playbackRate = SPEEDS[speedI]; } catch { /* not ready */ }
    btn('speed').textContent = `${SPEEDS[speedI]}×`;
  };
  applySpeed();

  const setIcon = (b, name) => { b.innerHTML = icon(name).toString(); };
  const showMsg = (t) => { msg.hidden = !t; msg.textContent = t || ''; };
  const fail = (text) => { spin.hidden = true; showMsg(text); onError?.(text); };
  const requestPlay = (quiet = false) => {
    try {
      const result = v.play();
      if (result && typeof result.catch === 'function') result.catch(() => { if (!destroyed && !quiet && v.paused) fail('Playback could not start. Try TV controls, another source, or a compatible video format.'); });
    } catch { if (!quiet) fail('Playback could not start. Try TV controls, another source, or a compatible video format.'); }
  };
  const autoplayStart = () => {
    if (!autoplay || destroyed) return;
    const tryPlay = () => { try { return v.play(); } catch { return Promise.reject(new Error('blocked')); } };
    const result = tryPlay();
    if (!result || typeof result.catch !== 'function') return;
    result.catch(() => {
      if (destroyed) return;
      v.muted = true;
      const retry = tryPlay();
      if (retry && typeof retry.then === 'function') retry.then(() => { if (!destroyed) unmuteBtn.hidden = false; }).catch(() => {});
    });
  };
  unmuteBtn.addEventListener('click', () => {
    v.muted = false;
    try { v.volume = clamp(Math.max(v.volume, 0.6), 0, 1); } catch { /* ignore */ }
    unmuteBtn.hidden = true;
    requestPlay();
  });

  /* ----- source ----- */
  (async () => {
    try {
      if (format === 'hls' || isHls(src)) {
        if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = src;
        else {
          const Hls = await loadHls();
          if (destroyed) return;
          if (!Hls.isSupported()) throw new Error('This browser cannot play HLS streams.');
          hls = new Hls({ maxBufferLength: tvMode ? 20 : 40, enableWorker: !tvMode });
          hls.loadSource(src); hls.attachMedia(v);
          hls.on(Hls.Events.MANIFEST_PARSED, (_, d) => {
            levels = d.levels.map((l, i) => ({ i, h: l.height })).filter((l) => l.h).sort((a, b) => b.h - a.h);
            if (levels.length > 1) btn('quality').hidden = false;
          });
          hls.on(Hls.Events.ERROR, (_, d) => {
            if (!d.fatal) return;
            if (d.type === Hls.ErrorTypes.NETWORK_ERROR) fail('Network error — the stream may be blocked or expired.');
            else if (d.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries++ === 0) hls.recoverMediaError();
            else fail('This stream could not be played.');
          });
        }
      } else v.src = src;
      const tracks = Array.isArray(subtitle) ? subtitle : subtitle ? [subtitle] : [];
      for (const entry of tracks) addSubtitle(entry);
      autoplayStart();
    } catch (e) { fail(e.message); }
  })();

  /* ----- subtitles (captions) ----- */
  const subs = [];
  const syncCc = () => {
    const showing = subs.filter((s) => s.track.mode === 'showing');
    btn('cc').hidden = subs.length === 0;
    btn('cc').classList.toggle('on', showing.length > 0);
    btn('cc').textContent = showing.length > 0 ? `CC ${shortTag(showing[0])}` : 'CC';
    btn('cc').title = showing.length > 0 ? `Subtitles: ${showing[0].label}. Click to change` : 'Subtitles: off. Click to enable';
  };
  const notifySubs = (text) => {
    if (subs.length) return;
    showMsg(text);
  };
  const wantCaption = (record) => {
    record.wanted = true;
    try { if (record.track.mode !== 'showing') record.track.mode = 'showing'; } catch { /* track gone */ }
  };
  const assertCaptions = () => {
    if (destroyed) return;
    for (const s of subs) if (s.wanted && s.track.mode !== 'showing') wantCaption(s);
    syncCc();
  };
  const cycleCaptions = () => {
    if (!subs.length) return;
    const showing = subs.findIndex((s) => s.track.mode === 'showing');
    subs.forEach((s) => { s.wanted = false; s.track.mode = 'hidden'; });
    const next = showing + 1;
    if (next > 0 && next < subs.length) wantCaption(subs[next]);
    else if (next >= subs.length) { /* all off */ }
    else wantCaption(subs[0]);
    syncCc();
  };
  async function addSubtitle(entry) {
    const item = typeof entry === 'string' ? { url: entry } : { ...entry };
    if (!item.url) return;
    item.label = item.label || 'Subtitles';
    item.lang = item.lang || 'en';
    let href = item.url;
    try {
      let text = await fetchTextWithRelay(item.url);
      if (!/^\uFEFF?\s*WEBVTT/i.test(text)) text = srtToVtt(text);
      else text = text.replace(/^\uFEFF/, '');
      const b = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
      blobs.push(b);
      href = b;
    } catch {
      if (/\.srt(\?|#|$)/i.test(item.url)) {
        notifySubs('Subtitles could not be loaded (the provider blocked them).');
        return;
      }
    }
    const tr = document.createElement('track');
    tr.kind = 'subtitles'; tr.label = item.label; tr.srclang = item.lang; tr.src = href;
    tr.default = item.default !== false;
    const record = { track: tr, label: item.label, lang: item.lang, wanted: item.default !== false };
    tr.addEventListener('load', () => {
      if (record.wanted) wantCaption(record);
      syncCc();
    });
    tr.addEventListener('error', () => {
      notifySubs('Subtitles could not be loaded (the provider blocked them).');
      syncCc();
    });
    v.appendChild(tr);
    subs.push(record);
    if (record.wanted) wantCaption(record);
    syncCc();
  }
  for (const ms of [250, 900, 2200, 5000, 9000]) setTimeout(assertCaptions, ms);
  v.addEventListener('loadedmetadata', assertCaptions);
  v.addEventListener('play', assertCaptions);

  /* ----- intro / outro (provider markers + AniSkip) ----- */
  const opStart = Number.isFinite(Number(introStart)) && Number(introStart) >= 0 ? Number(introStart) : 0;
  const introLength = Number.isFinite(Number(introEnd)) && Number(introEnd) > opStart + 5 ? Number(introEnd) : 0;
  const outroAt = Number.isFinite(Number(outroStart)) && Number(outroStart) > 30 ? Number(outroStart) : 0;
  const outroFinish = Number.isFinite(Number(outroEnd)) && Number(outroEnd) > outroAt + 5 ? Number(outroEnd) : 0;
  let introDone = !introLength, outroFired = !outroAt, outroSkipped = !outroFinish;
  const activeSkipMode = () => {
    const t = v.currentTime || 0;
    if (introLength && !introDone && t >= Math.max(0.5, opStart) && t < introLength - 2) return 'intro';
    if (outroFinish && !outroSkipped && t >= outroAt && t < outroFinish - 2) return 'outro';
    return null;
  };
  const syncSkip = () => {
    const mode = activeSkipMode();
    skipBtn.hidden = !mode;
    if (mode === 'intro') skipBtn.innerHTML = 'Skip intro <kbd>S</kbd>';
    else if (mode === 'outro') skipBtn.innerHTML = 'Skip outro <kbd>S</kbd>';
  };
  const skipSegment = () => {
    const mode = activeSkipMode();
    if (mode === 'intro') {
      introDone = true;
      skipBtn.hidden = true;
      try { v.currentTime = Math.min(introLength, (v.duration || introLength) - 1); } catch { /* stream not seekable yet */ }
      bumpControls();
    } else if (mode === 'outro') {
      outroSkipped = true;
      skipBtn.hidden = true;
      try { v.currentTime = Math.min(outroFinish, (v.duration || outroFinish) - 0.5); } catch { /* stream not seekable yet */ }
      bumpControls();
    }
  };
  skipBtn.addEventListener('click', skipSegment);

  /* ----- ended overlay (replay / next episode) ----- */
  const endedEl = $('.vp-ended', root);
  let showingEnded = false;
  const showEnded = () => {
    if (!endedEl) return;
    showingEnded = true; endedEl.hidden = false; root.classList.add('show', 'is-ended');
  };
  const hideEnded = () => {
    if (!endedEl || !showingEnded) return;
    showingEnded = false; endedEl.hidden = true; root.classList.remove('is-ended');
  };
  const replay = () => {
    hideEnded();
    try { v.currentTime = 0; } catch { /* stream not seekable yet */ }
    introDone = !introLength; outroFired = !outroAt; outroSkipped = !outroFinish;
    syncSkip();
    onReplay?.();
    requestPlay();
  };
  endedEl?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ended]');
    if (!b) return;
    if (b.dataset.ended === 'replay') replay();
    else if (b.dataset.ended === 'next') { hideEnded(); onNext?.(); }
  });

  /* ----- state ----- */
  const marksEl = $('.vp-marks', root);
  const paintMarks = () => {
    if (!marksEl) return;
    const d = v.duration || 0;
    const list = segmentMarks(d, opStart, introLength, outroAt, outroFinish);
    marksEl.innerHTML = list.map((m) => `<span class="vp-mark vp-mark-${m.kind}" style="left:${m.start.toFixed(2)}%;width:${Math.max(0.5, m.end - m.start).toFixed(2)}%"></span>`).join('');
  };
  const paint = () => {
    const d = v.duration || 0, t = v.currentTime || 0;
    if (!seeking && d) range.value = (t / d) * 1000;
    range.style.setProperty('--p', `${d ? (t / d) * 100 : 0}%`);
    time.textContent = `${fmtClock(t)} / ${fmtClock(d)}`;
    if (v.buffered.length && d) buf.style.width = `${(v.buffered.end(v.buffered.length - 1) / d) * 100}%`;
  };
  const playing = () => !v.paused && !v.ended;
  const syncPlay = () => {
    const p = playing();
    setIcon(btn('play'), p ? 'pause' : 'play');
    root.classList.toggle('playing', p);
    big.hidden = p;
    if (p) bumpControls(); else { root.classList.add('show'); }
  };
  v.addEventListener('loadedmetadata', () => {
    if (startAt > 5 && startAt < v.duration - 15) v.currentTime = startAt;
    if (introLength && (v.currentTime || 0) >= introLength - 2) introDone = true;
    applySpeed(); paintMarks(); paint(); syncSkip();
  });
  v.addEventListener('durationchange', paintMarks);
  v.addEventListener('timeupdate', () => {
    paint();
    const t = v.currentTime || 0;
    if (introLength && !introDone && autoSkipIntro && t >= Math.max(1, opStart) && t < introLength - 3) skipSegment();
    else syncSkip();
    if (outroAt && !outroFired && t >= outroAt) { outroFired = true; onOutroStart?.(); }
    if (Date.now() - lastSave > 5000 && v.duration) { lastSave = Date.now(); onProgress?.(v.currentTime, v.duration); }
  });
  v.addEventListener('progress', paint);
  v.addEventListener('play', () => { hideEnded(); applySpeed(); syncPlay(); }); v.addEventListener('pause', () => { clearTimeout(stallT); spin.hidden = true; syncPlay(); if (v.duration) onProgress?.(v.currentTime, v.duration); });
  v.addEventListener('ended', () => { syncPlay(); showEnded(); onProgress?.(v.duration, v.duration); onEnded?.(); });
  v.addEventListener('waiting', () => {
    spin.hidden = false; clearTimeout(stallT);
    stallT = setTimeout(() => { if (!destroyed && !v.paused) showMsg('Still buffering. Try another source or a lower quality. Some TVs cannot play every video format.'); }, 12000);
  });
  v.addEventListener('playing', () => { hideEnded(); clearTimeout(stallT); spin.hidden = true; showMsg(''); if (!v.muted) unmuteBtn.hidden = true; });
  v.addEventListener('canplay', () => { clearTimeout(stallT); spin.hidden = true; });
  v.addEventListener('error', () => {
    if (hls) return;
    fail(v.error?.code === 4 ? 'This file or format can’t be played (it may be blocked from other websites).' : 'Playback error.');
  });
  v.addEventListener('volumechange', () => {
    setIcon(btn('mute'), v.muted || v.volume === 0 ? 'mute' : 'volume');
    volRange.value = v.muted ? 0 : v.volume;
    if (!v.muted) unmuteBtn.hidden = true;
    try { localStorage.setItem('nx:vol', String(v.volume)); localStorage.setItem('nx:muted', v.muted ? '1' : '0'); } catch { /* storage may be disabled */ }
  });

  /* ----- seek tooltip ----- */
  const seekWrap = $('.vp-seek', root);
  seekWrap.addEventListener('mousemove', (e) => {
    const d = v.duration || 0;
    if (!d) { tip.hidden = true; return; }
    const rect = range.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / (rect.width || 1), 0, 1);
    tip.textContent = fmtClock(frac * d);
    tip.style.left = `${frac * 100}%`;
    tip.hidden = false;
  });
  seekWrap.addEventListener('mouseleave', () => { tip.hidden = true; });

  /* ----- controls ----- */
  const toggle = () => (v.paused ? requestPlay() : v.pause());
  const skip = (s) => { try { v.currentTime = clamp(v.currentTime + s, 0, v.duration || 1e9); } catch { showMsg('The stream is not ready to seek yet.'); } bumpControls(); };
  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else { const request = (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root); request?.catch?.(() => {}); }
  };
  const bumpControls = () => {
    root.classList.add('show'); clearTimeout(hideT);
    if (playing()) hideT = setTimeout(() => root.classList.remove('show'), 2600);
  };
  big.addEventListener('click', toggle);
  v.addEventListener('click', () => { if (Date.now() < suppressClickUntil) return; if (!v.controls) toggle(); });
  const setNativeControls = (enabled) => {
    v.controls = enabled; v.tabIndex = enabled ? 0 : -1; root.classList.toggle('native-controls', enabled);
    nativeToggle.setAttribute('aria-pressed', String(enabled)); nativeToggle.textContent = enabled ? 'App controls' : 'TV controls';
    if (tvMode) (enabled ? v : root).focus({ preventScroll: true });
  };
  nativeToggle.addEventListener('click', () => setNativeControls(!v.controls));
  v.addEventListener('dblclick', fullscreen);
  root.addEventListener('mousemove', bumpControls);
  root.addEventListener('touchstart', bumpControls, { passive: true });

  /* ----- touch gestures: double-tap left/right seeks ∓10s; single tap toggles play ----- */
  const seekFlash = $('.vp-seekflash', root);
  let flashT = null, lastTap = null, tapTimer = null, suppressClickUntil = 0, touchStart = null;
  const flashSeek = (text) => {
    if (!seekFlash) return;
    seekFlash.textContent = text;
    seekFlash.hidden = false;
    seekFlash.classList.remove('pop');
    void seekFlash.offsetWidth;
    seekFlash.classList.add('pop');
    clearTimeout(flashT);
    flashT = setTimeout(() => { seekFlash.hidden = true; seekFlash.classList.remove('pop'); }, 720);
  };
  const touchInControls = (target) => !!target?.closest?.('.vp-controls, .vp-skip, .vp-unmute, .vp-ended, .vp-native-toggle');
  root.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) { lastTap = null; clearTimeout(tapTimer); tapTimer = null; touchStart = null; return; }
    const t = e.touches[0];
    touchStart = { x: t.clientX, y: t.clientY, ignore: touchInControls(e.target) || v.controls };
  }, { passive: true });
  root.addEventListener('touchend', (e) => {
    const start = touchStart; touchStart = null;
    if (!start || start.ignore || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - start.x) > 14 || Math.abs(t.clientY - start.y) > 14) { lastTap = null; return; }
    const now = Date.now();
    suppressClickUntil = now + 800;
    const rect = root.getBoundingClientRect();
    const side = t.clientX < rect.left + rect.width / 2 ? -1 : 1;
    if (lastTap && now - lastTap.at < 340 && lastTap.side === side) {
      clearTimeout(tapTimer); tapTimer = null; lastTap = null;
      skip(side * 10);
      flashSeek(`${side < 0 ? '−' : '+'}10s`);
      return;
    }
    lastTap = { at: now, side };
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => { tapTimer = null; lastTap = null; if (!destroyed) toggle(); }, 300);
  }, { passive: true });
  root.addEventListener('mouseleave', () => { if (playing()) root.classList.remove('show'); });
  range.addEventListener('input', () => { seeking = true; if (v.duration) { try { v.currentTime = (range.value / 1000) * v.duration; paint(); } catch { showMsg('The stream is not ready to seek yet.'); } } });
  range.addEventListener('change', () => { seeking = false; });
  volRange.addEventListener('input', () => { v.muted = false; v.volume = Number(volRange.value); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const c = b.dataset.c;
    if (c === 'play') toggle();
    else if (c === 'back') skip(-10);
    else if (c === 'fwd') skip(10);
    else if (c === 'mute') v.muted = !v.muted;
    else if (c === 'full') fullscreen();
    else if (c === 'theater' && onTheaterToggle) { const next = onTheaterToggle(); b.setAttribute('aria-pressed', String(!!next)); }
    else if (c === 'pip') { if (document.pictureInPictureElement) document.exitPictureInPicture(); else v.requestPictureInPicture?.().catch(() => {}); }
    else if (c === 'speed') { speedI = (speedI + 1) % SPEEDS.length; applySpeed(); try { localStorage.setItem('nx:speed', String(SPEEDS[speedI])); } catch { /* storage may be disabled */ } }
    else if (c === 'cc') cycleCaptions();
    else if (c === 'quality' && hls) {
      const order = [-1, ...levels.map((l) => l.i)];
      levelIdx = order[(order.indexOf(levelIdx) + 1) % order.length];
      hls.currentLevel = levelIdx;
      b.textContent = levelIdx === -1 ? 'Auto' : `${levels.find((l) => l.i === levelIdx).h}p`;
    }
  });
  if (!document.pictureInPictureEnabled) btn('pip').hidden = true;
  const onFullscreen = () => root.classList.toggle('is-full', document.fullscreenElement === root);
  document.addEventListener('fullscreenchange', onFullscreen);

  const onKey = (e) => {
    const t = e.target;
    if (e.defaultPrevented || (t !== document.body && t !== root && t !== v)) return;
    if (t === v && v.controls) {
      if (tvMode && (['Escape', 'BrowserBack', 'GoBack'].includes(e.key) || [461, 10009].includes(e.keyCode))) { e.preventDefault(); setNativeControls(false); }
      return;
    }
    if (t === document.body && document.documentElement.dataset.tvMode === 'on' && /^Arrow/.test(e.key)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById('palette') || document.getElementById('shortcuts') || document.getElementById('scene-search')) return;
    const codes = { 13: 'enter', 415: 'mediaplay', 19: 'mediapause', 179: 'mediaplaypause', 412: 'mediarewind', 417: 'mediafastforward' };
    const k = (e.key && e.key !== 'Unidentified' ? e.key : codes[e.keyCode] || '').toLowerCase();
    let used = true;
    if (k === ' ' || k === 'k' || k === 'mediaplaypause' || (k === 'enter' && tvMode && (t === root || t === v))) toggle();
    else if (k === 'mediaplay') requestPlay();
    else if (k === 'mediapause') v.pause();
    else if (k === 'mediarewind') skip(-10);
    else if (k === 'mediafastforward') skip(10);
    else if (k === 'arrowleft') skip(-5);
    else if (k === 'arrowright') skip(5);
    else if (k === 'j') skip(-10);
    else if (k === 'l') skip(10);
    else if (k === 's' && !skipBtn.hidden) skipSegment();
    else if (k === 't' && onTheaterToggle) onTheaterToggle();
    else if (k === 'arrowup') { v.volume = clamp(v.volume + 0.05, 0, 1); }
    else if (k === 'arrowdown') { v.volume = clamp(v.volume - 0.05, 0, 1); }
    else if (k === 'm') v.muted = !v.muted;
    else if (k === 'c') cycleCaptions();
    else if (k === 'f') fullscreen();
    else if (k >= '0' && k <= '9' && v.duration) v.currentTime = (Number(k) / 10) * v.duration;
    else used = false;
    if (used) { e.preventDefault(); bumpControls(); }
  };
  document.addEventListener('keydown', onKey);

  syncPlay(); root.classList.add('show');

  return {
    video: v,
    skipIntro: skipSegment,
    destroy() {
      destroyed = true;
      clearTimeout(hideT); clearTimeout(stallT); clearTimeout(flashT); clearTimeout(tapTimer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (v.duration) onProgress?.(v.currentTime, v.duration);
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch {}
      hls?.destroy();
      blobs.forEach((b) => URL.revokeObjectURL(b));
      if (document.fullscreenElement === root) document.exitFullscreen?.();
    },
  };
}
