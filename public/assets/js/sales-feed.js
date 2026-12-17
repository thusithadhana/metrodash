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

/**
 * Visit logs (addendum: Monthly Visit Logs and Visit Photos).
 *
 * After every feed update, asks the server for the visits of each rep whose
 * lastActivityAt changed (a new visit or call), and refreshes the others every
 * 10 minutes so approvals and edits show up. The server caches per rep, so
 * many screens cost one upstream request. Results land in
 * DashboardData.salesVisits and listeners hear once per round.
 */
const VisitStore = {
  endpoint: 'api/sales/visits',
  photoEndpoint: 'api/sales/visit-photo',
  refreshMs: 10 * 60000,
  concurrency: 4,
  byRep: new Map(),   // repId -> { ver, at, visits: [] }
  version: 0,
  listeners: [],
  running: false,
  again: false,

  onUpdate(fn) { this.listeners.push(fn); },

  async sync(feed) {
    if (!feed || !Array.isArray(feed.reps) || !SalesFeedAPI.isAvailable()) return;
    if (this.running) { this.again = true; return; }
    this.running = true;
    const now = Date.now();
    const due = feed.reps.filter(r => {
      const have = this.byRep.get(r.id);
      return !have || have.ver !== (r.lastActivityAt || '') || now - have.at > this.refreshMs;
    });
    let changed = false;
    const queue = [...due];
    const worker = async () => {
      while (queue.length) {
        const r = queue.shift();
        const ver = r.lastActivityAt || '';
        try {
          const resp = await fetch(`${this.endpoint}?rep=${encodeURIComponent(r.id)}&ver=${encodeURIComponent(ver)}`, { cache: 'no-store', headers: { Accept: 'application/json' } });
          if (resp.status === 429) { queue.length = 0; break; }
          const body = await resp.json().catch(() => null);
          if (resp.ok && body && Array.isArray(body.visits)) {
            const prev = this.byRep.get(r.id);
            const sig = JSON.stringify(body.visits);
            if (!prev || prev.sig !== sig) changed = true;
            this.byRep.set(r.id, { ver, at: Date.now(), sig, visits: body.visits.map(v => ({ ...v, repId: r.id, repName: (body.rep && body.rep.name) || r.name, repAvatarUrl: r.avatarUrl || null })) });
          } else if (resp.status === 404) {
            // Rep no longer active for visit logs: show nothing, do not retry this round.
            if (this.byRep.has(r.id)) changed = true;
            this.byRep.set(r.id, { ver, at: Date.now(), sig: '[]', visits: [] });
          }
        } catch (_e) { /* keep what we had; retried next round */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, queue.length) }, worker));
    // Reps that left the feed disappear from the map.
    const ids = new Set(feed.reps.map(r => r.id));
    for (const id of [...this.byRep.keys()]) if (!ids.has(id)) { this.byRep.delete(id); changed = true; }
    this.running = false;
    if (changed) this.publish();
    if (this.again) { this.again = false; this.sync((DashboardData.salesActivity || {}).feed); }
  },

  publish() {
    this.version++;
    const all = [];
    this.byRep.forEach(e => all.push(...e.visits));
    all.sort((a, b) => String(b.loggedAt).localeCompare(String(a.loggedAt)));
    DashboardData.salesVisits = { version: this.version, visits: all };
    this.listeners.forEach(fn => { try { fn(); } catch (_e) { } });
  },

  // The visit a feed "visit" entry refers to: same rep, logged within 2 minutes.
  matchActivity(repId, at) {
    const e = this.byRep.get(repId);
    const t = Date.parse(at);
    if (!e || !Number.isFinite(t)) return null;
    let best = null, bestGap = 120001;
    for (const v of e.visits) {
      const gap = Math.abs(Date.parse(v.loggedAt) - t);
      if (gap < bestGap) { best = v; bestGap = gap; }
    }
    return best;
  },

  // Use the addresses from the visit list as they are (addendum, section 2).
  photoSrc(url) {
    return url ? `${this.photoEndpoint}?path=${encodeURIComponent(url)}` : null;
  }
};

SalesFeedAPI.onUpdate(s => { if (s && s.feed) VisitStore.sync(s.feed); });

if (typeof window !== 'undefined') {
  window.SalesFeedAPI = SalesFeedAPI;
  window.VisitStore = VisitStore;
}
