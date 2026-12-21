// Optional self-hosted CORS proxy for Dev Studio (Cloudflare Worker, module syntax). Speaks the same /send envelope as the local agent.
// DEPLOY YOUR OWN. Request data passes through this worker, so do not point Dev Studio at a proxy you do not control.
//
// Env (Worker settings): ALLOWED_ORIGIN = "https://iamjpsonkar.github.io"   (exact origin, required)
//                        PROXY_TOKEN    = optional shared secret; if set clients must send it in header x-dsa-token
export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin') || '';
    if (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN) return new Response('Origin not allowed', { status: 403 });
    const cors = { 'access-control-allow-origin': origin, 'vary': 'Origin', 'access-control-allow-headers': 'content-type, x-dsa-token', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (env.PROXY_TOKEN && request.headers.get('x-dsa-token') !== env.PROXY_TOKEN) return json({ error: 'Invalid token' }, 401, cors);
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
