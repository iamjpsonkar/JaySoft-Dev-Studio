import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCurl, parseCurlMany, tokenize, isCurlCommand, toCurl } from '../../js/curl.js';

test('tokenize handles quotes, ANSI-C and continuations', () => {
  assert.deepEqual(tokenize(`curl -H 'A: b c' "x\\"y" $'a\\nb' \\\n  --foo`), ['curl', '-H', 'A: b c', 'x"y', 'a\nb', '--foo']);
});

test('isCurlCommand', () => {
  assert.ok(isCurlCommand('curl https://x.test'));
  assert.ok(isCurlCommand('  $ curl -X POST x'));
  assert.ok(!isCurlCommand('https://x.test'));
});

test('simple GET splits query into params', () => {
  const { request: r } = parseCurl("curl 'https://api.test/users?id=1&name=a%20b'");
  assert.equal(r.method, 'GET');
  assert.equal(r.url, 'https://api.test/users');
  assert.deepEqual(r.params.map((p) => [p.key, p.value]), [['id', '1'], ['name', 'a b']]);
});

test('JSON POST with bearer token moves auth to Auth tab', () => {
  const { request: r } = parseCurl(`curl -X POST https://api.test/x -H 'Content-Type: application/json' -H 'Authorization: Bearer abc' -d '{"a":1}'`);
  assert.equal(r.method, 'POST');
  assert.equal(r.bodyType, 'json');
  assert.equal(r.body, '{"a":1}');
  assert.equal(r.authType, 'bearer');
  assert.equal(r.auth.token, 'abc');
  assert.ok(!r.headers.some((h) => /authorization/i.test(h.key)));
});

test('method defaults to POST when data present, -u becomes basic auth', () => {
  const { request: r } = parseCurl('curl -u jay:s3cret --data-raw "k=v&a=b" https://api.test/form');
  assert.equal(r.method, 'POST');
  assert.equal(r.bodyType, 'form');
  assert.equal(r.authType, 'basic');
  assert.deepEqual(r.auth, { user: 'jay', pass: 's3cret' });
});

test('Basic Authorization header is decoded', () => {
  const b64 = Buffer.from('u:p').toString('base64');
  const { request: r } = parseCurl(`curl https://x.test -H 'Authorization: Basic ${b64}'`);
  assert.equal(r.authType, 'basic');
  assert.deepEqual(r.auth, { user: 'u', pass: 'p' });
});

test('-F multipart with file and text parts', () => {
  const { request: r } = parseCurl(`curl https://x.test/up -F 'name=Jay' -F 'file=@./a.png;type=image/png'`);
  assert.equal(r.bodyType, 'formdata');
  assert.deepEqual(r.formData.map((p) => [p.key, p.value, p.type]), [['name', 'Jay', 'text'], ['file', './a.png', 'file']]);
  assert.equal(r.method, 'POST');
});

test('-G moves data to query; -I means HEAD; --json sets headers', () => {
  const g = parseCurl('curl -G https://x.test/s -d q=1 -d r=2').request;
  assert.equal(g.method, 'GET');
  assert.deepEqual(g.params.map((p) => p.key), ['q', 'r']);
  assert.equal(parseCurl('curl -I https://x.test').request.method, 'HEAD');
  const j = parseCurl(`curl --json '{"a":1}' https://x.test`).request;
  assert.equal(j.method, 'POST');
  assert.equal(j.bodyType, 'json');
  assert.ok(j.headers.some((h) => h.key === 'Content-Type'));
});

test('combined short flags and --opt=value', () => {
  const { request: r, warnings } = parseCurl('curl -sSLk --request=PUT --header="X-A: 1" https://x.test');
  assert.equal(r.method, 'PUT');
  assert.ok(r.headers.some((h) => h.key === 'X-A' && h.value === '1'));
  assert.ok(warnings.some((w) => w.includes('-k')));
});

test('unknown flags and missing URL are reported, not silent', () => {
  assert.ok(parseCurl('curl --weird https://x.test').warnings.some((w) => w.includes('--weird')));
  assert.throws(() => parseCurl('curl -X POST'), /No URL/);
});

test('localhost without scheme gets http, other hosts https', () => {
  assert.equal(parseCurl('curl localhost:3000/a').request.url, 'http://localhost:3000/a');
  assert.equal(parseCurl('curl example.com/a').request.url, 'https://example.com/a');
});

test('Windows cmd style (Chrome "Copy as cURL (cmd)")', () => {
  const cmd = 'curl "https://x.test/a" ^\r\n  -H "accept: */*" ^\r\n  --data-raw "{^\\^"a^\\^":1}"';
  const { request: r } = parseCurl(cmd);
  assert.equal(r.url, 'https://x.test/a');
  assert.equal(r.body, '{"a":1}');
});

test('parseCurlMany splits multiple commands', () => {
  const { requests } = parseCurlMany("curl https://a.test\n\ncurl -X POST https://b.test -d x=1");
  assert.equal(requests.length, 2);
  assert.equal(requests[1].method, 'POST');
});

test('toCurl -> parseCurl round trip', () => {
  const src = { method: 'POST', url: 'https://x.test/p', headers: { 'Content-Type': 'application/json', 'X-K': "it's" }, body: '{"a":"it\'s"}' };
  const { request: r } = parseCurl(toCurl(src));
  assert.equal(r.method, 'POST');
  assert.equal(r.url, src.url);
  assert.equal(r.body, src.body);
  assert.ok(r.headers.some((h) => h.key === 'X-K' && h.value === "it's"));
});
