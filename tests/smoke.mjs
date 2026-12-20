import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const root = normalize(join(__dirname, '..'));

async function loadPlaywright() {
  const tries = [
    process.env.PLAYWRIGHT_MODULE,
    '/home/iamjpsonkar/.hermes/hermes-agent/node_modules/playwright/index.mjs',
    'playwright',
  ].filter(Boolean);
  let last;
  for (const t of tries) {
    try { return await import(t); } catch (e) { last = e; }
  }
  throw last || new Error('Playwright not found. Set PLAYWRIGHT_MODULE or install playwright.');
}

const MIME = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png',
  '.svg':'image/svg+xml', '.ico':'image/x-icon', '.txt':'text/plain; charset=utf-8',
};

function startServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        let p = decodeURIComponent(url.pathname);
        if (p === '/') p = '/index.html';
        const file = normalize(join(root, p));
        if (!file.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
        const data = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404); res.end('not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function waitFor(fn, msg, timeout=4000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { try { if (await fn()) return; } catch {} await new Promise(r=>setTimeout(r,50)); }
  throw new Error(msg);
}

async function main() {
  const { chromium } = await loadPlaywright();
  const executablePath = process.env.CHROME_PATH || '/home/iamjpsonkar/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell';
  const { server, base } = await startServer();
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e)));

  await page.addInitScript(() => {
    window.__mockApi = { mode: 'ok', lastRequest: null };
    const jsonRes = (body, status=200, headers={'content-type':'application/json'}) =>
      new Response(body, { status, statusText: status===200?'OK':status===500?'Internal Server Error':'Error', headers });
    window.fetch = async (url, opts={}) => {
      window.__mockApi.lastRequest = { url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body };
      const mode = window.__mockApi.mode;
      await new Promise(r => setTimeout(r, 20));
      if (opts.signal?.aborted) { const e = new Error('Aborted'); e.name='AbortError'; throw e; }
      if (mode === 'network') throw new TypeError('Failed to fetch');
      if (mode === 'timeout') return await new Promise((_, rej) => { opts.signal?.addEventListener('abort', () => { const e=new Error('Aborted'); e.name='AbortError'; rej(e); }, {once:true}); });
      if (mode === 'cors') return jsonRes('{"ok":true}', 200, {'content-type':'application/json'});
      if (mode === 'http500') return jsonRes(JSON.stringify({error:'boom'}), 500);
      return jsonRes(JSON.stringify({ok:true, name:'dev'}), 200);
    };
  });

  await page.goto(base, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });

  const openTool = async (name) => { await page.click(`[data-tool="${name}"]`); await waitFor(async()=>page.isVisible(`#tool-${name}:not([hidden])`), `tool ${name} not visible`); };
  const val = (sel) => page.inputValue(sel);
  const text = (sel) => page.textContent(sel);

  // Base64
  await openTool('base64');
  await page.fill('#b64In', 'Hello ✓');
  await page.click('#b64Enc');
  assert(await val('#b64Out') === 'SGVsbG8g4pyT', 'base64 encode');
  await page.fill('#b64In', 'SGVsbG8g4pyT');
  await page.click('#b64Dec');
  assert(await val('#b64Out') === 'Hello ✓', 'base64 decode');

  // URL
  await openTool('url');
  await page.fill('#urlIn', 'hello world/&?=');
  await page.click('#urlEnc');
  assert((await val('#urlOut')).includes('hello%20world'), 'url encode');
  await page.click('#urlDec');
  assert(await val('#urlOut') === 'hello world/&?=', 'url decode');
  await page.fill('#urlIn', 'https://example.com/a?name=Jay&role=dev&role=admin');
  await page.click('#urlParse');
  const qp = await val('#urlOut');
  assert(qp.includes('"name"') && qp.includes('Jay') && qp.includes('"role"'), 'url parse query');
  await page.click('#urlEncFull');
  assert((await val('#urlOut')).startsWith('https://example.com/'), 'url encode URI');

  // JSON format/validate/sort
  await openTool('json');
  await page.fill('#jsonIn', '{"b":1,"a":{"d":2,"c":1}}');
  await page.click('#jsonFmt');
  const fmt = await val('#jsonOut');
  assert(fmt.includes('\n') && fmt.includes('"a"'), 'json format');
  await page.fill('#jsonIn', '{"b":1,"a":{"d":2,"c":1}}');
  await page.click('#jsonSort');
  const sorted = await val('#jsonOut');
  assert(sorted.indexOf('"a"') < sorted.indexOf('"b"') && sorted.indexOf('"c"') < sorted.indexOf('"d"'), 'json sort keys');
  await page.click('#jsonMin');
  assert(!(await val('#jsonOut')).includes('\n  '), 'json minify');
  await page.fill('#jsonIn', '{"ok":true}');
  await page.click('#jsonVal');
  assert((await text('#jsonMeta')).toLowerCase().includes('valid'), 'json validate');

  // JSON diff
  await openTool('jsondiff');
  await page.fill('#jdiffA', '{"a":1,"b":2}');
  await page.fill('#jdiffB', '{"a":1,"b":3,"c":4}');
  await page.click('#jdiffRun');
  const diffOut = await text('#jdiffOut');
  assert(diffOut.includes('b') && (diffOut.includes('c') || diffOut.toLowerCase().includes('add') || diffOut.includes('+')), 'json diff');

  // JWT decode
  await openTool('jwt');
  const payload = Buffer.from(JSON.stringify({sub:'123',name:'Jay'})).toString('base64url');
  const header = Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
  await page.fill('#jwtIn', `${header}.${payload}.sig`);
  await page.click('#jwtDec');
  assert((await val('#jwtHeader')).includes('HS256'), 'jwt header');
  assert((await val('#jwtPayload')).includes('Jay'), 'jwt payload');

  // UUID / ULID
  await openTool('uuid');
  await page.fill('#uuidCount', '1');
  await page.click('#uuidGen');
  const u = (await val('#uuidOut')).trim();
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(u), 'uuid v4: '+u);
  await page.click('#ulidGen');
  const ul = (await val('#uuidOut')).trim();
  assert(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(ul), 'ulid: '+ul);

  // Hash
  await openTool('hash');
  await page.fill('#hashIn', 'hello');
  await page.click('#hashRun');
  await waitFor(async() => (await val('#hashSha256')).length > 20, 'hash sha256');
  assert((await val('#hashSha256')).length === 64, 'sha256 length');
  assert((await val('#hashSha1')).length === 40, 'sha1 length');

  // Regex
  await openTool('regex');
  await page.fill('#rePat', '(\\w+)');
  if (!(await page.isChecked('#reG'))) await page.check('#reG');
  await page.fill('#reIn', 'hello world');
  await page.click('#reRun');
  const reOut = await text('#reOut');
  assert(reOut.includes('hello') && reOut.includes('world'), 'regex matches');

  // Epoch
  await openTool('epoch');
  await page.fill('#epIn', '0');
  await page.click('#epToDate');
  assert((await text('#epUtc')).includes('1970'), 'epoch to date');
  await page.fill('#epDateIn', '1970-01-01T00:00:00Z');
  await page.click('#epToEpoch');
  assert((await text('#epSec')).trim() === '0', 'date to epoch');

  // CSV <-> JSON
  await openTool('csvjson');
  await page.fill('#csvIn', 'name,age\nJay,30\nAna,25');
  await page.click('#csvToJson');
  const j = await val('#csvOut');
  assert(j.includes('"name"') && j.includes('Jay') && j.includes('Ana'), 'csv to json');
  await page.fill('#csvIn', '[{"name":"Jay","age":30}]');
  await page.click('#jsonToCsv');
  const c = await val('#csvOut');
  assert(c.includes('name') && c.includes('Jay') && c.includes('30'), 'json to csv');

  // Case
  await openTool('case');
  await page.fill('#caseIn', 'Hello world from Dev Studio');
  await page.click('#caseRun');
  const caseVals = await page.$$eval('#caseOut input', els => els.map(e => e.value));
  assert(caseVals.includes('hello_world_from_dev_studio'), 'case snake');
  assert(caseVals.includes('hello-world-from-dev-studio'), 'case kebab');
  assert(caseVals.includes('helloWorldFromDevStudio'), 'case camel');

  // Lorem
  await openTool('lorem');
  await page.fill('#loremCount', '2');
  await page.click('#loremGen');
  const lorem = await val('#loremOut');
  assert(lorem.split(/\n\n+/).filter(Boolean).length >= 2, 'lorem paragraphs');

  // API client - mocked send, history, tabs, errors
  await openTool('api');
  await page.fill('#apiUrl', 'https://api.example.test/users');
  await page.fill('#apiReqName', 'Users list');
  await page.evaluate(() => { window.__mockApi.mode = 'ok'; });
  await page.click('#apiSend');
  await waitFor(async() => (await text('#apiStatusMeta')).includes('200'), 'api success status');
  assert((await text('#apiResBody')).includes('"ok": true') || (await text('#apiResBody')).includes('"ok":true'), 'api body');
  // history entry
  await page.click('[data-side-tab="history"]');
  await waitFor(async() => (await page.locator('#apiHistoryList .side-item').count()) > 0, 'history entry');
  // request tab create/switch
  await page.click('#apiNewTab');
  await waitFor(async() => (await page.locator('.req-tab').count()) >= 2, 'new tab');
  await page.fill('#apiUrl', 'https://api.example.test/second');
  await page.fill('#apiReqName', 'Second');
  // switch back to first tab (use DOM click to avoid pointer-interception flake on rerendered tabs)
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.req-tab')].find(t => t.textContent.includes('Users list'));
    if (tab) tab.click();
  });
  await waitFor(async() => (await val('#apiUrl')).includes('/users'), 'tab switch restores request');
  // error states
  await page.evaluate(() => { window.__mockApi.mode = 'http500'; });
  await page.click('#apiSend');
  await waitFor(async() => (await text('#apiStatusMeta')).includes('500'), 'api 500');
  await page.evaluate(() => { window.__mockApi.mode = 'network'; });
  await page.click('#apiSend');
  await waitFor(async() => /Network|CORS/i.test(await text('#apiStatusMeta')), 'api network error');
  // cancel
  await page.evaluate(() => { window.__mockApi.mode = 'timeout'; });
  await page.fill('#apiUrl', 'https://api.example.test/slow');
  await page.click('#apiSend');
  await waitFor(async() => await page.isEnabled('#apiCancel'), 'cancel enabled');
  await page.click('#apiCancel');
  await waitFor(async() => /Canceled/i.test(await text('#apiStatusMeta')), 'api canceled');

  if (pageErrors.length) throw new Error('Page errors:\n' + pageErrors.join('\n'));
  await browser.close();
  await new Promise(r => server.close(r));
  console.log('SMOKE TESTS PASSED');
}

main().catch((e) => { console.error(e); process.exit(1); });
