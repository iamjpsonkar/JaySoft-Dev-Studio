import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResolvedRequest, mergeVars, resolveText, effectiveAuth, forbiddenHeadersIn } from '../../js/build-request.js';
import { importText } from '../../js/import.js';

const base = { method: 'GET', url: 'https://api.test/{{path}}', params: [{ key: 'q', value: '{{q}}', enabled: true }, { key: 'off', value: '1', enabled: false }], headers: [{ key: 'X-A', value: '1', enabled: true }], bodyType: 'none', body: '', formData: [], authType: 'none', auth: {} };

test('variables resolve with scope priority local > env > collection > globals', () => {
  const vars = mergeVars({ a: 'g', b: 'g' }, [{ key: 'a', value: 'c' }], { a: 'e' }, { b: 'l' });
  assert.deepEqual(vars, { a: 'e', b: 'l' });
  assert.equal(resolveText('{{a}}-{{b}}-{{missing}}', vars), 'e-l-{{missing}}');
  assert.match(resolveText('{{$guid}}', {}), /^[0-9a-f-]{36}$/);
});

test('url, params, headers resolved; disabled params skipped; unresolved reported', () => {
  const r = buildResolvedRequest(base, { vars: { path: 'users', q: 'a b' } });
  assert.equal(r.url, 'https://api.test/users?q=a+b');
  assert.equal(r.headers['X-A'], '1');
  const r2 = buildResolvedRequest(base, { vars: { path: 'x' } });
  assert.deepEqual(r2.unresolved, ['q']);
  assert.ok(r2.warnings[0].includes('{{q}}'));
});

test('auth types and inheritance', () => {
  assert.equal(buildResolvedRequest({ ...base, url: 'https://x.test', authType: 'bearer', auth: { token: 'T' } }).headers.Authorization, 'Bearer T');
  assert.equal(buildResolvedRequest({ ...base, url: 'https://x.test', authType: 'basic', auth: { user: 'u', pass: 'p' } }).headers.Authorization, `Basic ${Buffer.from('u:p').toString('base64')}`);
  const q = buildResolvedRequest({ ...base, url: 'https://x.test', params: [], authType: 'apikey', auth: { keyName: 'k', keyValue: 'v', keyIn: 'query' } });
  assert.equal(q.url, 'https://x.test/?k=v');
  assert.deepEqual(effectiveAuth({ authType: 'inherit' }, [{ authType: 'inherit' }, { authType: 'bearer', auth: { token: 'C' } }]), { authType: 'bearer', auth: { token: 'C' } });
  const inh = buildResolvedRequest({ ...base, url: 'https://x.test', authType: 'inherit' }, { authChain: [{ authType: 'bearer', auth: { token: 'F' } }] });
  assert.equal(inh.headers.Authorization, 'Bearer F');
});

test('bodies: json default header, form, graphql, multipart drops content-type, GET has no body', () => {
  const j = buildResolvedRequest({ ...base, method: 'POST', url: 'https://x.test', bodyType: 'json', body: '{"a":"{{q}}"}' }, { vars: { q: '1' } });
  assert.equal(j.body, '{"a":"1"}'); assert.equal(j.headers['Content-Type'], 'application/json');
  const g = buildResolvedRequest({ ...base, method: 'POST', url: 'https://x.test', bodyType: 'graphql', body: '{ me }', gqlVars: '{"id":1}' });
  assert.deepEqual(JSON.parse(g.body), { query: '{ me }', variables: { id: 1 } });
  const m = buildResolvedRequest({ ...base, method: 'POST', url: 'https://x.test', headers: [{ key: 'Content-Type', value: 'multipart/form-data' }], bodyType: 'formdata', formData: [{ key: 'a', value: 'b', enabled: true }] });
  assert.equal(m.bodyKind, 'multipart'); assert.equal(m.headers['Content-Type'], undefined); assert.equal(m.formParts.length, 1);
  assert.equal(buildResolvedRequest({ ...base, url: 'https://x.test', bodyType: 'json', body: '{}' }).body, null);
});

test('throws on empty URL; flags forbidden headers', () => {
  assert.throws(() => buildResolvedRequest({ ...base, url: '  ' }), /Enter a URL/);
  assert.deepEqual(forbiddenHeadersIn({ Cookie: 'a', 'X-Ok': '1', 'Sec-Fetch-Mode': 'x' }), ['Cookie', 'Sec-Fetch-Mode']);
});

test('importText: curl, postman collection (folders, auth, disabled scripts), environment, openapi, errors', () => {
  assert.equal(importText('curl https://x.test').kind, 'curl');
  const col = importText(JSON.stringify({
    info: { name: 'C', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{t}}' }] },
    variable: [{ key: 'base', value: 'https://api.test' }],
    item: [{ name: 'Users', item: [{ name: 'List', event: [{ listen: 'test', script: { exec: ['pm.test("ok", () => {});'] } }], request: { method: 'GET', header: [{ key: 'A', value: 'b' }], url: { raw: '{{base}}/users/:id?x=1', query: [{ key: 'x', value: '1' }], variable: [{ key: 'id', value: '7' }] } } }] },
      { name: 'Create', request: { method: 'POST', url: '{{base}}/users', body: { mode: 'raw', raw: '{"a":1}', options: { raw: { language: 'json' } } }, auth: { type: 'noauth' } } }],
  }));
  assert.equal(col.kind, 'postman-collection');
  const c = col.collection;
  assert.equal(c.authType, 'bearer'); assert.equal(c.vars[0].key, 'base');
  assert.equal(c.items[0].type, 'folder');
  const list = c.items[0].items[0];
  assert.equal(list.url, '{{base}}/users/7'); assert.equal(list.authType, 'inherit'); assert.equal(list.scripts.enabled, false);
  assert.ok(col.warnings.some((w) => w.includes('DISABLED')));
  assert.equal(c.items[1].bodyType, 'json'); assert.equal(c.items[1].authType, 'none');
  const env = importText(JSON.stringify({ name: 'Dev', values: [{ key: 'a', value: '1', type: 'secret', enabled: true }] }));
  assert.equal(env.kind, 'postman-environment'); assert.equal(env.environment.vars[0].secret, true);
  const oa = importText(JSON.stringify({ openapi: '3.0.0', info: { title: 'API' }, servers: [{ url: 'https://o.test/v1' }], components: { securitySchemes: { b: { type: 'http', scheme: 'bearer' } } }, security: [{ b: [] }],
    paths: { '/pets/{id}': { get: { tags: ['pets'], summary: 'Get pet', parameters: [{ name: 'id', in: 'path', required: true }, { name: 'limit', in: 'query' }] }, post: { tags: ['pets'], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } } } } } } }));
  assert.equal(oa.kind, 'openapi');
  assert.equal(oa.collection.vars.find((v) => v.key === 'baseUrl').value, 'https://o.test/v1');
  assert.equal(oa.collection.items[0].name, 'pets'); assert.equal(oa.collection.items[0].items.length, 2);
  assert.equal(oa.collection.items[0].items[0].authType, 'bearer');
  assert.deepEqual(JSON.parse(oa.collection.items[0].items[1].body), { name: 'string' });
  assert.throws(() => importText('hello'), /Unrecognised/);
  assert.throws(() => importText('openapi: 3.0.0\npaths: {}'), /YAML/);
});
