// Build-time endpoints operated by the site maintainer, never entered by viewers.
// Leave an endpoint empty until it is securely deployed and verified.
export const PROVIDER_ENDPOINTS = Object.freeze({
  mangaGateway: 'https://nullxanime-manga-gateway.gabtestmails.workers.dev', // Restricted Asura/Vortex public JSON relay
  kitsuneApi: '', // HTTPS base ending in /api, with MKissa support
  streamWorker: '', // HTTPS AnimeGG / Senshi worker
  instantProxy: '', // Optional streaming/worker.js deployment for enhanced Instant play (captions, skip intro)
  aniPub: '', // HTTPS AniPub deployment
});
