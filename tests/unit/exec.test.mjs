import test from 'node:test';
import assert from 'node:assert/strict';
import { executeRequest, findRedacted } from '../../js/exec.js';
import { flatten, runCollection, parseDataFile } from '../../js/runner.js';
import { createJar, parseSetCookie } from '../../js/cookies.js';
import { pmRuntimeFactory } from '../../js/pm.js';

const run = pmRuntimeFactory();
const runScript = (code, ctx, opts) => run(code, ctx, { sendRequest: opts?.sendRequest });
const fakeTransport = (log = []) => ({ id: 'fake', async send(r) { log.push(r); return { status: 200, statusText: 'OK', headers: [['content-type', 'application/json']], bodyBuf: new TextEncoder().encode(JSON.stringify({ id: 7, url: r.url })).buffer, ms: 5, setCookies: ['sid=abc; Path=/'] }; } });
const req = (over = {}) => ({ name: 'R', method: 'GET', url: '{{base}}/items', params: [], headers: [], bodyType: 'none', body: '', formData: [], authType: 'inherit', auth: {}, ...over });

test('executeRequest: pre script edits request + vars, test script reads response and stores var', async () => {
  const sent = [];
  const scopes = { globals: {}, collection: { base: 'https://api.test' }, environment: {}, local: {} };
  const out = await executeRequest(req(), {
    scopes, transport: fakeTransport(sent), runScript, authChain: [{ authType: 'bearer', auth: { token: '{{tok}}' } }],
    scripts: [
      { label: 'col', pre: "pm.environment.set('tok','T1'); pm.request.headers.add({key:'X-Pre',value:'1'});", test: "pm.test('ok', () => pm.response.to.have.status(200)); pm.environment.set('id', pm.response.json().id);" },
    ],
  });
  assert.equal(sent[0].url, 'https://api.test/items');
  assert.equal(sent[0].headers.Authorization, 'Bearer T1');
  assert.equal(sent[0].headers['X-Pre'], '1');
  assert.deepEqual(out.tests.map((t) => [t.name, t.pass]), [['ok', true]]);
  assert.equal(scopes.environment.id, 7);
});

test('disabled scripts are skipped; cookie jar used on non-direct transports only', async () => {
  const sent = [];
  const jar = createJar();
  const scopes = { globals: {}, collection: { base: 'https://api.test' }, environment: {}, local: {} };
  let ran = false;
  const spy = async (...a) => { ran = true; return runScript(...a); };
  await executeRequest(req(), { scopes, transport: fakeTransport(sent), runScript: spy, jar, scripts: [{ pre: 'throw new Error("no")', enabled: false }] });
  assert.equal(ran, false);
  await executeRequest(req(), { scopes, transport: fakeTransport(sent), runScript, jar });
  assert.equal(sent[1].headers.Cookie, 'sid=abc');
  const direct = [];
  const t = fakeTransport(direct); t.id = 'direct';
  await executeRequest(req(), { scopes, transport: t, runScript, jar });
  assert.equal(direct[0].headers.Cookie, undefined);
});

test('cookie jar: domain/path/secure/expiry semantics', () => {
  const jar = createJar();
  jar.add(['a=1; Path=/', 'b=2; Domain=example.com; Path=/api; Secure', 'old=3; Max-Age=-1'], 'https://www.example.com/x');
  assert.equal(jar.headerFor('https://www.example.com/x'), 'a=1');
  assert.equal(jar.headerFor('https://www.example.com/api/v1'), 'b=2; a=1');
  assert.equal(jar.headerFor('http://www.example.com/api/v1'), 'a=1');
  assert.equal(jar.headerFor('https://other.com/'), '');
  assert.equal(parseSetCookie('=x', 'https://a.test'), null);
});

test('flatten inherits auth + scripts; runner honours iterations, stopOnFail, setNextRequest, data rows', async () => {
  const col = { name: 'C', authType: 'bearer', auth: { token: 'c' }, scripts: { pre: 'p', test: '' }, items: [
    { type: 'folder', name: 'F', items: [req({ name: 'A' }), req({ name: 'B' })] }, req({ name: 'C', authType: 'none' }) ] };
  const items = flatten(col);
  assert.deepEqual(items.map((i) => i.path), ['C / F', 'C / F', 'C']);
  assert.equal(items[0].authChain[0].authType, 'bearer'); assert.equal(items[0].scripts.length, 1);

  const calls = [];
  const exec = async (item) => { calls.push(item.req.name); return { status: item.req.name === 'B' ? 500 : 200, ms: 1, tests: [] }; };
  const all = await runCollection({ items, iterations: 2, executeFor: exec });
  assert.equal(all.summary.total, 6); assert.equal(all.summary.failed, 2);
  calls.length = 0;
  const stop = await runCollection({ items, stopOnFail: true, executeFor: exec });
  assert.deepEqual(calls, ['A', 'B']); assert.equal(stop.summary.stopped, true);
  calls.length = 0;
  await runCollection({ items, executeFor: async (item) => { calls.push(item.req.name); return { status: 200, ms: 1, tests: [], nextRequest: item.req.name === 'A' ? 'C' : undefined }; } });
  assert.deepEqual(calls, ['A', 'C']);
  const rows = []; await runCollection({ items: [items[0]], dataRows: [{ n: '1' }, { n: '2' }], executeFor: async (_i, { row }) => { rows.push(row.n); return { status: 200, ms: 1, tests: [] }; } });
  assert.deepEqual(rows, ['1', '2']);
});

test('parseDataFile: csv with quotes and json array', () => {
  assert.deepEqual(parseDataFile('a,b\n1,"x,y"\n2,"q""r"'), [{ a: '1', b: 'x,y' }, { a: '2', b: 'q"r' }]);
  assert.deepEqual(parseDataFile('[{"a":1}]'), [{ a: 1 }]);
});

test('requests that still contain the [REDACTED] storage placeholder are blocked with a clear message', async () => {
  const scopes = { globals: {}, collection: { base: 'https://api.test' }, environment: {}, local: {} };
  const sent = [];
  await assert.rejects(executeRequest(req({ authType: 'bearer', auth: { token: '[REDACTED]' } }), { scopes, transport: fakeTransport(sent), runScript }), /header "Authorization" still contains "\[REDACTED\]"/);
  assert.equal(sent.length, 0, 'nothing was sent');
  assert.deepEqual(findRedacted({ url: 'https://x/?a=[REDACTED]', headers: { 'X-K': '[REDACTED]' }, body: '{"p":"[REDACTED]"}', formParts: [{ key: 'f', value: '[REDACTED]', type: 'text' }] }), ['URL', 'header "X-K"', 'body', 'form field "f"']);
  // a {{variable}} token is fine
  const ok = await executeRequest(req({ authType: 'bearer', auth: { token: '{{tok}}' } }), { scopes: { ...scopes, environment: { tok: 'T' } }, transport: fakeTransport(sent), runScript });
  assert.equal(ok.nr.status, 200);
});
