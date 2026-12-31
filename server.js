/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - local web server
 *
 * Serves the dashboard and proxies the Sales Activity Feed so the API key
 * never reaches the browser. The key is read from the SALES_FEED_API_KEY
 * environment variable or the .env file next to this script.
 *
 *   node server.js            -> http://localhost:3000
 *
 * Optional settings (.env or environment):
 *   PORT                  Port to listen on (default 3000)
 *   HOST                  Interface to bind (default 0.0.0.0, so TVs on the LAN can open it)
 *   SALES_FEED_BASE_URL   Feed server (default https://sales.129-121-113-128.sslip.io)
 *   SALES_FEED_API_KEY    The msf_... key (required for the feed)
 *   SALES_FEED_CA_FILE    PEM file of an extra certificate authority to trust for the
 *                         feed server only (e.g. a company firewall's inspection CA)
 *   SALES_FEED_PIN_SHA256 SHA-256 fingerprint of the exact certificate to accept for the
 *                         feed server when its chain is not trusted (e.g. the office
 *                         FortiGate re-signs it). Anything else is refused. Must be
 *                         updated when that certificate is replaced. Leave unset online.
 *   SALES_FEED_CONNECT_IP Office route approved by IT: connect to this IP instead of
 *                         looking up the hostname. The server's real certificate is still
 *                         verified for SALES_FEED_BASE_URL's hostname. Ignores the pin.
 *
 * No npm packages needed: Node 18+ only.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const tls = require('tls');
const net = require('net');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public'); // the website itself (also what Cloudflare serves)

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
function loadDotEnv(file) {
  const values = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith('#')) values[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (_e) { /* no .env file is fine */ }
  return values;
}

const dotEnv = loadDotEnv(path.join(ROOT, '.env'));
const setting = (name, fallback = '') => process.env[name] || dotEnv[name] || fallback;

const PORT = parseInt(setting('PORT', '3000'), 10);
const HOST = setting('HOST', '0.0.0.0');

// Free AI layer for the chatbot (Google Gemini). Key stays server-side; without
// it the browser uses its built-in engine. Get a free key at aistudio.google.com/apikey.
const GEMINI_API_KEY = setting('GEMINI_API_KEY');
const GEMINI_MODEL = setting('GEMINI_MODEL', 'gemini-2.5-flash');
// Groq is the automatic fallback when Gemini fails or its free quota is exhausted.
// Free, with much more generous limits. Get a key at https://console.groq.com/keys .
const GROQ_API_KEY = setting('GROQ_API_KEY');
const GROQ_MODEL = setting('GROQ_MODEL', 'llama-3.3-70b-versatile');
const ASSISTANT_SYSTEM = [
  "You are the \"CSBM Assistant\", a concise analyst inside Metropolitan Technologies' CSBM (copier/printer) dashboard.",
  'You are given a DATA snapshot (JSON) of the live dashboard and a QUESTION from a viewer.',
  'Answer ONLY from the DATA. Never invent or guess figures that are not in it. If the DATA does not contain the answer, say so briefly and suggest what you can show instead.',
  'All money is Sri Lankan Rupees. Format large amounts compactly, e.g. "LKR 56.7M"; smaller ones in full, e.g. "LKR 448,721". Percentages to at most one decimal.',
  'Be friendly and brief for a business reader: a short sentence, then tight bullet points. Use **bold** for key numbers. Do not output tables or code blocks.',
  'Scope is this dashboard: CSBM revenue, departments, debtors, service technicians, sales, pipeline, field sales and people. For anything clearly unrelated (weather, general trivia, etc.), reply in ONE friendly sentence that you focus on the CSBM dashboard and offer what you can show \u2014 never stay silent or leave it blank.'
].join(' ');

function readJsonBody(req, limit = 96 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { req.destroy(); reject(new Error('Body too large')); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('Invalid JSON body')); } });
    req.on('error', reject);
  });
}

function callGemini(question, context, model) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      system_instruction: { parts: [{ text: ASSISTANT_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: 'DATA (live dashboard snapshot):\n' + JSON.stringify(context) + '\n\nQUESTION: ' + question }] }],
      generationConfig: { maxOutputTokens: 800, temperature: 0.3 }
    });
    const r = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: '/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY, 'Content-Length': Buffer.byteLength(payload) },
      timeout: 12000
    }, resp => {
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (resp.statusCode !== 200) { const e = new Error('Gemini ' + resp.statusCode + ' (' + model + '): ' + text.slice(0, 160)); e.status = resp.statusCode; return reject(e); }
        try {
          const data = JSON.parse(text);
          const c = (data.candidates || [])[0] || {};
          const parts = (c.content || {}).parts || [];
          resolve(parts.map(p => p.text || '').join('').trim());
        } catch (e) { reject(new Error('Bad Gemini response')); }
      });
    });
    r.on('timeout', () => r.destroy(Object.assign(new Error('Timeout (' + model + ')'), { status: 504 })));
    r.on('error', reject);
    r.end(payload);
  });
}

function callGroq(question, context, model) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: ASSISTANT_SYSTEM },
        { role: 'user', content: 'DATA (live dashboard snapshot):\n' + JSON.stringify(context) + '\n\nQUESTION: ' + question }
      ],
      max_tokens: 800, temperature: 0.3
    });
    const r = https.request({
      hostname: 'api.groq.com',
      path: '/openai/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + GROQ_API_KEY, 'Content-Length': Buffer.byteLength(payload) },
      timeout: 12000
    }, resp => {
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (resp.statusCode !== 200) { const e = new Error('Groq ' + resp.statusCode + ' (' + model + '): ' + text.slice(0, 160)); e.status = resp.statusCode; return reject(e); }
        try {
          const data = JSON.parse(text);
          resolve(String((((data.choices || [])[0] || {}).message || {}).content || '').trim());
        } catch (e) { reject(new Error('Bad Groq response')); }
      });
    });
    r.on('timeout', () => r.destroy(Object.assign(new Error('Timeout (Groq ' + model + ')'), { status: 504 })));
    r.on('error', reject);
    r.end(payload);
  });
}

// Groq renames/retires models over time; if our ids 404, ask which models the
// key can use and pick a good general chat one.
function pickGroqModel() {
  return new Promise((resolve) => {
    const req = https.request({ hostname: 'api.groq.com', path: '/openai/v1/models', method: 'GET', headers: { 'Authorization': 'Bearer ' + GROQ_API_KEY }, timeout: 8000 }, resp => {
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('end', () => {
        try {
          if (resp.statusCode !== 200) return resolve(null);
          const ids = (JSON.parse(Buffer.concat(chunks).toString('utf8')).data || []).map(m => m && m.id).filter(Boolean);
          const bad = /whisper|tts|guard|embed|vision|audio|moderation/i;
          const chat = ids.filter(id => !bad.test(id));
          resolve(chat.find(id => /llama-3\.3-70b/i.test(id)) || chat.find(id => /70b/i.test(id)) || chat.find(id => /llama/i.test(id)) || chat[0] || null);
        } catch (e) { resolve(null); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

async function handleAssistant(req, res) {
  if (!GEMINI_API_KEY && !GROQ_API_KEY) return sendJson(res, 503, { success: false, fallback: true, error: 'AI is not configured (no GEMINI_API_KEY or GROQ_API_KEY).' });
  try {
    const body = await readJsonBody(req);
    const question = String(body.question || '').slice(0, 1000).trim();
    if (!question) return sendJson(res, 400, { success: false, error: 'question is required' });
    const context = body.context || {};
    let lastErr = 'No provider responded';

    // 1) Gemini first (free). Configured model, then stable alternates for a retired
    //    (404) or overloaded (503) model. A 429 means the quota is exhausted -> stop
    //    Gemini and let Groq take over.
    if (GEMINI_API_KEY) {
      const chain = [];
      [GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-flash-latest'].forEach(m => { if (m && !chain.includes(m)) chain.push(m); });
      for (const m of chain) {
        try {
          const answer = await callGemini(question, context, m);
          if (answer) return sendJson(res, 200, { success: true, answer, provider: 'gemini', model: m });
          lastErr = 'Empty answer (' + m + ')';
        } catch (err) {
          lastErr = err.message;
          const s = err.status || 0;
          if (s && s !== 404 && s < 500) break;
        }
      }
    }

    // 2) Groq fallback (free, generous) when Gemini failed or its quota is used up.
    if (GROQ_API_KEY) {
      const chain = [];
      [GROQ_MODEL, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].forEach(m => { if (m && !chain.includes(m)) chain.push(m); });
      let got404 = false;
      for (const m of chain) {
        try {
          const answer = await callGroq(question, context, m);
          if (answer) return sendJson(res, 200, { success: true, answer, provider: 'groq', model: m });
          lastErr = 'Empty answer (Groq ' + m + ')';
        } catch (err) {
          lastErr = err.message;
          const s = err.status || 0;
          if (s === 404) { got404 = true; continue; }
          if (s && s < 500) break;
        }
      }
      // If our known ids are all unavailable, discover a current one and retry.
      if (got404 && !process.env.GROQ_MODEL) {
        const picked = await pickGroqModel();
        if (picked) {
          try {
            const answer = await callGroq(question, context, picked);
            if (answer) return sendJson(res, 200, { success: true, answer, provider: 'groq', model: picked });
          } catch (err) { lastErr = err.message; }
        }
      }
    }

    return sendJson(res, 502, { success: false, fallback: true, error: lastErr });
  } catch (err) {
    console.error('assistant:', err.message);
    return sendJson(res, 502, { success: false, fallback: true, error: 'AI request failed' });
  }
}
const FEED_BASE = new URL(setting('SALES_FEED_BASE_URL', 'https://sales.129-121-113-128.sslip.io'));
const FEED_KEY = setting('SALES_FEED_API_KEY');
const FEED_CA_FILE = setting('SALES_FEED_CA_FILE');
const normalizePin = v => String(v || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
const FEED_PIN = normalizePin(setting('SALES_FEED_PIN_SHA256'));
if (FEED_PIN && FEED_PIN.length !== 64) {
  console.error('SALES_FEED_PIN_SHA256 must be a SHA-256 fingerprint (64 hex characters).');
  process.exit(1);
}

const FEED_CONNECT_IP = setting('SALES_FEED_CONNECT_IP');
if (FEED_CONNECT_IP && !net.isIP(FEED_CONNECT_IP)) {
  console.error('SALES_FEED_CONNECT_IP must be an IP address, for example 129.121.113.128.');
  process.exit(1);
}

if (FEED_BASE.protocol !== 'https:') {
  console.error('SALES_FEED_BASE_URL must use https:// (the key is sent with every request).');
  process.exit(1);
}

// Extra CA applies to the feed server only, on top of the normal trusted roots.
let feedAgent = new https.Agent({ keepAlive: true });
if (FEED_CA_FILE) {
  try {
    const extraCa = fs.readFileSync(path.resolve(ROOT, FEED_CA_FILE), 'utf8');
    feedAgent = new https.Agent({ keepAlive: true, ca: [...tls.rootCertificates, extraCa] });
  } catch (err) {
    console.error(`Could not read SALES_FEED_CA_FILE (${FEED_CA_FILE}): ${err.message}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------
// Upstream requests
// ---------------------------------------------------------------------------
// Pinned mode: finish the TLS handshake first, compare the server certificate's
// SHA-256 fingerprint with the pin, and only then send the request (and key)
// over that already-checked connection. A normally trusted certificate is also
// accepted, so the pin stops mattering once the firewall stops re-signing.
function connectPinned() {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: FEED_BASE.hostname,
      port: Number(FEED_BASE.port) || 443,
      servername: FEED_BASE.hostname,
      rejectUnauthorized: false,
      ALPNProtocols: ['http/1.1']
    });
    socket.setTimeout(15000, () => socket.destroy(new Error('Feed server did not answer within 15 seconds')));
    socket.once('error', reject);
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      const fingerprint = normalizePin(cert && cert.fingerprint256);
      const trusted = socket.authorized && !tls.checkServerIdentity(FEED_BASE.hostname, cert);
      if (trusted || fingerprint === FEED_PIN) {
        socket.removeListener('error', reject);
        // From here the request owns timeouts and errors; never let a late
        // socket error crash the server.
        socket.setTimeout(0);
        socket.on('error', () => {});
        return resolve(socket);
      }
      socket.destroy();
      const err = new Error(`Certificate does not match SALES_FEED_PIN_SHA256 (server sent ${cert && cert.fingerprint256}, issued by ${cert && cert.issuer && cert.issuer.CN}).`);
      err.code = 'CERT_PIN_MISMATCH';
      reject(err);
    });
  });
}

// Direct-IP mode (IT-approved office route): connect to the feed server's IP
// without naming the host in the TLS handshake, then verify the real
// certificate against the feed hostname exactly as usual. The hostname goes
// only in the encrypted Host header, which the server uses to pick the app.
async function upstreamGetViaIp(url, extraHeaders) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: FEED_CONNECT_IP,
      port: Number(FEED_BASE.port) || 443,
      path: url.pathname + url.search,
      method: 'GET',
      agent: feedAgent,
      servername: '',
      checkServerIdentity: (_ip, cert) => tls.checkServerIdentity(FEED_BASE.hostname, cert),
      headers: { Host: FEED_BASE.host, 'X-API-Key': FEED_KEY, 'Accept': '*/*', ...extraHeaders },
      timeout: 15000
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('Feed server did not answer within 15 seconds')));
    req.on('error', reject);
    req.end();
  });
}

async function upstreamGet(pathAndQuery, extraHeaders = {}) {
  const url = new URL(pathAndQuery, FEED_BASE);
  if (url.origin !== FEED_BASE.origin) throw new Error('Refusing to call another host');
  if (FEED_CONNECT_IP) return upstreamGetViaIp(url, extraHeaders);
  const pinnedSocket = FEED_PIN ? await connectPinned() : null;
  let agent = feedAgent;
  if (pinnedSocket) {
    // Single-use agent that hands the request the socket checked above.
    agent = new https.Agent({ keepAlive: false });
    agent.createConnection = () => pinnedSocket;
  }

  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      agent,
      headers: { 'X-API-Key': FEED_KEY, 'Accept': '*/*', 'Connection': pinnedSocket ? 'close' : 'keep-alive', ...extraHeaders },
      timeout: 15000
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('Feed server did not answer within 15 seconds')));
    req.on('error', reject);
  });
}

function describeNetworkError(err) {
  const code = err && err.code;
  if (code === 'CERT_PIN_MISMATCH') {
    console.error(err.message);
    return 'The feed server certificate changed and no longer matches the pinned fingerprint. Update SALES_FEED_PIN_SHA256 in .env after checking it.';
  }
  if (code === 'SELF_SIGNED_CERT_IN_CHAIN' || code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' ||
      code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      code === 'CERT_HAS_EXPIRED' || code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
    return `The feed server's HTTPS certificate is not trusted (${code}). See SALES_FEED_CA_FILE in server.js.`;
  }
  return `Could not reach the feed server (${code || err.message}).`;
}

// The feed server shares one answer for 30 s, so ask at most that often no
// matter how many screens are open. Keep the last good answer for failures.
const FEED_PATH = '/api/integrations/v1/dashboard';
const FEED_TTL_MS = 30000;
const feedCache = { body: null, fetchedAt: 0, lastError: null, retryAfter: 0, inflight: null };

async function getFeed() {
  const now = Date.now();
  if (feedCache.body && now - feedCache.fetchedAt < FEED_TTL_MS) return;
  if (now < feedCache.retryAfter) return;
  if (feedCache.inflight) return feedCache.inflight;

  feedCache.inflight = (async () => {
    try {
      const res = await upstreamGet(FEED_PATH, { Accept: 'application/json' });
      if (res.status === 200) {
        JSON.parse(res.body.toString('utf8')); // make sure it is JSON before keeping it
        feedCache.body = res.body;
        feedCache.fetchedAt = Date.now();
        feedCache.lastError = null;
        return;
      }
      const messages = {
        401: 'The API key was refused (401). Check SALES_FEED_API_KEY.',
        404: 'The feed address was not found or the feed is switched off (404).',
        429: 'Too many requests (429). Waiting 60 seconds.',
        503: 'The sales system is briefly unavailable (503).'
      };
      // A firewall block page (e.g. FortiGate web filter) comes back as HTML.
      const text = res.body.toString('utf8');
      const blocked = /web filter|web page blocked|access blocked/i.test(text);
      const category = (text.replace(/<[^>]+>/g, ' ').match(/Category\s+(.+?)\s+URL/i) || [])[1];
      feedCache.lastError = {
        status: res.status,
        message: blocked
          ? `Blocked by the office firewall web filter${category ? ` (category: ${category.trim()})` : ''}. Ask IT to allow ${FEED_BASE.hostname}.`
          : (messages[res.status] || `Feed server answered ${res.status}.`)
      };
      if (res.status === 429) feedCache.retryAfter = Date.now() + 60000;
    } catch (err) {
      feedCache.lastError = { status: 502, message: describeNetworkError(err) };
    } finally {
      feedCache.inflight = null;
    }
  })();
  return feedCache.inflight;
}

// Rep photos: keep each one for a day, keyed by the full path including ?v=.
// (Visit logs and visit photos are further down.)
const AVATAR_PATH = /^\/api\/integrations\/v1\/avatars\/[A-Za-z0-9-]{1,64}(\?v=[A-Za-z0-9_-]{1,64})?$/;
const AVATAR_TTL_MS = 24 * 60 * 60 * 1000;
const AVATAR_MAX_ENTRIES = 200;
const avatarCache = new Map();

async function getAvatar(avatarPath) {
  const hit = avatarCache.get(avatarPath);
  if (hit && Date.now() - hit.at < AVATAR_TTL_MS) return hit;
  const res = await upstreamGet(avatarPath, { Accept: 'image/*' });
  const type = String(res.headers['content-type'] || '');
  const entry = res.status === 200 && /^image\/(jpeg|png|webp)/.test(type)
    ? { status: 200, type, body: res.body, at: Date.now() }
    : { status: res.status === 200 ? 415 : res.status, at: Date.now() };
  if (entry.status === 200 || entry.status === 404) {
    avatarCache.set(avatarPath, entry);
    if (avatarCache.size > AVATAR_MAX_ENTRIES) avatarCache.delete(avatarCache.keys().next().value);
  }
  return entry;
}

// ---------------------------------------------------------------------------
// Visit logs (addendum: Monthly Visit Logs and Visit Photos)
// ---------------------------------------------------------------------------
// One rep's visits for the current Sri Lanka month, every page joined. The
// browser passes the rep's lastActivityAt from the feed as `ver`: a new visit
// changes it, so the cached list is refetched at once; otherwise it is kept
// for VISITS_TTL_MS. Many screens share one upstream request per rep.
const REP_ID = /^[A-Za-z0-9-]{1,64}$/;
const VISITS_TTL_MS = 10 * 60 * 1000;
const visitsCache = new Map(); // repId -> { ver, month, at, body, inflight }
let visitsRetryAfter = 0;

const colomboMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

async function getRepVisits(repId, ver) {
  const month = colomboMonth();
  const hit = visitsCache.get(repId);
  if (hit && hit.body && hit.month === month && hit.ver === ver && Date.now() - hit.at < VISITS_TTL_MS) return { status: 200, body: hit.body };
  if (hit && hit.inflight) return hit.inflight;
  if (Date.now() < visitsRetryAfter) return hit && hit.body ? { status: 200, body: hit.body } : { status: 429, error: 'Too many requests (429). Waiting 60 seconds.' };

  const inflight = (async () => {
    try {
      const visits = [];
      let rep = null;
      for (let page = 1; page <= 20; page++) {
        const res = await upstreamGet(`/api/integrations/v1/reps/${encodeURIComponent(repId)}/visits?month=${month}&page=${page}&limit=100`, { Accept: 'application/json' });
        if (res.status !== 200) {
          if (res.status === 429) visitsRetryAfter = Date.now() + 60000;
          const msg = { 401: 'The API key was refused (401).', 404: 'No such sales rep', 429: 'Too many requests (429).', 503: 'The sales system is briefly unavailable (503).' }[res.status] || `Visit list answered ${res.status}.`;
          return { status: res.status, error: msg };
        }
        const data = JSON.parse(res.body.toString('utf8'));
        rep = data.rep || rep;
        visits.push(...(Array.isArray(data.visits) ? data.visits : []));
        if (!data.hasMore) break;
      }
      const body = Buffer.from(JSON.stringify({ version: 'v1', month, rep, fetchedAt: new Date().toISOString(), visits }));
      visitsCache.set(repId, { ver, month, at: Date.now(), body });
      return { status: 200, body };
    } catch (err) {
      return { status: 502, error: describeNetworkError(err) };
    } finally {
      const e = visitsCache.get(repId);
      if (e && e.inflight) delete e.inflight;
    }
  })();
  visitsCache.set(repId, { ...(hit || {}), inflight });
  const out = await inflight;
  // A failure keeps showing the last good list.
  if (out.status !== 200 && hit && hit.body) return { status: 200, body: hit.body, warning: out.error };
  return out;
}

// Visit photos: only addresses the visit list handed out. Thumbnails (30-50 KB)
// are kept a day; full photos (can be megabytes) are passed straight through.
const VISIT_PHOTO_PATH = /^\/api\/integrations\/v1\/visit-photos\/[A-Za-z0-9-]{1,64}(\?v=[A-Za-z0-9_-]{1,64}(&size=thumb)?|\?size=thumb)?$/;
const thumbCache = new Map();
const THUMB_MAX_ENTRIES = 600;

async function getVisitPhoto(photoPath) {
  const isThumb = /size=thumb/.test(photoPath);
  const hit = isThumb && thumbCache.get(photoPath);
  if (hit && Date.now() - hit.at < AVATAR_TTL_MS) return hit;
  const res = await upstreamGet(photoPath, { Accept: 'image/*' });
  const type = String(res.headers['content-type'] || '');
  const entry = res.status === 200 && /^image\/(jpeg|png|webp)/.test(type)
    ? { status: 200, type, body: res.body, at: Date.now() }
    : { status: res.status === 200 ? 415 : res.status, at: Date.now() };
  if (isThumb && (entry.status === 200 || entry.status === 404)) {
    thumbCache.set(photoPath, entry);
    if (thumbCache.size > THUMB_MAX_ENTRIES) thumbCache.delete(thumbCache.keys().next().value);
  }
  return entry;
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2'
};

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function serveStatic(req, res, urlPath) {
  // Only public/index.html and public/assets are served. Everything else
  // (.env, server.js, package.json, .claude) is never served.
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (_e) { rel = ''; }
  if (rel === '/' || rel === '/index.html') rel = '/index.html';
  else if (!rel.startsWith('/assets/')) return sendJson(res, 404, { success: false, error: 'Not found' });

  const file = path.normalize(path.join(PUBLIC, rel));
  const assetsDir = path.join(PUBLIC, 'assets') + path.sep;
  if (file !== path.join(PUBLIC, 'index.html') && !file.startsWith(assetsDir)) {
    return sendJson(res, 404, { success: false, error: 'Not found' });
  }
  if (rel.split('/').some(part => part.startsWith('.'))) return sendJson(res, 404, { success: false, error: 'Not found' });

  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { success: false, error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  // AI assistant (free Gemini layer). POST only; key stays server-side.
  if (url.pathname === '/api/assistant' && req.method === 'POST') return handleAssistant(req, res);

  // Who is signed in (placeholder for a future real login; no session today).
  if (url.pathname === '/api/me') return sendJson(res, 200, { success: true, user: null });

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { success: false, error: 'Only GET is accepted' });

  try {
    if (url.pathname === '/api/sales/feed') {
      if (!FEED_KEY) return sendJson(res, 503, { success: false, error: 'SALES_FEED_API_KEY is not set on the server.' });
      await getFeed();
      if (feedCache.body) {
        res.writeHead(200, {
          'Content-Type': MIME['.json'],
          'Cache-Control': 'no-store',
          'X-Feed-Fetched-At': new Date(feedCache.fetchedAt).toISOString(),
          ...(feedCache.lastError ? { 'X-Feed-Warning': feedCache.lastError.message } : {})
        });
        return res.end(feedCache.body);
      }
      const err = feedCache.lastError || { status: 503, message: 'No data yet.' };
      return sendJson(res, err.status >= 400 ? err.status : 502, { success: false, error: err.message });
    }

    if (url.pathname === '/api/sales/avatar') {
      const avatarPath = url.searchParams.get('path') || '';
      if (!FEED_KEY || !AVATAR_PATH.test(avatarPath)) return sendJson(res, 404, { success: false, error: 'No photo' });
      const photo = await getAvatar(avatarPath);
      if (photo.status !== 200) return sendJson(res, photo.status === 404 ? 404 : 502, { success: false, error: 'No photo' });
      res.writeHead(200, { 'Content-Type': photo.type, 'Cache-Control': 'private, max-age=86400' });
      return res.end(photo.body);
    }

    if (url.pathname === '/api/sales/visits') {
      const repId = url.searchParams.get('rep') || '';
      const ver = String(url.searchParams.get('ver') || '').slice(0, 64);
      if (!FEED_KEY) return sendJson(res, 503, { success: false, error: 'SALES_FEED_API_KEY is not set on the server.' });
      if (!REP_ID.test(repId)) return sendJson(res, 400, { success: false, error: 'rep is required' });
      const out = await getRepVisits(repId, ver);
      if (out.status !== 200) return sendJson(res, out.status >= 400 ? out.status : 502, { success: false, error: out.error });
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...(out.warning ? { 'X-Feed-Warning': out.warning } : {}) });
      return res.end(out.body);
    }

    if (url.pathname === '/api/sales/visit-photo') {
      const photoPath = url.searchParams.get('path') || '';
      if (!FEED_KEY || !VISIT_PHOTO_PATH.test(photoPath)) return sendJson(res, 404, { success: false, error: 'No photo' });
      const photo = await getVisitPhoto(photoPath);
      if (photo.status !== 200) return sendJson(res, photo.status === 404 ? 404 : 502, { success: false, error: 'No photo' });
      res.writeHead(200, { 'Content-Type': photo.type, 'Cache-Control': 'private, max-age=86400' });
      return res.end(photo.body);
    }

    return serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error(err);
    return sendJson(res, 502, { success: false, error: describeNetworkError(err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Metropolitan dashboard: http://localhost:${PORT}`);
  console.log(FEED_KEY ? `Sales feed: ${FEED_BASE.origin} (key loaded)` : 'Sales feed: SALES_FEED_API_KEY not set, feed disabled');
  if (FEED_CA_FILE) console.log(`Sales feed: also trusting CA from ${FEED_CA_FILE}`);
  if (FEED_CONNECT_IP) console.log(`Sales feed: connecting via approved IP ${FEED_CONNECT_IP} (certificate verified for ${FEED_BASE.hostname})`);
  else if (FEED_PIN) console.log('Sales feed: certificate pinned (SALES_FEED_PIN_SHA256)');
});
