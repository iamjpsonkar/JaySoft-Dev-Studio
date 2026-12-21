import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../agent/cors-worker.js';

const call = (origin, env, method = 'OPTIONS') => worker.fetch(new Request('https://proxy.test/', { method, headers: origin ? { origin } : {} }), env);
const base = { ALLOWED_ORIGIN: 'https://iamjpsonkar.github.io' };

test('cors-worker accepts the configured origin and reflects it', async () => {
  const res = await call('https://iamjpsonkar.github.io', base);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://iamjpsonkar.github.io');
});

test('cors-worker rejects other origins, a missing origin and a missing ALLOWED_ORIGIN', async () => {
  assert.equal((await call('https://evil.example', base)).status, 403);
  assert.equal((await call('', base)).status, 403);
  assert.equal((await call('https://iamjpsonkar.github.io', {})).status, 403);
});

test('cors-worker accepts any origin from a comma-separated list', async () => {
  const env = { ALLOWED_ORIGIN: 'https://a.test, https://b.test' };
  assert.equal((await call('https://a.test', env)).status, 204);
  assert.equal((await call('https://b.test', env)).status, 204);
  assert.equal((await call('https://c.test', env)).status, 403);
});

test('cors-worker allows localhost only when ALLOW_LOCALHOST is "true"', async () => {
  assert.equal((await call('http://localhost:8080', base)).status, 403);
  const env = { ...base, ALLOW_LOCALHOST: 'true' };
  assert.equal((await call('http://localhost:8080', env)).status, 204);
  assert.equal((await call('http://127.0.0.1', env)).status, 204);
  assert.equal((await call('https://localhost:8080', env)).status, 403);
  assert.equal((await call('http://localhost.evil.example', env)).status, 403);
  assert.equal((await call('http://localhost:80@evil.example', env)).status, 403);
});
