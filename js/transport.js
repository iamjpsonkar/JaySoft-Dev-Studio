// Request transports. All return the same normalized response:
//   { status, statusText, headers:[[k,v]], bodyBuf:ArrayBuffer, ms, setCookies:[], redirected, via }
// direct = browser fetch (CORS applies) | agent = local Node agent on 127.0.0.1 | proxy = user-supplied CORS proxy (same /send envelope).
import { createLogger } from './log.js';
const log = createLogger('transport');

export const TRANSPORT_KEY = 'devstudio.api.transport';
// Default: the project's Cloudflare Worker proxy (agent/cors-worker.js). It cannot reach private/internal hosts or localhost APIs; switch to the local agent for those.
export const DEFAULT_PROXY_URL = 'https://dev-studio-proxy.iamjpsonkar.workers.dev/';
export const DEFAULT_TRANSPORT = { mode: 'proxy', agentUrl: 'http://127.0.0.1:7878', agentToken: '', proxyUrl: DEFAULT_PROXY_URL, proxyToken: '', insecure: false };

const TOKEN_KEY = 'devstudio.api.agentToken';
const PROXY_TOKEN_KEY = 'devstudio.api.proxyToken';
export function loadTransportSettings() {
  let s = { ...DEFAULT_TRANSPORT };
  try { s = { ...s, ...(JSON.parse(localStorage.getItem(TRANSPORT_KEY) || '{}')) }; } catch { /* defaults */ }
  try { s.agentToken = sessionStorage.getItem(TOKEN_KEY) || ''; } catch { s.agentToken = ''; }
  try { s.proxyToken = sessionStorage.getItem(PROXY_TOKEN_KEY) || ''; } catch { s.proxyToken = ''; }
  return s;
}
/** The agent and proxy tokens are session-scoped (sessionStorage), everything else persists in localStorage. */
export function saveTransportSettings(s) {
  const { agentToken, proxyToken, ...rest } = s;
  try { localStorage.setItem(TRANSPORT_KEY, JSON.stringify(rest)); } catch { /* storage unavailable */ }
  try { sessionStorage.setItem(TOKEN_KEY, agentToken || ''); } catch { /* storage unavailable */ }
  try { sessionStorage.setItem(PROXY_TOKEN_KEY, proxyToken || ''); } catch { /* storage unavailable */ }
}

const toB64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = (s) => { const bin = atob(s || ''); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };

/** Serialize a resolved request body to bytes + content-type (multipart boundary included). */
export async function serializeBody(r) {
  if (r.bodyKind === 'multipart') {
    const fd = new FormData();
    for (const p of r.formParts || []) { if (p.type === 'file' && p.file) fd.append(p.key, p.file, p.file.name); else fd.append(p.key, p.value); }
    const probe = new Request('http://localhost/', { method: 'POST', body: fd });
    return { bytes: await probe.arrayBuffer(), contentType: probe.headers.get('content-type') };
  }
  if (r.bodyKind === 'binary' && r.binaryFile) return { bytes: await r.binaryFile.arrayBuffer(), contentType: r.binaryFile.type || 'application/octet-stream' };
  if (r.body != null && r.body !== '') return { bytes: new TextEncoder().encode(r.body).buffer, contentType: null };
  return { bytes: null, contentType: null };
}

function directInit(r) {
  const headers = { ...r.headers };
  let body;
  if (r.bodyKind === 'multipart') { body = new FormData(); for (const p of r.formParts || []) { if (p.type === 'file' && p.file) body.append(p.key, p.file, p.file.name); else body.append(p.key, p.value); } }
  else if (r.bodyKind === 'binary') body = r.binaryFile || undefined;
  else if (r.body != null && r.body !== '') body = r.body;
  return { method: r.method, headers, body };
}

export const directTransport = {
  id: 'direct',
  async send(r, { signal } = {}) {
    const started = performance.now();
    log.debug('direct send', { method: r.method, host: safeHost(r.url) });
    const res = await fetch(r.url, { ...directInit(r), mode: 'cors', signal });
    const bodyBuf = await res.arrayBuffer();
    return { status: res.status, statusText: res.statusText, headers: [...res.headers.entries()], bodyBuf, ms: Math.round(performance.now() - started), setCookies: [], redirected: res.redirected, opaque: res.type === 'opaque', via: 'direct' };
  },
};

async function envelopeSend(endpoint, extraHeaders, r, settings, { signal } = {}, via) {
  const { bytes, contentType } = await serializeBody(r);
  const headers = { ...r.headers };
  if (contentType) { for (const k of Object.keys(headers)) if (k.toLowerCase() === 'content-type') delete headers[k]; headers['Content-Type'] = contentType; }
  const started = performance.now();
  log.debug(`${via} send`, { method: r.method, host: safeHost(r.url), body: bytes ? bytes.byteLength : 0 });
  const res = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json', ...extraHeaders }, signal,
    body: JSON.stringify({ method: r.method, url: r.url, headers, bodyBase64: bytes ? toB64(bytes) : '', timeoutMs: r.timeoutMs || 30000, followRedirects: r.followRedirects !== false, insecure: !!settings.insecure }),
  });
  if (!res.ok) {
    let msg = `${via} returned HTTP ${res.status}`;
    try { const j = await res.json(); if (j?.error) msg = `${via}: ${j.error}`; } catch { /* non-json */ }
    throw new Error(msg);
  }
  const j = await res.json().catch(() => null);
  if (j && j.error) throw new Error(`${via}: ${j.error}`);
  if (!j || !Number.isInteger(j.status)) throw new Error(`${via} returned an unexpected response (not a Dev Studio /send envelope)`);
  return { status: j.status, statusText: j.statusText || '', headers: j.headers || [], bodyBuf: fromB64(j.bodyBase64), ms: j.ms ?? Math.round(performance.now() - started), setCookies: j.setCookies || [], redirected: !!j.redirected, via };
}

export const agentTransport = {
  id: 'agent',
  send: (r, opts, settings) => envelopeSend(`${settings.agentUrl.replace(/\/$/, '')}/send`, { 'x-dsa-token': settings.agentToken || '' }, r, settings, opts, 'agent'),
  async ping(settings) {
    const res = await fetch(`${settings.agentUrl.replace(/\/$/, '')}/ping`, { headers: { 'x-dsa-token': settings.agentToken || '' } });
    if (!res.ok) throw new Error(res.status === 401 ? 'Agent rejected the token' : `Agent returned HTTP ${res.status}`);
    return res.json();
  },
};

export const proxyTransport = {
  id: 'proxy',
  send: (r, opts, settings) => {
    if (!settings.proxyUrl) throw new Error('Set a proxy URL in transport settings');
    return envelopeSend(settings.proxyUrl, settings.proxyToken ? { 'x-dsa-token': settings.proxyToken } : {}, r, settings, opts, 'proxy');
  },
};

// Browser extension bridge (extension/): the content script relays window.postMessage to the extension's service worker.
function bridgeCall(type, spec, timeoutMs) {
  return new Promise((resolve, reject) => {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const timer = setTimeout(() => { window.removeEventListener('message', onMsg); reject(new Error('Extension bridge not detected (is the extension installed and enabled for this site?)')); }, timeoutMs);
    function onMsg(ev) {
      const m = ev.data;
      if (ev.source !== window || !m || m.source !== 'devstudio-bridge' || m.id !== id) return;
      clearTimeout(timer); window.removeEventListener('message', onMsg);
      if (!m.ok) reject(new Error(`extension: ${m.error || 'request failed'}`));
      else if (type === 'send' && !Number.isInteger(m.status)) reject(new Error('extension returned an unexpected response'));
      else resolve(m);
    }
    window.addEventListener('message', onMsg);
    window.postMessage({ source: 'devstudio-page', id, type, spec }, location.origin);
  });
}
export const extensionTransport = {
  id: 'extension',
  async send(r, { signal } = {}) {
    const { bytes, contentType } = await serializeBody(r);
    const headers = { ...r.headers };
    if (contentType) { for (const k of Object.keys(headers)) if (k.toLowerCase() === 'content-type') delete headers[k]; headers['Content-Type'] = contentType; }
    log.debug('extension send', { method: r.method, host: safeHost(r.url), body: bytes ? bytes.byteLength : 0 });
    if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    const j = await bridgeCall('send', { method: r.method, url: r.url, headers, bodyBase64: bytes ? toB64(bytes) : '', timeoutMs: r.timeoutMs || 30000 }, (r.timeoutMs || 30000) + 5000);
    return { status: j.status, statusText: j.statusText || '', headers: j.headers || [], bodyBuf: fromB64(j.bodyBase64), ms: j.ms, setCookies: [], redirected: !!j.redirected, via: 'extension' };
  },
  ping: () => bridgeCall('ping', null, 1500),
};

export function getTransport(settings) {
  const t = { direct: directTransport, agent: agentTransport, proxy: proxyTransport, extension: extensionTransport }[settings.mode] || directTransport;
  return { id: t.id, send: (r, opts) => t.send(r, opts, settings) };
}

/** True when the failure is the opaque browser network error (CORS block and connection refused look identical). */
export const isOpaqueNetworkError = (err) => /failed to fetch|networkerror|load failed/i.test(err?.message || String(err));

/**
 * Probe a local agent without a token: 401 means "an agent is there, it needs the token" (the agent answers CORS headers
 * before checking the token); a network error means nothing is listening. Returns 'needs-token' | 'ready' | 'absent'.
 */
export async function detectAgent(url, timeoutMs = 1500) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${String(url).replace(/\/$/, '')}/ping`, { signal: ctl.signal });
    return res.status === 401 ? 'needs-token' : res.ok ? 'ready' : 'absent';
  } catch { return 'absent'; } finally { clearTimeout(t); }
}

/** Human hint for a failed Direct request (a CORS block and a network error look identical to JS). */
export function failureHint(err, mode) {
  const msg = err?.message || String(err);
  if (mode === 'direct' && /failed to fetch|networkerror|load failed/i.test(msg)) return 'The browser could not complete the request. Either the server is unreachable (is it running on that host and port?) or the browser blocked it with CORS; the browser does not say which. If the server is up, switch Send via to Local agent in Settings.';
  if (mode === 'extension') return msg;
  if (mode === 'agent' && /failed to fetch|networkerror|load failed/i.test(msg)) return 'Cannot reach the local agent. Is `node agent/dev-studio-agent.mjs` running, and does the URL/token match?';
  return msg;
}

function safeHost(u) { try { return new URL(u).host; } catch { return '(invalid url)'; } }
