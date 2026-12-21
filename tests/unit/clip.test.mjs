import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto; // Node 18 has no global crypto
const { default: worker } = await import('../../agent/cors-worker.js');
const clip = await import('../../js/clip.js');

const ORIGIN = 'https://iamjpsonkar.github.io';
const BASE = 'https://proxy.test/';
function fakeKv() {
  const m = new Map(); const puts = [];
  return { m, puts, async get(k, type) { const v = m.get(k); if (v === undefined) return null; return type === 'json' ? JSON.parse(v) : v; }, async put(k, v, o) { m.set(k, v); puts.push(o); }, async delete(k) { m.delete(k); } };
}
const quiet = (fn) => async (...a) => { const w = console.warn; const i = console.info; console.warn = () => {}; console.info = () => {}; try { return await fn(...a); } finally { console.warn = w; console.info = i; } };
const req = (method, path, { body, headers = {} } = {}) => new Request(`${BASE.replace(/\/$/, '')}${path}`, { method, headers: { origin: ORIGIN, ...headers }, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
const env = (over = {}) => ({ ALLOWED_ORIGIN: ORIGIN, CLIPS: fakeKv(), ...over });
// Route clip.js's fetch calls into the Worker, so the client and server are tested together.
function wire(e) { globalThis.fetch = async (url, init = {}) => worker.fetch(new Request(url, { ...init, headers: { origin: ORIGIN, ...(init.headers || {}) } }), e); }

test('encrypt/decrypt round-trips, uses a fresh salt and IV, and rejects a wrong password', async () => {
  const a = await clip.encryptText('pw', 'héllo ✓', 100000); const b = await clip.encryptText('pw', 'héllo ✓', 100000);
  assert.notEqual(a.salt, b.salt); assert.notEqual(a.iv, b.iv); assert.notEqual(a.ct, b.ct);
  assert.equal(await clip.decryptText('pw', a), 'héllo ✓');
  await assert.rejects(clip.decryptText('nope', a), /Wrong password/);
  assert.equal(await clip.authToken('pw', a.salt, a.iter), a.auth, 'auth token is reproducible from the password');
  assert.ok(!JSON.stringify(a).includes('héllo'), 'ciphertext does not contain the plaintext');
});

test('identifier validation and random ids', () => {
  for (const ok of ['abc', 'my-clip_1', 'A'.repeat(64)]) assert.equal(clip.isValidId(ok), true, ok);
  for (const bad of ['', 'ab', 'a b', 'a/b', '../x', 'é'.repeat(5), 'A'.repeat(65)]) assert.equal(clip.isValidId(bad), false, bad);
  const id = clip.randomId(12); assert.equal(id.length, 12); assert.ok(clip.isValidId(id));
});

test('worker /clip reports 503 when KV is not bound, and rejects bad identifiers', quiet(async () => {
  assert.equal((await worker.fetch(req('GET', '/clip/abc/meta'), { ALLOWED_ORIGIN: ORIGIN })).status, 503);
  const e = env();
  for (const path of ['/clip', '/clip/', '/clip/a', '/clip/a%20b', '/clip/abc/other', '/clip/abc/meta/x']) assert.equal((await worker.fetch(req('GET', path), e)).status, 400, path);
}));

test('worker /clip: unprotected create, duplicate, meta, read, ttl passed to KV, delete', quiet(async () => {
  const e = env();
  const ok = await worker.fetch(req('PUT', '/clip/note1', { body: { ttlSeconds: 3600, text: 'hello' } }), e);
  assert.equal(ok.status, 201); assert.equal((await ok.json()).protected, false);
  assert.deepEqual(e.CLIPS.puts, [{ expirationTtl: 3600 }]);
  assert.equal((await worker.fetch(req('PUT', '/clip/note1', { body: { ttlSeconds: 60, text: 'x' } }), e)).status, 409, 'identifier already in use');
  const meta = await (await worker.fetch(req('GET', '/clip/note1/meta'), e)).json();
  assert.equal(meta.protected, false); assert.equal(meta.size, 5);
  assert.equal((await (await worker.fetch(req('GET', '/clip/note1'), e)).json()).text, 'hello');
  assert.equal((await worker.fetch(req('DELETE', '/clip/note1'), e)).status, 200);
  assert.equal((await worker.fetch(req('GET', '/clip/note1'), e)).status, 404);
}));

test('worker /clip validates ttl, size, body and protected fields', quiet(async () => {
  const e = env(); const put = (body, id = 'val1') => worker.fetch(req('PUT', `/clip/${id}`, { body }), e);
  for (const ttl of [59, 604801, 1.5, '3600', undefined]) assert.equal((await put({ ttlSeconds: ttl, text: 'x' })).status, 400, `ttl ${ttl}`);
  assert.equal((await put({ ttlSeconds: 60, text: '' })).status, 400);
  assert.equal((await put({ ttlSeconds: 60, text: 'a'.repeat(100 * 1024 + 1) })).status, 413);
  assert.equal((await put({ ttlSeconds: 60, text: 'a'.repeat(100 * 1024) })).status, 201, 'exactly the limit is accepted');
  assert.equal((await worker.fetch(req('PUT', '/clip/val2', { body: '{nope' }), e)).status, 400);
  const prot = { ttlSeconds: 60, protected: true, salt: 'AAAA', iv: 'BBBB', ct: 'CCCC', auth: 'DDDD', iter: 600000 };
  assert.equal((await put({ ...prot, iter: 10 }, 'val3')).status, 400, 'iter too low');
  assert.equal((await put({ ...prot, iter: 5e6 }, 'val3')).status, 400, 'iter too high');
  assert.equal((await put({ ...prot, ct: 'not base64!' }, 'val3')).status, 400);
  assert.equal((await put({ ...prot, ct: 'A'.repeat(140001) }, 'val3')).status, 413);
  assert.equal((await put(prot, 'val3')).status, 201);
}));

test('worker /clip: PROXY_TOKEN gates create and delete, but not reading', quiet(async () => {
  const e = env({ PROXY_TOKEN: 's3cret' }); const tok = { 'x-dsa-token': 's3cret' };
  const body = { ttlSeconds: 60, text: 'hi' };
  assert.equal((await worker.fetch(req('PUT', '/clip/gate', { body }), e)).status, 401);
  assert.equal((await worker.fetch(req('PUT', '/clip/gate', { body, headers: { 'x-dsa-token': 'bad' } }), e)).status, 401);
  assert.equal((await worker.fetch(req('PUT', '/clip/gate', { body, headers: tok }), e)).status, 201);
  assert.equal((await worker.fetch(req('GET', '/clip/gate'), e)).status, 200, 'reads need no token');
  assert.equal((await worker.fetch(req('DELETE', '/clip/gate'), e)).status, 401);
  assert.equal((await worker.fetch(req('DELETE', '/clip/gate', { headers: tok }), e)).status, 200);
}));

test('worker /clip: other origins are rejected and CORS preflight allows PUT/DELETE and x-clip-auth', async () => {
  const e = env();
  assert.equal((await worker.fetch(new Request('https://proxy.test/clip/abc', { method: 'GET', headers: { origin: 'https://evil.example' } }), e)).status, 403);
  const pre = await worker.fetch(req('OPTIONS', '/clip/abc'), e);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /PUT/); assert.match(pre.headers.get('access-control-allow-methods'), /DELETE/);
  assert.match(pre.headers.get('access-control-allow-headers'), /x-clip-auth/);
});

test('client + worker: password-protected clip is encrypted at rest and needs the password to read', quiet(async () => {
  const e = env(); wire(e);
  const secret = 'top secret text';
  const made = await clip.putClip(BASE, { id: 'locked', text: secret, ttlSeconds: 3600, password: 'hunter2' });
  assert.equal(made.protected, true);
  const stored = e.CLIPS.m.get('clip:locked');
  assert.ok(!stored.includes(secret), 'KV holds no plaintext'); assert.ok(!stored.includes('hunter2'), 'KV holds no password');
  const rec = JSON.parse(stored); assert.equal(rec.auth, undefined, 'raw auth token is not stored, only its hash'); assert.match(rec.authHash, /^[0-9a-f]{64}$/);
  assert.equal((await (await fetch(`${BASE}clip/locked/meta`)).json()).protected, true);
  assert.equal((await fetch(`${BASE}clip/locked`)).status, 401, 'no auth header');
  await assert.rejects(clip.getClip(BASE, 'locked'), (err) => err.code === 'PASSWORD_REQUIRED');
  await assert.rejects(clip.getClip(BASE, 'locked', 'wrong'), /password/i);
  assert.equal((await clip.getClip(BASE, 'locked', 'hunter2')).text, secret);
  await assert.rejects(clip.deleteClip(BASE, 'locked', { password: 'wrong' }), /password/i);
  assert.equal((await clip.deleteClip(BASE, 'locked', { password: 'hunter2' })).deleted, true);
  await assert.rejects(clip.getClip(BASE, 'locked', 'hunter2'), /not found|expired/i);
}));

test('client: unprotected clip round trip and input validation', quiet(async () => {
  const e = env(); wire(e);
  await clip.putClip(BASE, { id: 'plain1', text: 'visible', ttlSeconds: 300 });
  assert.equal(JSON.parse(e.CLIPS.m.get('clip:plain1')).text, 'visible');
  assert.deepEqual(await clip.getClip(BASE, 'plain1').then((r) => [r.text, r.protected]), ['visible', false]);
  await assert.rejects(clip.putClip(BASE, { id: 'x', text: 'a', ttlSeconds: 300 }), /Identifier/);
  await assert.rejects(clip.putClip(BASE, { id: 'okid', text: '', ttlSeconds: 300 }), /empty/);
  await assert.rejects(clip.putClip(BASE, { id: 'okid', text: 'a', ttlSeconds: 10 }), /expiry/);
  await assert.rejects(clip.putClip(BASE, { id: 'okid', text: 'a'.repeat(100 * 1024 + 1), ttlSeconds: 300 }), /too large/);
  await assert.rejects(clip.putClip(BASE, { id: 'plain1', text: 'again', ttlSeconds: 300 }), /already in use/);
  globalThis.fetch = async () => { throw new TypeError('network'); };
  await assert.rejects(clip.getClip(BASE, 'plain1'), /Could not reach/);
}));
