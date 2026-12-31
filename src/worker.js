/**
 * Cloudflare Worker entry point.
 *
 * - /api/sales/feed    -> sales feed, fetched with the secret key (src/sales-feed.js)
 * - /api/sales/avatar  -> rep photos, fetched with the secret key (src/sales-avatar.js)
 * - /api/sales/visits, /api/sales/visit-photo -> visit logs and photos (src/sales-visits.js)
 * - everything else    -> the website in public/ (Cloudflare static assets)
 *
 * The key lives only in Cloudflare: Settings > Variables and Secrets >
 * SALES_FEED_API_KEY (type Secret). It is never sent to browsers.
 */

import { onRequestGet as salesFeed } from './sales-feed.js';
import { onRequestGet as salesAvatar } from './sales-avatar.js';
import { onVisitsGet as salesVisits, onVisitPhotoGet as salesVisitPhoto } from './sales-visits.js';
import { onAssistantPost } from './gemini.js';

const ROUTES = {
  '/api/sales/feed': salesFeed,
  '/api/sales/avatar': salesAvatar,
  '/api/sales/visits': salesVisits,          // one rep's visits this month
  '/api/sales/visit-photo': salesVisitPhoto  // visit photo / thumbnail
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    // AI assistant (free Gemini layer). POST only; key stays server-side.
    if (pathname === '/api/assistant' && request.method === 'POST') return onAssistantPost({ request, env });

    // Sign-in placeholder for a future real login (no session today).
    if (pathname === '/api/me') return new Response(JSON.stringify({ success: true, user: null }), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

    const handler = ROUTES[pathname];
    if (handler) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(JSON.stringify({ success: false, error: 'Only GET is accepted' }), {
          status: 405, headers: { 'Content-Type': 'application/json; charset=utf-8', Allow: 'GET, HEAD' }
        });
      }
      return handler({ request, env });
    }
    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ success: false, error: 'Not found' }), {
        status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }
    return env.ASSETS.fetch(request);
  }
};
