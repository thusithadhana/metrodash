/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - Sales Activity Feed client
 *
 * Polls the local server's /api/sales/feed proxy (server.js adds the API key;
 * the browser never sees it). Keeps the last good answer on screen when a
 * request fails, as the feed's integration guide asks.
 */

const SalesFeedAPI = {
  endpoint: 'api/sales/feed',
  avatarEndpoint: 'api/sales/avatar',
  pollMs: 45000,          // guide: poll every 30-60 s
  staleAfterMs: 5 * 60000, // guide: the server may repeat an answer for up to 5 min
  timerId: null,
  listeners: [],

  // Opening index.html straight from disk has no server, so no feed.
  isAvailable() {
    return typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol);
  },

  onUpdate(fn) {
    this.listeners.push(fn);
  },

  start() {
    clearTimeout(this.timerId);
    if (!this.isAvailable()) {
      this.setState({ state: 'offline', error: 'Run "npm start" to load live sales activity.' });
      return;
    }
    this.poll();
  },

  async poll() {
    let nextDelay = this.pollMs;
    try {
      const resp = await fetch(this.endpoint, { cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await resp.json().catch(() => null);
      if (resp.ok && body && body.version) {
        this.setState({ state: 'live', feed: body, error: resp.headers.get('X-Feed-Warning') || null, receivedAt: Date.now() });
      } else if (!body && (resp.ok || resp.status === 404 || resp.status === 405)) {
        // No JSON at all: this copy is on static hosting (e.g. GitHub Pages), which
        // cannot run server.js. The key must never be put in browser code instead.
        nextDelay = 5 * 60000;
        this.setState({ state: 'offline', error: 'The sales feed service is not running on this host. On Cloudflare Pages, deploy the "functions" folder and set SALES_FEED_API_KEY (see README). Locally, use "npm start".' });
      } else {
        if (resp.status === 429) nextDelay = 60000;
        this.setState({ state: 'error', error: (body && body.error) || `Feed request failed (${resp.status}).` });
      }
    } catch (_err) {
      this.setState({ state: 'error', error: 'Could not reach the dashboard server.' });
    }
    this.timerId = setTimeout(() => this.poll(), nextDelay);
  },

  // Merge into DashboardData.salesActivity, keeping the last good feed.
  setState(patch) {
    const prev = DashboardData.salesActivity || {};
    const next = { ...prev, ...patch };
    if (!patch.feed) next.feed = prev.feed || null;
    DashboardData.salesActivity = next;
    this.listeners.forEach(fn => { try { fn(next); } catch (_e) { } });
  },

  isStale(feed) {
    const t = feed && Date.parse(feed.generatedAt);
    return Number.isFinite(t) && Date.now() - t > this.staleAfterMs;
  },

  avatarSrc(avatarUrl) {
    return avatarUrl ? `${this.avatarEndpoint}?path=${encodeURIComponent(avatarUrl)}` : null;
  }
};

if (typeof window !== 'undefined') {
  window.SalesFeedAPI = SalesFeedAPI;
}
