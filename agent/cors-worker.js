// Optional self-hosted CORS proxy for Dev Studio (Cloudflare Worker, module syntax). Speaks the same /send envelope as the local agent.
// DEPLOY YOUR OWN. Request data passes through this worker, so do not point Dev Studio at a proxy you do not control.
//
// Env (Worker settings): ALLOWED_ORIGIN   = "https://iamjpsonkar.github.io"   (exact origin, or a comma-separated list; required)
//                        ALLOW_LOCALHOST  = "true" to also accept http://localhost[:port] and http://127.0.0.1[:port] (optional)
//                        PROXY_TOKEN      = optional shared secret; if set clients must send it in header x-dsa-token
// Global clipboard (optional): bind a KV namespace as CLIPS to enable /clip/:id (see handleClip). Without it /clip returns 503.
//   PUT /clip/:id (create, needs PROXY_TOKEN when set) | GET /clip/:id/meta | GET /clip/:id | DELETE /clip/:id (needs PROXY_TOKEN when set)
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function originAllowed(origin, env) {
  if (!origin) return false;
  const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  return String(env.ALLOW_LOCALHOST) === 'true' && LOCAL_ORIGIN_RE.test(origin);
}
// Constant-time string compare so the token check does not leak how much of a guess matched.
function safeEq(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
// ---- Global clipboard -------------------------------------------------------------------------------------------
// Clips live in Workers KV (binding CLIPS) with native expiry. Protected clips are encrypted in the browser: the Worker
// only ever holds ciphertext plus SHA-256 of a password-derived auth token, never the password or the plaintext.
const CLIP_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const CLIP_MAX_BYTES = 100 * 1024;
const CLIP_MAX_CT_B64 = 140000;
const CLIP_MIN_TTL = 60;
const CLIP_MAX_TTL = 7 * 24 * 3600;
const CLIP_ITER_MIN = 100000;
const CLIP_ITER_MAX = 1000000;
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const clipHeaders = (cors) => ({ ...cors, 'cache-control': 'no-store' });
async function handleClip(request, env, cors, reqUrl) {
  const h = clipHeaders(cors);
  if (!env.CLIPS) return json({ error: 'Clipboard storage is not configured on this Worker' }, 503, h);
  const parts = reqUrl.pathname.split('/').filter(Boolean); // ['clip', id, 'meta'?]
  const id = parts[1];
  const isMeta = parts.length === 3 && parts[2] === 'meta';
  if (parts.length < 2 || parts.length > 3 || (parts.length === 3 && !isMeta) || !CLIP_ID_RE.test(id)) return json({ error: 'Bad clip identifier' }, 400, h);
  const key = `clip:${id}`;
  const needsToken = () => env.PROXY_TOKEN && !safeEq(request.headers.get('x-dsa-token') || '', env.PROXY_TOKEN);
  const authOk = async (rec) => !rec.protected || safeEq(await sha256Hex(request.headers.get('x-clip-auth') || ''), rec.authHash);

  if (request.method === 'GET' && isMeta) {
    const rec = await env.CLIPS.get(key, 'json');
    if (!rec) return json({ error: 'Clip not found or expired' }, 404, h);
    return json({ protected: !!rec.protected, salt: rec.salt || null, iter: rec.iter || null, expiresAt: rec.expiresAt, size: rec.size }, 200, h);
  }
  if (request.method === 'GET') {
    const rec = await env.CLIPS.get(key, 'json');
    if (!rec) return json({ error: 'Clip not found or expired' }, 404, h);
    if (!(await authOk(rec))) {
      console.warn(JSON.stringify({ event: 'clip_auth_failed', op: 'read' }));
      return json({ error: 'Invalid password' }, 401, h);
    }
    console.info(JSON.stringify({ event: 'clip_read', protected: !!rec.protected, size: rec.size }));
    return json(rec.protected ? { protected: true, iv: rec.iv, ct: rec.ct, expiresAt: rec.expiresAt } : { protected: false, text: rec.text, expiresAt: rec.expiresAt }, 200, h);
  }
  if (request.method === 'DELETE') {
    if (needsToken()) return json({ error: 'Invalid token' }, 401, h);
    const rec = await env.CLIPS.get(key, 'json');
    if (!rec) return json({ error: 'Clip not found or expired' }, 404, h);
    if (!(await authOk(rec))) return json({ error: 'Invalid password' }, 401, h);
    await env.CLIPS.delete(key);
    console.info(JSON.stringify({ event: 'clip_deleted' }));
    return json({ deleted: true }, 200, h);
  }
  if (request.method === 'PUT') {
    if (needsToken()) {
      console.warn(JSON.stringify({ event: 'token_rejected', op: 'clip_create' }));
      return json({ error: 'Invalid token' }, 401, h);
    }
    const raw = await request.text();
    if (raw.length > CLIP_MAX_CT_B64 + 4096) return json({ error: 'Clip too large' }, 413, h);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'Bad JSON' }, 400, h); }
    if (!body || typeof body !== 'object') return json({ error: 'Bad JSON' }, 400, h);
    const ttl = body.ttlSeconds;
    if (!Number.isInteger(ttl) || ttl < CLIP_MIN_TTL || ttl > CLIP_MAX_TTL) return json({ error: `ttlSeconds must be an integer between ${CLIP_MIN_TTL} and ${CLIP_MAX_TTL}` }, 400, h);
    const rec = { v: 1, protected: !!body.protected, created: Date.now(), expiresAt: Date.now() + ttl * 1000 };
    if (rec.protected) {
      if (![body.salt, body.iv, body.ct, body.auth].every((f) => typeof f === 'string' && B64URL_RE.test(f))) return json({ error: 'Protected clips need salt, iv, ct and auth (base64url)' }, 400, h);
      if (!Number.isInteger(body.iter) || body.iter < CLIP_ITER_MIN || body.iter > CLIP_ITER_MAX) return json({ error: 'iter out of range' }, 400, h);
      if (body.ct.length > CLIP_MAX_CT_B64) return json({ error: 'Clip too large' }, 413, h);
      Object.assign(rec, { salt: body.salt, iv: body.iv, ct: body.ct, iter: body.iter, authHash: await sha256Hex(body.auth), size: body.ct.length });
    } else {
      if (typeof body.text !== 'string' || !body.text.length) return json({ error: 'text is required' }, 400, h);
      const bytes = new TextEncoder().encode(body.text).length;
      if (bytes > CLIP_MAX_BYTES) return json({ error: `Clip too large (max ${CLIP_MAX_BYTES} bytes)` }, 413, h);
      Object.assign(rec, { text: body.text, size: bytes });
    }
    if (await env.CLIPS.get(key)) return json({ error: 'That identifier is already in use' }, 409, h);
    await env.CLIPS.put(key, JSON.stringify(rec), { expirationTtl: ttl });
    console.info(JSON.stringify({ event: 'clip_created', protected: rec.protected, ttl, size: rec.size }));
    return json({ id, protected: rec.protected, expiresAt: rec.expiresAt }, 201, h);
  }
  return json({ error: 'Method not allowed' }, 405, h);
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin') || '';
    if (!originAllowed(origin, env)) {
      console.warn(JSON.stringify({ event: 'origin_rejected', origin: origin.slice(0, 200), method: request.method }));
      return new Response('Origin not allowed', { status: 403 });
    }
    const cors = { 'access-control-allow-origin': origin, 'vary': 'Origin', 'access-control-allow-headers': 'content-type, x-dsa-token, x-clip-auth', 'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reqUrl = new URL(request.url);
    if (reqUrl.pathname === '/clip' || reqUrl.pathname.startsWith('/clip/')) return handleClip(request, env, cors, reqUrl);
    if (env.PROXY_TOKEN && !safeEq(request.headers.get('x-dsa-token') || '', env.PROXY_TOKEN)) {
      console.warn(JSON.stringify({ event: 'token_rejected', origin: origin.slice(0, 200), hasToken: !!request.headers.get('x-dsa-token') }));
      return json({ error: 'Invalid token' }, 401, cors);
    }
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, cors);
    let spec;
    try { spec = await request.json(); } catch { return json({ error: 'Bad JSON' }, 400, cors); }
    let url;
    try { url = new URL(spec.url); } catch { return json({ error: 'Bad URL' }, 400, cors); }
    if (!['http:', 'https:'].includes(url.protocol)) return json({ error: 'Only http(s) URLs' }, 400, cors);
    const body = spec.bodyBase64 ? Uint8Array.from(atob(spec.bodyBase64), (c) => c.charCodeAt(0)) : undefined;
    const started = Date.now();
    try {
      const res = await fetch(url, { method: spec.method || 'GET', headers: spec.headers || {}, body: ['GET', 'HEAD'].includes(spec.method) ? undefined : body, redirect: spec.followRedirects === false ? 'manual' : 'follow' });
      const buf = new Uint8Array(await res.arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return json({ status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], bodyBase64: btoa(bin), ms: Date.now() - started, setCookies: res.headers.getSetCookie ? res.headers.getSetCookie() : [], redirected: res.redirected }, 200, cors);
    } catch (e) { return json({ error: String(e && e.message || e) }, 200, cors); }
  },
};
function json(obj, status, headers) { return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'content-type': 'application/json' } }); }
