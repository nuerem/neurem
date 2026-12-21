// Build-time endpoints operated by the site maintainer, never entered by viewers.
// Leave an endpoint empty until it is securely deployed and verified.
export const PROVIDER_ENDPOINTS = Object.freeze({
  mangaGateway: 'https://nullxanime-manga-gateway.gabtestmails.workers.dev', // Restricted Asura/Vortex public JSON relay
  kitsuneApi: '', // HTTPS base ending in /api, with MKissa support
  anivexaApi: '', // HTTPS Anivexa-API deployment (14 providers, github.com/walterwhite-69/Anivexa-API)
  hianimeApi: '', // HTTPS HiAnime-API deployment (github.com/ryanwtf7/hianime-api)
  streamWorker: '', // HTTPS AnimeGG / Senshi / 4Animo / AnimeHeaven / AniZone worker
  instantProxy: '', // Optional streaming/worker.js deployment for enhanced Instant play (captions, skip intro)
  aniPub: '', // HTTPS AniPub deployment
});
