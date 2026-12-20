// Provider JSON transport. Order of attempts:
//   1. direct fetch (works when the provider sends CORS headers)
//   2. the maintainer-operated gateway, when configured
//   3. public CORS relays (verified fallbacks so reading works with no deployment)
// Caption text uses the same relay idea via fetchTextWithRelay.
import { PROVIDER_ENDPOINTS } from '../config.js';
import { requestTimeout } from '../util.js';

// Public CORS relays. The jina relay wraps responses in a markdown envelope;
// unwrapJSON recovers the JSON body from it.
const RELAY_ALLORIGINS = (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`;
const RELAY_JINA = (u) => `https://r.jina.ai/${u}`;
const PUBLIC_RELAYS = Object.freeze([RELAY_ALLORIGINS, RELAY_JINA]);

function unwrapJSON(text) {
  let t = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!t) throw new Error('Empty relay response');
  const marker = t.search(/markdown content:/i);
  if (marker >= 0) t = t.slice(t.indexOf(':', marker) + 1).trim();
  try { return JSON.parse(t); }
  catch {
    // Envelope or padding around the payload: salvage the outermost object.
    const first = t.indexOf('{'), last = t.lastIndexOf('}');
    if (first >= 0 && last > first) return JSON.parse(t.slice(first, last + 1));
    throw new Error('Invalid provider response');
  }
}

async function fetchText(url, timeout, accept = 'application/json, text/plain, */*') {
  const response = await fetch(url, { credentials: 'omit', headers: { Accept: accept }, signal: requestTimeout(timeout) });
  if (!response.ok) {
    const err = new Error(`HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }
  return response.text();
}

// HTTP statuses worth retrying through a relay (fresh IP / different vantage).
const RELAYABLE = (error) => !Number.isFinite(error.status) || [403, 429, 502, 503, 520, 521, 522, 523, 524, 525, 526, 530].includes(error.status);

/**
 * Fetch `url` as JSON, retrying through public CORS relays when the provider
 * blocks cross-origin reads or rate-limits this client. Returns the parsed
 * object or throws the most meaningful error.
 */
export async function relayJSON(url, { timeout = 15000, relays = PUBLIC_RELAYS } = {}) {
  let firstError;
  try { return unwrapJSON(await fetchText(url, timeout)); }
  catch (error) { firstError = error; }
  if (!RELAYABLE(firstError)) throw firstError;
  let lastError = firstError;
  for (const build of relays) {
    try { return unwrapJSON(await fetchText(build(url), 12000)); }
    catch (error) { lastError = error; }
  }
  // Prefer the provider's own HTTP status over a relay failure — it is the
  // meaningful signal for callers that map `HTTP 404` etc. to friendly text.
  throw (firstError && Number.isFinite(firstError.status)) ? firstError : (lastError || new Error('Connection failed'));
}

/**
 * Fetch `url` as plain text (captions), retrying through the raw CORS relay.
 * The jina relay is skipped: its markdown envelope corrupts VTT payloads.
 */
export async function fetchTextWithRelay(url, { timeout = 12000 } = {}) {
  let firstError;
  try { return await fetchText(url, timeout, '*/*'); }
  catch (error) { firstError = error; }
  if (!RELAYABLE(firstError)) throw firstError;
  try { return await fetchText(RELAY_ALLORIGINS(url), 12000, '*/*'); }
  catch (error) { if (Number.isFinite(firstError.status)) throw firstError; throw error; }
  throw firstError || new Error('Connection failed');
}

export async function mangaJSON(source, url, path) {
  const attempts = [url];
  try {
    const gateway = new URL(PROVIDER_ENDPOINTS.mangaGateway);
    if (gateway.protocol === 'https:' && !gateway.username && !gateway.password && !gateway.search && !gateway.hash) {
      attempts.push(`${gateway.href.replace(/\/$/, '')}/${source}${path}`);
    }
  } catch { /* no deployed gateway */ }
  let lastError;
  for (const endpoint of attempts) {
    try {
      // Public relays wrap the original provider URL only — never the gateway.
      return await relayJSON(endpoint, { timeout: attempts.length > 1 ? 8000 : 15000, relays: endpoint === url ? PUBLIC_RELAYS : [] });
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('Connection failed');
}
