// Pages stamps the deployed commit as the unique release ID.
export const RELEASE = Object.freeze({
  id: '2026-12-neurem',
  title: 'Neurem — reliable playback',
  changes: [
    'Rebranded to Neurem with a fresh identity and updated app shell.',
    'Enhanced Instant play: loads the provider’s own subtitle tracks, intro/outro markers and raw stream when available, with the embedded player as fallback.',
    'Auto-play, auto-skip intro and a “Skip intro” button (S) in the built-in player — all under Settings → Watching.',
    'Captions now load reliably for SRT and WebVTT sources, with a clear notice when a provider blocks them.',
    'Server tabs gained an unresponsive-server watchdog with one-tap switching, restored VidNest and Zokoanime, and honest labels for servers that rarely work.',
    'Auto-next shows a short, cancellable countdown instead of jumping silently, and starts at the outro when one is known.',
  ],
});
