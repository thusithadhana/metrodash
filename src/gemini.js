/**
 * AI layer for the CSBM assistant.
 *
 * Tries Google Gemini first (free tier); if Gemini fails or its quota is
 * exhausted (429), it automatically falls back to Groq (also free, with much
 * more generous limits). Keys live ONLY on the server (Cloudflare secrets
 * GEMINI_API_KEY / GROQ_API_KEY) and are never sent to the browser. With no key
 * configured this returns 503 {fallback:true} and the browser keeps using its
 * built-in deterministic engine.
 *   Gemini key: https://aistudio.google.com/apikey
 *   Groq key:   https://console.groq.com/keys
 */

const SYSTEM = [
  "You are the \"CSBM Assistant\", a concise analyst inside Metropolitan Technologies' CSBM (copier/printer) dashboard.",
  'You are given a DATA snapshot (JSON) of the live dashboard and a QUESTION from a viewer.',
  'Answer ONLY from the DATA. Never invent or guess figures that are not in it. If the DATA does not contain the answer, say so briefly and suggest what you can show instead.',
  'All money is Sri Lankan Rupees. Format large amounts compactly, e.g. "LKR 56.7M"; smaller ones in full, e.g. "LKR 448,721". Percentages to at most one decimal.',
  'Be friendly and brief for a business reader: a short sentence, then tight bullet points. Use **bold** for key numbers. Do not output tables or code blocks.',
  'Scope is this dashboard: CSBM revenue, departments, debtors, service technicians, sales, pipeline, field sales and people. For anything clearly unrelated (weather, general trivia, etc.), reply in ONE friendly sentence that you focus on the CSBM dashboard and offer what you can show \u2014 never stay silent or leave it blank.'
].join(' ');

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

function userPrompt(context, question) {
  return 'DATA (live dashboard snapshot):\n' + JSON.stringify(context || {}) + '\n\nQUESTION: ' + question;
}

function timer(ms) {
  const ac = new AbortController();
  const id = setTimeout(function () { ac.abort(); }, ms);
  return { signal: ac.signal, clear: function () { clearTimeout(id); } };
}

// Each returns { answer } on success, or { error, status? } on failure.
async function askGemini(key, model, prompt) {
  const t = timer(12000);
  try {
    const r = await fetch(GEMINI_ENDPOINT + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 800, temperature: 0.3 }
      }),
      signal: t.signal
    });
    t.clear();
    if (!r.ok) { const b = await r.text(); return { status: r.status, error: 'Gemini ' + r.status + ' (' + model + '): ' + b.slice(0, 140) }; }
    const data = await r.json();
    const c = (data.candidates || [])[0] || {};
    const parts = (c.content || {}).parts || [];
    const answer = parts.map(function (p) { return p.text || ''; }).join('').trim();
    return answer ? { answer: answer } : { error: 'Empty answer (' + model + ')' };
  } catch (e) {
    t.clear();
    return { error: (e && e.name === 'AbortError') ? ('Timeout (' + model + ')') : ('Request failed (' + model + ')') };
  }
}

// Groq occasionally retires/renames models, so if our known ids 404 we ask Groq
// which models the key can actually use and pick a good general chat one.
async function pickGroqModel(key) {
  const t = timer(8000);
  try {
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { 'Authorization': 'Bearer ' + key }, signal: t.signal });
    t.clear();
    if (!r.ok) return null;
    const data = await r.json();
    const ids = (data.data || []).map(function (m) { return m && m.id; }).filter(Boolean);
    const bad = /whisper|tts|guard|embed|vision|audio|moderation/i;
    const chat = ids.filter(function (id) { return !bad.test(id); });
    return chat.find(function (id) { return /llama-3\.3-70b/i.test(id); })
      || chat.find(function (id) { return /70b/i.test(id); })
      || chat.find(function (id) { return /llama/i.test(id); })
      || chat[0] || null;
  } catch (e) { t.clear(); return null; }
}

async function askGroq(key, model, prompt) {
  const t = timer(12000);
  try {
    const r = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: model,
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
        max_tokens: 800, temperature: 0.3
      }),
      signal: t.signal
    });
    t.clear();
    if (!r.ok) { const b = await r.text(); return { status: r.status, error: 'Groq ' + r.status + ' (' + model + '): ' + b.slice(0, 140) }; }
    const data = await r.json();
    const text = String((((data.choices || [])[0] || {}).message || {}).content || '').trim();
    return text ? { answer: text } : { error: 'Empty answer (Groq ' + model + ')' };
  } catch (e) {
    t.clear();
    return { error: (e && e.name === 'AbortError') ? ('Timeout (Groq ' + model + ')') : ('Request failed (Groq ' + model + ')') };
  }
}

export async function onAssistantPost({ request, env }) {
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const geminiKey = env.GEMINI_API_KEY;
  const groqKey = env.GROQ_API_KEY;
  if (!geminiKey && !groqKey) return json(503, { success: false, fallback: true, error: 'AI is not configured (no GEMINI_API_KEY or GROQ_API_KEY).' });

  let body;
  try { body = await request.json(); } catch (e) { return json(400, { success: false, error: 'Invalid JSON body' }); }
  const question = String((body && body.question) || '').slice(0, 1000).trim();
  if (!question) return json(400, { success: false, error: 'question is required' });
  const prompt = userPrompt(body.context, question);

  let lastErr = 'No provider responded';

  // 1) Gemini first (free). Try the configured model, then stable alternates for a
  //    retired (404) or overloaded (503) model. A 429 means the quota is exhausted,
  //    so stop trying Gemini and let Groq take over.
  if (geminiKey) {
    const models = [];
    [env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-flash-latest'].forEach(function (m) { if (m && models.indexOf(m) === -1) models.push(m); });
    for (let i = 0; i < models.length; i++) {
      const res = await askGemini(geminiKey, models[i], prompt);
      if (res.answer) return json(200, { success: true, answer: res.answer, provider: 'gemini', model: models[i] });
      lastErr = res.error;
      if (res.status && res.status !== 404 && res.status < 500) break; // 429/4xx -> stop Gemini, go to Groq
    }
  }

  // 2) Groq fallback (free, generous) when Gemini failed or its quota is used up.
  if (groqKey) {
    const models = [];
    [env.GROQ_MODEL, 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].forEach(function (m) { if (m && models.indexOf(m) === -1) models.push(m); });
    let got404 = false;
    for (let i = 0; i < models.length; i++) {
      const res = await askGroq(groqKey, models[i], prompt);
      if (res.answer) return json(200, { success: true, answer: res.answer, provider: 'groq', model: models[i] });
      lastErr = res.error;
      if (res.status === 404) { got404 = true; continue; } // model renamed/retired -> try next
      if (res.status && res.status < 500) break;            // bad key / other 4xx -> stop
    }
    // If our known model ids are all unavailable, discover a current one and retry.
    if (got404 && !env.GROQ_MODEL) {
      const picked = await pickGroqModel(groqKey);
      if (picked) {
        const res = await askGroq(groqKey, picked, prompt);
        if (res.answer) return json(200, { success: true, answer: res.answer, provider: 'groq', model: picked });
        lastErr = res.error || lastErr;
      }
    }
  }

  return json(502, { success: false, fallback: true, error: lastErr });
}
