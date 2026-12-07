/**
 * GET /api/sales/feed on Cloudflare (called from src/worker.js)
 *
 * Does on Cloudflare what server.js does on a PC: calls the Sales Activity Feed
 * with the API key and returns the JSON, so the key never reaches browsers.
 *
 * Set in Cloudflare > Workers & Pages > this Worker > Settings > Variables and Secrets:
 *   SALES_FEED_API_KEY   (type: Secret)  the msf_... key           - required
 *   SALES_FEED_BASE_URL  (type: Text)    default below              - optional
 */

const DEFAULT_BASE = 'https://sales.129-121-113-128.sslip.io';
const FEED_PATH = '/api/integrations/v1/dashboard';
const FRESH_SECONDS = 30;      // the feed shares one answer for 30 s (guide, section 7)
const LAST_GOOD_SECONDS = 3600; // keep the last good answer for failures (guide, section 4)

const json = (status, payload) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

// Browsers must never cache the feed; Cloudflare's own cache may.
function toBrowser(body, extraHeaders = {}) {
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders }
  });
}

function cacheEntry(body, seconds) {
  return new Response(body, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${seconds}` }
  });
}

function describeFailure(status, text, host) {
  const messages = {
    401: 'The API key was refused (401). Check SALES_FEED_API_KEY in Cloudflare.',
    404: 'The feed address was not found or the feed is switched off (404).',
    429: 'Too many requests (429). Waiting 60 seconds.',
    503: 'The sales system is briefly unavailable (503).'
  };
  if (/web filter|web page blocked|access blocked/i.test(text || '')) return `Blocked by a firewall web filter. Allow ${host}.`;
  return messages[status] || `Feed server answered ${status}.`;
}

export async function onRequestGet({ request, env }) {
  const key = env.SALES_FEED_API_KEY;
  if (!key) return json(503, { success: false, error: 'SALES_FEED_API_KEY is not set in Cloudflare (Settings > Variables and Secrets).' });

  let base;
  try { base = new URL(env.SALES_FEED_BASE_URL || DEFAULT_BASE); } catch (_e) { return json(500, { success: false, error: 'SALES_FEED_BASE_URL is not a valid address.' }); }
  if (base.protocol !== 'https:') return json(500, { success: false, error: 'SALES_FEED_BASE_URL must use https://' });

  // Cache API is not available everywhere (e.g. local tests); work without it.
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const freshKey = new Request(new URL('/__cache/sales-feed/fresh', request.url).toString());
  const lastKey = new Request(new URL('/__cache/sales-feed/last-good', request.url).toString());

  if (cache) {
    const hit = await cache.match(freshKey);
    if (hit) return toBrowser(await hit.text());
  }

  let failure;
  try {
    const res = await fetch(new URL(FEED_PATH, base).toString(), {
      headers: { 'X-API-Key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000)
    });
    const text = await res.text();
    if (res.status === 200) {
      JSON.parse(text); // only keep real JSON
      if (cache) {
        await cache.put(freshKey, cacheEntry(text, FRESH_SECONDS));
        await cache.put(lastKey, cacheEntry(text, LAST_GOOD_SECONDS));
      }
      return toBrowser(text);
    }
    failure = { status: res.status, message: describeFailure(res.status, text, base.hostname) };
  } catch (err) {
    failure = { status: 502, message: `Could not reach the feed server (${err && (err.name === 'TimeoutError' ? 'timeout' : err.message)}).` };
  }

  // Keep the last good answer on screen, flagged with a warning.
  if (cache) {
    const last = await cache.match(lastKey);
    if (last) return toBrowser(await last.text(), { 'X-Feed-Warning': failure.message });
  }
  return json(failure.status >= 400 ? failure.status : 502, { success: false, error: failure.message });
}
