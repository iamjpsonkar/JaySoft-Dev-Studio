import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AGENT = fileURLToPath(new URL('../../agent/dev-studio-agent.mjs', import.meta.url));
const TOKEN = 'test-token';
const ORIGIN = 'https://iamjpsonkar.github.io';

function startTarget() {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const chunks = []; req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (req.url === '/redir') { res.writeHead(302, { location: '/final' }); return res.end(); }
        if (req.url === '/cookie') { res.writeHead(200, { 'set-cookie': ['a=1; Path=/', 'b=2'] }); return res.end('ok'); }
        res.writeHead(200, { 'content-type': 'application/json', 'x-seen-cookie': req.headers.cookie || '' });
        res.end(JSON.stringify({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString(), ua: req.headers['user-agent'] }));
      });
    }).listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }));
  });
}
function startAgent(port) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [AGENT, '--port', String(port), '--token', TOKEN], { stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(p); });
    p.on('error', reject);
  });
}
const send = (agentPort, spec, { token = TOKEN, origin = ORIGIN } = {}) => fetch(`http://127.0.0.1:${agentPort}/send`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-dsa-token': token, ...(origin ? { origin } : {}) }, body: JSON.stringify(spec),
});

test('agent: auth, origin allow-list, CORS/PNA preflight, forbidden headers, redirects, cookies, body', async (t) => {
  const { s, port: tp } = await startTarget();
  const agentPort = 18000 + Math.floor(Math.random() * 1000);
  const agent = await startAgent(agentPort);
  t.after(() => { agent.kill(); s.close(); });

  const pre = await fetch(`http://127.0.0.1:${agentPort}/send`, { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');

  assert.equal((await send(agentPort, { url: `http://127.0.0.1:${tp}/` }, { token: 'wrong' })).status, 401);
  assert.equal((await send(agentPort, { url: `http://127.0.0.1:${tp}/` }, { origin: 'https://evil.test' })).status, 403);

  const ok = await (await send(agentPort, { method: 'POST', url: `http://127.0.0.1:${tp}/echo`, headers: { Cookie: 'sid=9', 'User-Agent': 'custom/1' }, bodyBase64: Buffer.from('hi').toString('base64'), followRedirects: true })).json();
  assert.equal(ok.status, 200);
  const body = JSON.parse(Buffer.from(ok.bodyBase64, 'base64').toString());
  assert.deepEqual([body.method, body.body, body.ua], ['POST', 'hi', 'custom/1']);
  assert.ok(ok.headers.some(([k, v]) => k.toLowerCase() === 'x-seen-cookie' && v === 'sid=9'), 'forbidden Cookie header is sent');

  const redir = await (await send(agentPort, { url: `http://127.0.0.1:${tp}/redir`, followRedirects: true })).json();
  assert.equal(redir.redirected, true); assert.equal(JSON.parse(Buffer.from(redir.bodyBase64, 'base64').toString()).url, '/final');
  const noFollow = await (await send(agentPort, { url: `http://127.0.0.1:${tp}/redir`, followRedirects: false })).json();
  assert.equal(noFollow.status, 302);

  const ck = await (await send(agentPort, { url: `http://127.0.0.1:${tp}/cookie` })).json();
  assert.deepEqual(ck.setCookies, ['a=1; Path=/', 'b=2']);

  const bad = await (await send(agentPort, { url: 'ftp://x.test' })).json();
  assert.match(bad.error, /http\(s\)/);
  const refused = await (await send(agentPort, { url: 'http://127.0.0.1:1/' })).json();
  assert.match(refused.error, /ECONNREFUSED/);
});
