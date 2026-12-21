// Performs the request from the extension's service worker (host_permissions let it ignore CORS).
// Limits (MV3): the Cookie / Origin / User-Agent request headers cannot be overridden and Set-Cookie is not readable;
// redirects are always followed. The browser's own cookie jar is used for the target site (credentials: 'include').
const MAX_BODY = 25 * 1024 * 1024;

const toB64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function perform(spec) {
  const url = new URL(spec.url);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http(s) URLs are allowed');
  const method = String(spec.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(Number(spec.timeoutMs) || 30000, 300000)));
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method, headers: spec.headers || {}, credentials: 'include', redirect: 'follow', signal: controller.signal,
      body: !['GET', 'HEAD'].includes(method) && spec.bodyBase64 ? fromB64(spec.bodyBase64) : undefined,
    });
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BODY) throw new Error('Response too large');
    return { ok: true, status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], bodyBase64: toB64(buf), ms: Date.now() - started, setCookies: [], redirected: res.redirected };
  } finally { clearTimeout(timer); }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'send') return false;
  perform(msg.spec).then(sendResponse, (e) => sendResponse({ ok: false, error: e && e.name === 'AbortError' ? 'Timed out' : String((e && e.message) || e) }));
  return true; // async response
});
