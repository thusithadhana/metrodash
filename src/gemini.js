/**
 * Free AI layer for the CSBM assistant, via Google's Gemini API.
 *
 * The API key lives only on the server (Cloudflare secret GEMINI_API_KEY) and is
 * never sent to the browser. Without a key this returns 503 {fallback:true} and
 * the browser keeps using its built-in deterministic engine.
 *
 * The browser only calls this for questions its own engine could NOT answer, so
 * the common questions stay instant and free and Gemini's free tier is plenty.
 * Get a free key at https://aistudio.google.com/apikey (Google AI Studio).
 */

const SYSTEM = [
  "You are the \"CSBM Assistant\", a concise analyst inside Metropolitan Technologies' CSBM (copier/printer) dashboard.",
  'You are given a DATA snapshot (JSON) of the live dashboard and a QUESTION from a viewer.',
  'Answer ONLY from the DATA. Never invent or guess figures that are not in it. If the DATA does not contain the answer, say so briefly and suggest what you can show instead.',
  'All money is Sri Lankan Rupees. Format large amounts compactly, e.g. "LKR 56.7M"; smaller ones in full, e.g. "LKR 448,721". Percentages to at most one decimal.',
  'Be friendly and brief for a business reader: a short sentence, then tight bullet points. Use **bold** for key numbers. Do not output tables or code blocks.',
  'Scope is this dashboard: CSBM revenue, departments, debtors, service technicians, sales, pipeline, field sales and people. Politely decline anything unrelated.'
].join(' ');

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

function extractText(data) {
  try {
    var c = (data.candidates || [])[0] || {};
    var parts = (c.content || {}).parts || [];
    return parts.map(function (p) { return p.text || ''; }).join('').trim();
  } catch (e) { return ''; }
}

export async function onAssistantPost({ request, env }) {
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const key = env.GEMINI_API_KEY;
  if (!key) return json(503, { success: false, fallback: true, error: 'AI is not configured (GEMINI_API_KEY not set).' });

  let body;
  try { body = await request.json(); } catch (e) { return json(400, { success: false, error: 'Invalid JSON body' }); }
  const question = String((body && body.question) || '').slice(0, 1000).trim();
  if (!question) return json(400, { success: false, error: 'question is required' });
  const model = env.GEMINI_MODEL || 'gemini-2.0-flash';

  try {
    const r = await fetch(ENDPOINT + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: 'DATA (live dashboard snapshot):\n' + JSON.stringify(body.context || {}) + '\n\nQUESTION: ' + question }] }],
        generationConfig: { maxOutputTokens: 800, temperature: 0.3 }
      })
    });
    if (!r.ok) {
      const t = await r.text();
      return json(502, { success: false, fallback: true, error: 'Gemini ' + r.status + ': ' + t.slice(0, 200) });
    }
    const answer = extractText(await r.json());
    if (!answer) return json(502, { success: false, fallback: true, error: 'Empty answer from Gemini' });
    return json(200, { success: true, answer: answer });
  } catch (e) {
    return json(502, { success: false, fallback: true, error: 'Gemini request failed' });
  }
}
