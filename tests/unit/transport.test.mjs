import test from 'node:test';
import assert from 'node:assert/strict';
import { getTransport, failureHint, serializeBody, detectAgent, isOpaqueNetworkError, loadTransportSettings, saveTransportSettings, DEFAULT_PROXY_URL } from '../../js/transport.js';

const settings = { mode: 'agent', agentUrl: 'http://127.0.0.1:7878/', agentToken: 'tok', proxyUrl: 'https://proxy.test/send', insecure: true };
const resolved = (over = {}) => ({ method: 'POST', url: 'https://x.test/a', headers: { 'X-A': '1', 'Content-Type': 'application/json' }, body: '{"a":1}', bodyKind: 'text', formParts: null, timeoutMs: 5000, followRedirects: true, ...over });
const envelope = { status: 201, statusText: 'Created', headers: [['content-type', 'application/json']], bodyBase64: Buffer.from('{"ok":1}').toString('base64'), ms: 9, setCookies: ['a=1'], redirected: false };

function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  return calls;
}
const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

test('agent transport posts the envelope with token and normalizes the response', async () => {
  const calls = stubFetch(() => jsonRes(envelope));
  const out = await getTransport(settings).send(resolved());
  assert.equal(calls[0].url, 'http://127.0.0.1:7878/send');
  assert.equal(calls[0].init.headers['x-dsa-token'], 'tok');
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual([sent.method, sent.url, sent.timeoutMs, sent.insecure, sent.followRedirects], ['POST', 'https://x.test/a', 5000, true, true]);
  assert.equal(Buffer.from(sent.bodyBase64, 'base64').toString(), '{"a":1}');
  assert.equal(out.status, 201); assert.equal(out.via, 'agent'); assert.deepEqual(out.setCookies, ['a=1']);
  assert.equal(new TextDecoder().decode(out.bodyBuf), '{"ok":1}');
});

test('agent transport surfaces agent errors, auth failures and malformed envelopes', async () => {
  stubFetch(() => jsonRes({ error: 'ECONNREFUSED: refused' }));
  await assert.rejects(getTransport(settings).send(resolved()), /agent: ECONNREFUSED/);
  stubFetch(() => jsonRes({ error: 'Invalid or missing token' }, 401));
  await assert.rejects(getTransport(settings).send(resolved()), /Invalid or missing token/);
  stubFetch(() => jsonRes({ ok: true }));
  await assert.rejects(getTransport(settings).send(resolved()), /unexpected response/);
});

test('proxy transport needs a URL and posts the same envelope without the agent token', async () => {
  await assert.rejects(async () => getTransport({ ...settings, mode: 'proxy', proxyUrl: '' }).send(resolved()), /proxy URL/);
  const calls = stubFetch(() => jsonRes(envelope));
  const out = await getTransport({ ...settings, mode: 'proxy' }).send(resolved());
  assert.equal(calls[0].url, 'https://proxy.test/send');
  assert.equal(calls[0].init.headers['x-dsa-token'], undefined);
  assert.equal(out.via, 'proxy');
});

test('multipart bodies are serialized with a boundary content-type for agent/proxy', async () => {
  const { bytes, contentType } = await serializeBody({ bodyKind: 'multipart', formParts: [{ key: 'a', value: 'b', type: 'text' }] });
  assert.match(contentType, /^multipart\/form-data; boundary=/);
  assert.match(Buffer.from(bytes).toString(), /name="a"\r\n\r\nb/);
  const calls = stubFetch(() => jsonRes(envelope));
  await getTransport(settings).send(resolved({ bodyKind: 'multipart', body: null, formParts: [{ key: 'a', value: 'b', type: 'text' }], headers: { 'Content-Type': 'multipart/form-data' } }));
  const sent = JSON.parse(calls[0].init.body);
  assert.match(sent.headers['Content-Type'], /boundary=/);
});

test('failureHint explains CORS-like failures per transport', () => {
  assert.match(failureHint(new TypeError('Failed to fetch'), 'direct'), /unreachable.*CORS/s);
  assert.match(failureHint(new TypeError('Failed to fetch'), 'direct'), /Local agent/);
  assert.ok(isOpaqueNetworkError(new TypeError('Failed to fetch')) && !isOpaqueNetworkError(new Error('boom')));
  assert.match(failureHint(new TypeError('Failed to fetch'), 'agent'), /dev-studio-agent/);
  assert.equal(failureHint(new Error('boom'), 'direct'), 'boom');
});

test('detectAgent distinguishes an agent that needs a token from nothing listening', async () => {
  stubFetch(() => new Response('{}', { status: 401 }));
  assert.equal(await detectAgent('http://127.0.0.1:7878/'), 'needs-token');
  stubFetch(() => new Response('{}', { status: 200 }));
  assert.equal(await detectAgent('http://127.0.0.1:7878'), 'ready');
  stubFetch(() => { throw new TypeError('Failed to fetch'); });
  assert.equal(await detectAgent('http://127.0.0.1:7878'), 'absent');
});

test('default transport is the hosted proxy; saved settings still override it', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
  try {
    const s = loadTransportSettings();
    assert.equal(s.mode, 'proxy'); assert.equal(s.proxyUrl, DEFAULT_PROXY_URL);
    assert.equal(DEFAULT_PROXY_URL, 'https://dev-studio-proxy.iamjpsonkar.workers.dev/');
    store.set('devstudio.api.transport', JSON.stringify({ mode: 'agent' }));
    const saved = loadTransportSettings();
    assert.equal(saved.mode, 'agent'); assert.equal(saved.proxyUrl, DEFAULT_PROXY_URL, 'unset fields keep their defaults');
  } finally { delete globalThis.localStorage; delete globalThis.sessionStorage; }
});

test('proxy transport sends x-dsa-token only when a proxy token is set, and the token is session-scoped', async () => {
  const calls = stubFetch(() => jsonRes(envelope));
  const base = { mode: 'proxy', proxyUrl: 'https://proxy.test/', agentToken: '', insecure: false };
  await getTransport({ ...base, proxyToken: 'pt' }).send(resolved());
  assert.equal(calls[0].init.headers['x-dsa-token'], 'pt');
  await getTransport({ ...base, proxyToken: '' }).send(resolved());
  assert.equal('x-dsa-token' in calls[1].init.headers, false, 'no header without a token');
  const local = new Map(); const session = new Map();
  const mk = (m) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) });
  globalThis.localStorage = mk(local); globalThis.sessionStorage = mk(session);
  try {
    saveTransportSettings({ mode: 'proxy', proxyUrl: 'https://proxy.test/', agentToken: 'a', proxyToken: 'pt', insecure: false });
    assert.equal(loadTransportSettings().proxyToken, 'pt');
    assert.equal(JSON.stringify([...local.values()]).includes('pt"'), false, 'token is not written to localStorage');
    assert.equal(session.get('devstudio.api.proxyToken'), 'pt');
  } finally { delete globalThis.localStorage; delete globalThis.sessionStorage; }
});
