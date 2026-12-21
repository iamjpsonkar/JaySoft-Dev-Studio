#!/usr/bin/env node
// Dev Studio local agent: performs HTTP requests on your machine so the browser app is not limited by CORS.
// Zero dependencies (Node >= 18). Binds to 127.0.0.1 only, requires a token, and only accepts allow-listed browser origins.
//
//   node agent/dev-studio-agent.mjs [--port 7878] [--origin https://you.github.io] [--token <t>]
//
// Env: DSA_TOKEN, DSA_PORT. Logs method/host/status only, never headers, bodies or the token.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const args = process.argv.slice(2);
const opt = (name) => { const out = []; args.forEach((a, i) => { if (a === `--${name}`) out.push(args[i + 1]); else if (a.startsWith(`--${name}=`)) out.push(a.slice(name.length + 3)); }); return out; };
const PORT = parseInt(opt('port')[0] || process.env.DSA_PORT || '7878', 10);
const TOKEN = opt('token')[0] || process.env.DSA_TOKEN || randomBytes(16).toString('hex');
const ORIGINS = new Set(['https://iamjpsonkar.github.io', ...opt('origin')]);
const MAX_BODY = 25 * 1024 * 1024;
const MAX_REDIRECTS = 10;

const isLocalOrigin = (o) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o || '');
const originAllowed = (o) => !!o && (ORIGINS.has(o) || isLocalOrigin(o));
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);

function cors(res, origin) {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-dsa-token');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');
}
const json = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function decode(buf, enc) {
  const e = String(enc || '').toLowerCase();
  try {
    if (e === 'gzip' || e === 'x-gzip') return zlib.gunzipSync(buf);
    if (e === 'deflate') return zlib.inflateSync(buf);
    if (e === 'br') return zlib.brotliDecompressSync(buf);
  } catch { /* fall through: return raw bytes */ }
  return buf;
}

function once(spec, url, method, headers, body) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, { method, headers, rejectUnauthorized: !spec.insecure, timeout: spec.timeoutMs }, (res) => {
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(new Error('Response too large')); } else chunks.push(c); });
      res.on('end', () => resolve({ res, raw: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error(`Timed out after ${spec.timeoutMs} ms`), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    if (body && body.length) req.write(body);
    req.end();
  });
}

async function perform(spec) {
  let url = new URL(spec.url);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http(s) URLs are allowed');
  let method = String(spec.method || 'GET').toUpperCase();
  const headers = { ...(spec.headers || {}) };
  const lower = (n) => Object.keys(headers).find((k) => k.toLowerCase() === n);
  if (!lower('accept-encoding')) headers['accept-encoding'] = 'gzip, deflate, br';
  if (!lower('user-agent')) headers['user-agent'] = 'JaySoft-Dev-Studio-Agent';
  let body = spec.bodyBase64 ? Buffer.from(spec.bodyBase64, 'base64') : null;
  const started = Date.now();
  let redirected = false;
  for (let hop = 0; ; hop++) {
    const h = { ...headers };
    const cl = Object.keys(h).find((k) => k.toLowerCase() === 'content-length'); if (cl) delete h[cl];
    if (body && body.length) h['content-length'] = String(body.length);
    const { res, raw } = await once(spec, url, method, h, body);
    const status = res.statusCode;
    if (spec.followRedirects && [301, 302, 303, 307, 308].includes(status) && res.headers.location && hop < MAX_REDIRECTS) {
      const next = new URL(res.headers.location, url);
      if (next.origin !== url.origin) for (const k of Object.keys(headers)) if (/^(authorization|cookie)$/i.test(k)) delete headers[k];
      if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) { method = 'GET'; body = null; for (const k of Object.keys(headers)) if (/^content-(type|length)$/i.test(k)) delete headers[k]; }
      url = next; redirected = true; continue;
    }
    const buf = decode(raw, res.headers['content-encoding']);
    const outHeaders = [];
    for (let i = 0; i < res.rawHeaders.length; i += 2) {
      const k = res.rawHeaders[i];
      if (/^content-(encoding|length)$/i.test(k)) continue;
      outHeaders.push([k, res.rawHeaders[i + 1]]);
    }
    return { status, statusText: res.statusMessage || '', headers: outHeaders, bodyBase64: buf.toString('base64'), ms: Date.now() - started, setCookies: res.headers['set-cookie'] || [], redirected, finalUrl: url.toString() };
  }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const host = String(req.headers.host || '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') return json(res, 403, { error: 'Bad Host header' }); // DNS-rebinding guard
  if (origin && !originAllowed(origin)) { log(`rejected origin ${origin}`); return json(res, 403, { error: 'Origin not allowed. Start the agent with --origin <your-origin>.' }); }
  if (origin) cors(res, origin);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (!safeEq(req.headers['x-dsa-token'] || '', TOKEN)) return json(res, 401, { error: 'Invalid or missing token' });
  try {
    if (req.method === 'GET' && req.url === '/ping') return json(res, 200, { ok: true, agent: 'dev-studio', node: process.version });
    if (req.method === 'POST' && req.url === '/send') {
      const spec = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      spec.timeoutMs = Math.max(1, Math.min(parseInt(spec.timeoutMs, 10) || 30000, 300000));
      try {
        const out = await perform(spec);
        log(`${String(spec.method).toUpperCase()} ${new URL(spec.url).host} -> ${out.status} (${out.ms} ms)`);
        return json(res, 200, out);
      } catch (e) {
        log(`${String(spec.method).toUpperCase()} ${(() => { try { return new URL(spec.url).host; } catch { return '?'; } })()} failed: ${e.code || e.message}`);
        return json(res, 200, { error: `${e.code ? `${e.code}: ` : ''}${e.message}` });
      }
    }
    return json(res, 404, { error: 'Not found' });
  } catch (e) { return json(res, e.status || 400, { error: e.message }); }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Dev Studio agent listening on http://127.0.0.1:${PORT}`);
  console.log(`Token: ${TOKEN}`);
  console.log(`Allowed origins: ${[...ORIGINS].join(', ')} + http://localhost / 127.0.0.1`);
  console.log('Paste the URL and token into API Client -> Transport settings.');
});
