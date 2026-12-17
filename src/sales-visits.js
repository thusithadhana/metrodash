/**
 * Visit logs and visit photos on Cloudflare (called from src/worker.js).
 * Same as server.js does on a PC (addendum: Monthly Visit Logs and Visit Photos).
 *
 *   GET /api/sales/visits?rep={repId}&ver={lastActivityAt}
 *       One rep's visits for the current Sri Lanka month, all pages joined.
 *       `ver` changes when the rep logs something, so the cached copy is
 *       replaced at once; otherwise it is kept for 10 minutes.
 *   GET /api/sales/visit-photo?path=/api/integrations/v1/visit-photos/{id}?v=...[&size=thumb]
 *       The photo or thumbnail, fetched with the key, kept for a day.
 */

const DEFAULT_BASE = 'https://sales.129-121-113-128.sslip.io';
const REP_ID = /^[A-Za-z0-9-]{1,64}$/;
const VISIT_PHOTO_PATH = /^\/api\/integrations\/v1\/visit-photos\/[A-Za-z0-9-]{1,64}(\?v=[A-Za-z0-9_-]{1,64}(&size=thumb)?|\?size=thumb)?$/;
const VISITS_SECONDS = 600;
const DAY = 86400;

const json = (status, payload) => new Response(JSON.stringify(payload), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

function baseUrl(env) {
  const base = new URL(env.SALES_FEED_BASE_URL || DEFAULT_BASE);
  if (base.protocol !== 'https:') throw new Error('SALES_FEED_BASE_URL must use https://');
  return base;
}

const colomboMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

export async function onVisitsGet({ request, env }) {
  const key = env.SALES_FEED_API_KEY;
  if (!key) return json(503, { success: false, error: 'SALES_FEED_API_KEY is not set in Cloudflare.' });
  const params = new URL(request.url).searchParams;
  const repId = params.get('rep') || '';
  const ver = String(params.get('ver') || '').slice(0, 64);
  if (!REP_ID.test(repId)) return json(400, { success: false, error: 'rep is required' });
  let base;
  try { base = baseUrl(env); } catch (e) { return json(500, { success: false, error: e.message }); }

  const month = colomboMonth();
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(new URL(`/__cache/sales-visits/${repId}/${month}/${encodeURIComponent(ver)}`, request.url).toString());
  const lastKey = new Request(new URL(`/__cache/sales-visits-last/${repId}`, request.url).toString());
  const toBrowser = (body, extra = {}) => new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return toBrowser(await hit.text());
  }

  let failure;
  try {
    const visits = [];
    let rep = null;
    for (let page = 1; page <= 10; page++) {
      const res = await fetch(new URL(`/api/integrations/v1/reps/${encodeURIComponent(repId)}/visits?month=${month}&page=${page}&limit=100`, base).toString(), {
        headers: { 'X-API-Key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(15000)
      });
      if (res.status !== 200) { failure = { status: res.status, message: `Visit list answered ${res.status}.` }; break; }
      const data = await res.json();
      rep = data.rep || rep;
      visits.push(...(Array.isArray(data.visits) ? data.visits : []));
      if (!data.hasMore) break;
    }
    if (!failure) {
      const body = JSON.stringify({ version: 'v1', month, rep, fetchedAt: new Date().toISOString(), visits });
      if (cache) {
        const entry = s => new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${s}` } });
        await cache.put(cacheKey, entry(VISITS_SECONDS));
        await cache.put(lastKey, entry(DAY));
      }
      return toBrowser(body);
    }
  } catch (err) {
    failure = { status: 502, message: `Could not reach the feed server (${err && err.message}).` };
  }
  if (cache) {
    const last = await cache.match(lastKey);
    if (last) return toBrowser(await last.text(), { 'X-Feed-Warning': failure.message });
  }
  return json(failure.status >= 400 ? failure.status : 502, { success: false, error: failure.message });
}

const noPhoto = status => json(status, { success: false, error: 'No photo' });

export async function onVisitPhotoGet({ request, env }) {
  const key = env.SALES_FEED_API_KEY;
  const photoPath = new URL(request.url).searchParams.get('path') || '';
  if (!key || !VISIT_PHOTO_PATH.test(photoPath)) return noPhoto(404);
  let base;
  try { base = baseUrl(env); } catch (_e) { return noPhoto(500); }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(new URL('/__cache/sales-visit-photo' + photoPath, request.url).toString());
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': hit.headers.get('Content-Type'), 'Cache-Control': `private, max-age=${DAY}` } });
  }
  try {
    const res = await fetch(new URL(photoPath, base).toString(), { headers: { 'X-API-Key': key, Accept: 'image/*' }, signal: AbortSignal.timeout(20000) });
    const type = res.headers.get('Content-Type') || '';
    if (res.status !== 200 || !/^image\/(jpeg|png|webp)/.test(type)) return noPhoto(res.status === 404 ? 404 : 502);
    const bytes = await res.arrayBuffer();
    if (cache) await cache.put(cacheKey, new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${DAY}` } }));
    return new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': `private, max-age=${DAY}` } });
  } catch (_err) {
    return noPhoto(502);
  }
}
