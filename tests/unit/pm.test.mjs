import test from 'node:test';
import assert from 'node:assert/strict';
import { pmRuntimeFactory } from '../../js/pm.js';
import { exportPostmanCollection, importPostmanCollection } from '../../js/postman.js';

const run = pmRuntimeFactory();
const resp = { code: 200, status: 'OK', responseTime: 12, headers: [['Content-Type', 'application/json']], body: '{"id":5,"tags":["a","b"],"name":"Jay"}' };

test('pm.test records pass/fail with chai-like expect', async () => {
  const r = await run(`
    pm.test('status', () => pm.response.to.have.status(200));
    pm.test('json', () => { const j = pm.response.json(); pm.expect(j.id).to.equal(5); pm.expect(j.tags).to.include('a'); pm.expect(j).to.have.property('name', 'Jay'); pm.expect(j.tags).to.have.lengthOf(2); });
    pm.test('fails', () => pm.expect(1).to.equal(2));
    pm.test('not', () => pm.expect('abc').to.not.include('z'));
    pm.test('type', () => pm.expect([]).to.be.an('array'));
    pm.test('async', async () => { await Promise.resolve(); pm.expect(2).to.be.above(1); });
    pm.test('header', () => pm.response.to.have.header('content-type'));
  `, { response: resp, vars: {} });
  assert.equal(r.error, null);
  assert.deepEqual(r.tests.map((t) => [t.name, t.pass]), [['status', true], ['json', true], ['fails', false], ['not', true], ['type', true], ['async', true], ['header', true]]);
  assert.match(r.tests[2].error, /expected 1 to equal 2/);
});

test('variables across scopes; pre-request can mutate the request', async () => {
  const r = await run(`
    pm.environment.set('token', 'abc'); pm.globals.set('g', 1); pm.collectionVariables.set('c', 2);
    pm.variables.set('l', pm.environment.get('seed'));
    pm.request.headers.upsert({ key: 'X-T', value: pm.environment.get('token') });
    pm.request.url = pm.request.url + '?x=1';
    console.log('hello', { a: 1 });
  `, { request: { method: 'GET', url: 'https://x.test', headers: [] }, vars: { environment: { seed: 's' } } });
  assert.equal(r.error, null);
  assert.deepEqual(r.vars.environment, { seed: 's', token: 'abc' });
  assert.equal(r.vars.globals.g, 1); assert.equal(r.vars.collection.c, 2); assert.equal(r.vars.local.l, 's');
  assert.deepEqual(r.request.headers, [{ key: 'X-T', value: 'abc' }]);
  assert.equal(r.request.url, 'https://x.test?x=1');
  assert.equal(r.logs[0].text, 'hello {"a":1}');
});

test('pm.sendRequest (callback + promise), setNextRequest, script errors', async () => {
  const host = { sendRequest: async (spec) => ({ code: 201, status: 'Created', headers: [], body: JSON.stringify({ echo: spec.url }), responseTime: 1 }) };
  const r = await run(`
    pm.sendRequest('https://t.test/a', (err, res) => { pm.environment.set('cb', res.json().echo); });
    const res2 = await pm.sendRequest({ url: 'https://t.test/b', method: 'GET' });
    pm.environment.set('p', res2.code);
    pm.setNextRequest('Other');
  `, { vars: {} }, host);
  assert.equal(r.error, null);
  assert.equal(r.vars.environment.cb, 'https://t.test/a'); assert.equal(r.vars.environment.p, 201); assert.equal(r.nextRequest, 'Other');
  const bad = await run('throw new Error("boom")', { vars: {} });
  assert.match(bad.error, /boom/);
  const syntax = await run('this is not js', { vars: {} });
  assert.match(syntax.error, /SyntaxError/);
});

test('Postman export -> import round trip keeps requests, folders, auth, scripts', () => {
  const col = { name: 'RT', vars: [{ key: 'b', value: 'v' }], authType: 'bearer', auth: { token: 'T' }, items: [{ type: 'folder', name: 'F', items: [{ name: 'R', method: 'POST', url: 'https://x.test/a', params: [{ key: 'p', value: '1', enabled: true }], headers: [{ key: 'H', value: 'v', enabled: true }], bodyType: 'json', body: '{"a":1}', authType: 'basic', auth: { user: 'u', pass: 'p' }, scripts: { pre: 'a', test: 'b' } }] }] };
  const back = importPostmanCollection(exportPostmanCollection(col)).collection;
  const r = back.items[0].items[0];
  assert.equal(back.items[0].name, 'F'); assert.equal(back.authType, 'bearer');
  assert.equal(r.method, 'POST'); assert.equal(r.url, 'https://x.test/a'); assert.deepEqual(r.params.map((p) => p.key), ['p']);
  assert.equal(r.bodyType, 'json'); assert.deepEqual(r.auth, { user: 'u', pass: 'p' });
  assert.equal(r.scripts.pre, 'a'); assert.equal(r.scripts.test, 'b');
});
