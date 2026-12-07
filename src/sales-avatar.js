/**
 * GET /api/sales/avatar?path=/api/integrations/v1/avatars/{id}?v=...  (called from src/worker.js)
 *
 * Fetches a rep's photo with the API key (photos need the key too, guide
 * section 5) and keeps it for a day. Only avatar paths are accepted, so this
 * can't be used to call anything else with the key.
 */

const DEFAULT_BASE = 'https://sales.129-121-113-128.sslip.io';
const AVATAR_PATH = /^\/api\/integrations\/v1\/avatars\/[A-Za-z0-9-]{1,64}(\?v=[A-Za-z0-9_-]{1,64})?$/;
const DAY = 86400;

const noPhoto = status => new Response(JSON.stringify({ success: false, error: 'No photo' }), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

export async function onRequestGet({ request, env }) {
  const key = env.SALES_FEED_API_KEY;
  const avatarPath = new URL(request.url).searchParams.get('path') || '';
  if (!key || !AVATAR_PATH.test(avatarPath)) return noPhoto(404);

  let base;
  try { base = new URL(env.SALES_FEED_BASE_URL || DEFAULT_BASE); } catch (_e) { return noPhoto(500); }
  if (base.protocol !== 'https:') return noPhoto(500);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(new URL('/__cache/sales-avatar' + avatarPath, request.url).toString());
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { 'Content-Type': hit.headers.get('Content-Type'), 'Cache-Control': `private, max-age=${DAY}` } });
  }

  try {
    const res = await fetch(new URL(avatarPath, base).toString(), {
      headers: { 'X-API-Key': key, Accept: 'image/*' },
      signal: AbortSignal.timeout(15000)
    });
    const type = res.headers.get('Content-Type') || '';
    if (res.status !== 200 || !/^image\/(jpeg|png|webp)/.test(type)) return noPhoto(res.status === 404 ? 404 : 502);
    const bytes = await res.arrayBuffer();
    if (cache) await cache.put(cacheKey, new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${DAY}` } }));
    return new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': `private, max-age=${DAY}` } });
  } catch (_err) {
    return noPhoto(502);
  }
}
