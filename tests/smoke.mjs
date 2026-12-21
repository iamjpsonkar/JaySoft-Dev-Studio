import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const root = normalize(join(__dirname, '..'));

async function loadPlaywright() {
  const tries = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright',
    '/home/iamjpsonkar/.hermes/hermes-agent/node_modules/playwright/index.mjs',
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
  // CHROME_PATH wins; otherwise use a locally installed Chrome/Chromium if present, else Playwright's bundled browser.
  const executablePath = process.env.CHROME_PATH || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find((p) => existsSync(p));
  const { server, base } = await startServer();
  const browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true, args: ['--no-sandbox'] });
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
      if (String(url).endsWith('/send')) {
        const spec = JSON.parse(opts.body || '{}');
        window.__mockApi.lastAgentSpec = spec;
        return new Response(JSON.stringify({ status: 201, statusText: 'Created', headers: [['content-type','application/json'],['x-agent','1']], bodyBase64: btoa('{"via":"agent"}'), ms: 7, setCookies: ['sid=abc; Path=/'] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (opts.signal?.aborted) { const e = new Error('Aborted'); e.name='AbortError'; throw e; }
      if (mode === 'network') throw new TypeError('Failed to fetch');
      if (mode === 'html') return new Response('<h1>Hi</h1><script>window.x=1</script>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (mode === 'timeout') return await new Promise((_, rej) => { opts.signal?.addEventListener('abort', () => { const e=new Error('Aborted'); e.name='AbortError'; rej(e); }, {once:true}); });
      if (mode === 'cors') return jsonRes('{"ok":true}', 200, {'content-type':'application/json'});
      if (mode === 'http500') return jsonRes(JSON.stringify({error:'boom'}), 500);
      return jsonRes(JSON.stringify({ok:true, name:'dev'}), 200);
    };
  });

  await page.goto(base, { waitUntil: 'load' });
  // The app defaults to the hosted proxy; these tests mock fetch for the direct transport, so pin it.
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('devstudio.api.transport', JSON.stringify({ mode: 'direct' })); });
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
  {
    const before = await page.locator('.req-tab').count();
    await page.locator('.req-tab .close').last().click();
    await waitFor(async () => (await page.locator('.req-tab').count()) === before - 1, 'request tab closes via its × button');
    await page.click('#apiNewTab');
    await waitFor(async () => (await page.locator('.req-tab').count()) === before, 'new tab restored after close');
  }
  // pane layout: request-only / response-only / split
  await page.click('#wbViewSeg [data-view="response"]');
  assert(!(await page.isVisible('#wbReq')) && (await page.isVisible('#wbRes')), 'response-only hides the request pane');
  await page.click('#wbViewSeg [data-view="request"]');
  assert((await page.isVisible('#wbReq')) && !(await page.isVisible('#wbRes')), 'request-only hides the response pane');
  await page.click('#wbViewSeg [data-view="split"]');
  assert((await page.isVisible('#wbReq')) && (await page.isVisible('#wbRes')), 'split shows both panes');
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


  // ---------- API workbench: layout ----------
  await page.click('[data-tool="api"]');
  await page.evaluate(() => { window.__mockApi.mode = 'ok'; });
  const box = async (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; }, sel);
  const reqBox = await box('#wbReq'); const resBox = await box('#wbRes');
  assert(resBox.top >= reqBox.bottom - 1, 'response pane is docked below the request pane');
  const rh = reqBox.height;
  const rz = await box('#wbResizer');
  await page.mouse.move((rz.left + rz.right) / 2, (rz.top + rz.bottom) / 2);
  await page.mouse.down(); await page.mouse.move((rz.left + rz.right) / 2, rz.top + 120, { steps: 5 }); await page.mouse.up();
  assert(Math.abs((await box('#wbReq')).height - rh) > 40, 'splitter drag resizes the request pane');
  await page.click('#apiMenu summary'); await page.click('#apiLayoutToggle');
  assert(await page.evaluate(() => document.querySelector('#wbSplit').classList.contains('dock-right')), 'dock right toggle');
  await page.click('#apiMenu summary'); await page.click('#apiLayoutToggle');

  // ---------- cURL paste into the URL bar ----------
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text', "curl -X POST 'https://api.example.test/items?x=1' \\\n  -H 'Content-Type: application/json' -H 'X-Trace: t1' \\\n  -H 'Authorization: Bearer tok123' \\\n  -d '{\"name\":\"demo\"}'");
    document.getElementById('apiUrl').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  assert(await val('#apiMethod') === 'POST', 'curl paste sets method');
  assert(await val('#apiUrl') === 'https://api.example.test/items', 'curl paste sets url without query');
  assert(await val('#apiBody') === '{"name":"demo"}', 'curl paste sets body');
  assert(await val('#apiAuthType') === 'bearer' && await val('#apiToken') === 'tok123', 'curl paste moves bearer token to Auth');
  assert((await page.locator('#apiParams input[placeholder="Key"]').first().inputValue()) === 'x', 'curl paste sets query params');
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiStatusMeta')).includes('200'), 'send after curl import');
  const sent = await page.evaluate(() => window.__mockApi.lastRequest);
  assert(sent.url === 'https://api.example.test/items?x=1' && sent.method === 'POST' && sent.headers.Authorization === 'Bearer tok123' && sent.headers['X-Trace'] === 't1', 'imported curl request is sent faithfully');

  // ---------- import dialog: Postman collection with folder + disabled script ----------
  const pmCol = { info: { name: 'Demo API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, variable: [{ key: 'base', value: 'https://api.example.test' }],
    item: [{ name: 'Users', item: [{ name: 'List users', event: [{ listen: 'test', script: { exec: ["pm.test('has ok', () => pm.expect(pm.response.json().ok).to.equal(true));"] } }], request: { method: 'GET', url: '{{base}}/users' } }] }, { name: 'Ping', request: { method: 'GET', url: '{{base}}/ping' } }] };
  await page.click('#apiRailImport');
  await page.fill('#impText', JSON.stringify(pmCol));
  await waitFor(async () => (await text('#impPreview')).includes('Postman collection'), 'import detects postman');
  await page.click('#impGo');
  await waitFor(async () => (await text('#modalBody')).includes('Imported collection'), 'import result view (with script warning) is shown');
  assert((await text('#modalBody')).includes('DISABLED'), 'import warns that scripts were imported disabled');
  await page.click('#modal .btn.primary');
  await waitFor(async () => !(await page.isVisible('#modal')), 'import dialog closed');
  await waitFor(async () => (await page.locator('.tree-node[data-kind="col"]', { hasText: 'Demo API' }).count()) > 0, 'collection appears in tree');
  await waitFor(async () => (await page.locator('.tree-node', { hasText: 'Users' }).count()) > 0, 'folder rendered');
  assert((await page.locator('.tree-node[data-kind="folder"]', { hasText: 'Users' }).count()) === 1, 'folder node');

  // new folder through the modal (no prompt())
  await page.hover('.tree-node[data-kind="col"]:has-text("Demo API")');
  await page.click('.tree-node[data-kind="col"]:has-text("Demo API") [data-act="addfolder"]');
  await page.fill('#askInput', 'Admin');
  await page.click('#modal .btn.primary');
  await waitFor(async () => (await page.locator('.tree-node[data-kind="folder"]', { hasText: 'Admin' }).count()) === 1, 'new folder created');

  // ---------- collection variables + scripts (imported scripts are disabled until enabled) ----------
  await page.click('.tree-node[data-kind="req"]:has-text("List users")');
  await waitFor(async () => (await val('#apiUrl')) === '{{base}}/users', 'saved request opens in tab');
  await page.click('[data-api-tab="tests"]');
  await page.click('[data-api-tab="pre"]');
  assert(await page.isVisible('#apiScriptBanner'), 'imported scripts banner is shown');
  assert(!(await page.isChecked('#apiScriptsEnabled')), 'imported scripts start disabled');
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiStatusMeta')).includes('200'), 'collection request uses collection variable {{base}}');
  assert((await page.evaluate(() => window.__mockApi.lastRequest.url)) === 'https://api.example.test/users', 'collection var resolved');
  await page.click('[data-res-tab="tests"]');
  assert(!(await text('#apiTestsResults')).includes('has ok'), 'disabled script does not run');
  await page.check('#apiScriptsEnabled');
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiTestsResults')).includes('PASS — has ok'), 'enabled script test passes');
  await page.click('#apiSaveReq'); // persist the enabled script back into the collection item
  await waitFor(async () => (await text('#toast')).includes('Request updated'), 'save updates the bound collection item in place');

  // handwritten pre-request + test scripts via a worker, incl. env var set by pre-request
  await page.click('#apiNewTab');
  await page.fill('#apiUrl', 'https://api.example.test/scripted?t={{stamp}}');
  await page.click('[data-api-tab="pre"]');
  await page.fill('#apiPreScript', "pm.environment.set('stamp', 'S1'); pm.request.headers.add({key:'X-From-Script', value:'yes'}); console.log('pre ran');");
  await page.click('[data-api-tab="tests"]');
  await page.fill('#apiTestScript', "pm.test('status 200', () => pm.response.to.have.status(200)); pm.test('deliberate failure', () => pm.expect(1).to.equal(2));");
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiTestsResults')).includes('FAIL — deliberate failure'), 'failing script test is reported');
  assert((await text('#apiTestsResults')).includes('PASS — status 200'), 'passing script test is reported');
  const scripted = await page.evaluate(() => window.__mockApi.lastRequest);
  assert(scripted.url === 'https://api.example.test/scripted?t=S1' && scripted.headers['X-From-Script'] === 'yes', 'pre-request script sets variables and headers');
  await page.click('[data-res-tab="console"]');
  assert((await text('#apiConsole')).includes('pre ran'), 'console output captured');

  // ---------- collection runner ----------
  await page.click('#apiRunnerBtn');
  await page.selectOption('#rnTarget', { label: 'Demo API' });
  await page.click('#rnRun');
  await waitFor(async () => (await page.locator('#rnRows tr').count()) === 2, 'runner ran both requests');
  await waitFor(async () => (await text('#rnSummary')).includes('2 request(s)'), 'runner summary');
  assert((await text('#rnSummary')).includes('1/1 tests passed'), 'runner counts passing script tests: ' + await text('#rnSummary'));
  await page.click('#modalClose');

  // ---------- transport: local agent envelope, cookies, forbidden-header hint ----------
  await page.click('#apiNewTab');
  await page.fill('#apiUrl', 'https://api.example.test/via-agent');
  await page.click('[data-api-tab="settings"]');
  await page.selectOption('#apiTransportMode', 'agent');
  assert((await page.getAttribute('#apiAgentDownload', 'href')) === 'agent/dev-studio-agent.mjs', 'agent download link is shown');
  await page.selectOption('#apiTransportMode', 'proxy'); await page.dispatchEvent('#apiTransportMode', 'change');
  await page.fill('#apiProxyToken', 'smoke-proxy-token'); await page.dispatchEvent('#apiProxyToken', 'change');
  assert((await page.evaluate(() => sessionStorage.getItem('devstudio.api.proxyToken'))) === 'smoke-proxy-token', 'proxy token is kept in sessionStorage');
  assert(!(await page.evaluate(() => (localStorage.getItem('devstudio.api.transport') || '').includes('smoke-proxy-token'))), 'proxy token is not written to localStorage');
  await page.fill('#apiProxyToken', ''); await page.dispatchEvent('#apiProxyToken', 'change');
  await page.selectOption('#apiTransportMode', 'agent'); await page.dispatchEvent('#apiTransportMode', 'change');
  await page.fill('#apiAgentToken', 'tkn');
  await page.dispatchEvent('#apiAgentToken', 'change');
  assert((await text('#apiTransportPill')).includes('Local agent'), 'transport pill reflects mode');
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiStatusMeta')).includes('201'), 'agent transport response');
  const spec = await page.evaluate(() => window.__mockApi.lastAgentSpec);
  assert(spec.url === 'https://api.example.test/via-agent' && spec.method === 'GET', 'agent envelope carries the resolved request');
  assert((await text('#apiResMeta')).includes('via agent'), 'response shows transport');
  await page.click('[data-side-tab="cookies"]');
  assert((await text('#apiCookiesList')).includes('sid=abc'), 'cookie jar stores Set-Cookie from the agent');
  // extension bridge (page side of the protocol, with a fake content script)
  await page.evaluate(() => {
    window.addEventListener('message', (ev) => {
      const m = ev.data;
      if (ev.source !== window || !m || m.source !== 'devstudio-page') return;
      if (m.type === 'ping') window.postMessage({ source: 'devstudio-bridge', id: m.id, ok: true, version: '9.9.9' }, location.origin);
      else { window.__bridgeSpec = m.spec; window.postMessage({ source: 'devstudio-bridge', id: m.id, ok: true, status: 202, statusText: 'Accepted', headers: [['content-type', 'text/plain']], bodyBase64: btoa('bridged'), ms: 3 }, location.origin); }
    });
  });
  await page.selectOption('#apiTransportMode', 'extension');
  await page.dispatchEvent('#apiTransportMode', 'change');
  await page.click('#apiExtTest');
  await waitFor(async () => (await text('#apiExtMeta')).includes('v9.9.9'), 'extension ping');
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiStatusMeta')).includes('202'), 'extension transport response');
  assert((await page.evaluate(() => window.__bridgeSpec.url)) === 'https://api.example.test/via-agent', 'extension receives resolved request');
  assert((await text('#apiResBody')).includes('bridged'), 'extension response body');
  await page.selectOption('#apiTransportMode', 'direct');
  await page.dispatchEvent('#apiTransportMode', 'change');

  // ---------- code generation + request save/update ----------
  await page.click('[data-side-tab="collections"]');
  await page.click('#apiMenu summary');
  await page.selectOption('#apiCodeLang', 'curl');
  await page.click('#apiCodeBtn');
  assert((await text('#apiResBody')).startsWith("curl -X GET 'https://api.example.test/via-agent'"), 'curl snippet');

  // ---------- polish: placeholder guard, unresolved-var hint, fix bar, preview, history search, shortcuts ----------
  await page.click('#apiNewTab');
  await page.evaluate(() => { window.__mockApi.mode = 'ok'; });
  await page.fill('#apiUrl', '{{nope}}/guard');
  assert((await text('#apiVarHint')).includes('{{nope}}'), 'unresolved variable hint is shown');
  await page.fill('#apiUrl', 'https://api.example.test/guard');
  assert(!(await page.isVisible('#apiVarHint')), 'hint disappears when resolved');
  await page.click('[data-api-tab="auth"]');
  await page.selectOption('#apiAuthType', 'bearer');
  await page.fill('#apiToken', 'real');

  await page.evaluate(() => { window.__mockApi.mode = 'network'; });
  await page.click('#apiSend');
  await waitFor(async () => page.isVisible('#apiFixBar'), 'fix bar appears on opaque network error');
  assert((await text('#apiResBody')).includes('unreachable'), 'hint mentions the server may be unreachable');
  await page.click('#apiFixAgent');
  await waitFor(async () => (await text('#apiFixMsg')).includes('No agent found'), 'agent detection reports absence');
  assert((await text('#apiTransportPill')).includes('Local agent'), 'fix bar switches transport to the agent');
  await page.selectOption('#apiTransportMode', 'direct'); await page.dispatchEvent('#apiTransportMode', 'change');

  await page.evaluate(() => { window.__mockApi.mode = 'html'; });
  await page.click('#apiSend');
  await waitFor(async () => (await text('#apiStatusMeta')).includes('200'), 'html response');
  await page.click('[data-res-tab="preview"]');
  assert(await page.evaluate(() => { const f = document.querySelector('#apiResPreview iframe'); return !!f && f.getAttribute('sandbox') === '' && f.srcdoc.includes('<h1>Hi</h1>'); }), 'html preview uses a sandboxed iframe');
  await page.click('[data-res-tab="body"]');

  await page.evaluate(() => { window.__mockApi.mode = 'ok'; });
  await page.click('[data-side-tab="history"]');
  await page.fill('#apiHistSearch', 'guard');
  assert((await page.locator('#apiHistoryList .side-item').count()) >= 1, 'history search matches');
  await page.fill('#apiHistSearch', 'zzzz-no-match');
  assert((await text('#apiHistoryList')).includes('No matching history'), 'history search empty state');
  await page.fill('#apiHistSearch', '');

  await page.focus('#apiUrl');
  await page.fill('#apiUrl', 'https://api.example.test/shortcut');
  await page.keyboard.press('Control+Enter');
  await waitFor(async () => (await page.evaluate(() => window.__mockApi.lastRequest?.url)) === 'https://api.example.test/shortcut', 'Ctrl+Enter sends');

  // ---------- global clipboard (in-page fake of the Worker's /clip routes; real browser-side crypto) ----------
  await page.evaluate(() => {
    const orig = window.fetch; const store = new Map(); window.__clipStore = store;
    const j = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url, opts = {}) => {
      const u = new URL(String(url));
      if (!u.pathname.startsWith('/clip/')) return orig(url, opts);
      const parts = u.pathname.split('/').filter(Boolean); const id = parts[1]; const isMeta = parts[2] === 'meta'; const m = opts.method || 'GET'; const rec = store.get(id);
      if (m === 'PUT') { if (store.has(id)) return j({ error: 'That identifier is already in use' }, 409); const b = JSON.parse(opts.body); store.set(id, { ...b, expiresAt: Date.now() + b.ttlSeconds * 1000 }); return j({ id, protected: !!b.protected, expiresAt: store.get(id).expiresAt }, 201); }
      if (!rec) return j({ error: 'Clip not found or expired' }, 404);
      if (m === 'GET' && isMeta) return j({ protected: !!rec.protected, salt: rec.salt || null, iter: rec.iter || null, expiresAt: rec.expiresAt, size: 0 });
      if (rec.protected && (opts.headers || {})['x-clip-auth'] !== rec.auth) return j({ error: 'Invalid password' }, 401);
      if (m === 'DELETE') { store.delete(id); return j({ deleted: true }); }
      return j(rec.protected ? { protected: true, iv: rec.iv, ct: rec.ct, expiresAt: rec.expiresAt } : { protected: false, text: rec.text, expiresAt: rec.expiresAt });
    };
  });
  await openTool('clip');
  const clipStatus = () => text('#clipStatus');
  await page.fill('#clipSaveId', 'smoke-plain'); await page.fill('#clipText', 'hello clip');
  await page.click('#clipSaveBtn');
  await waitFor(async () => (await clipStatus()).includes('Saved'), 'clip saved: ' + await clipStatus());
  assert((await clipStatus()).includes('No password'), 'unprotected clip warns that anyone with the id can read it');
  await page.click('#clipSaveBtn');
  await waitFor(async () => (await clipStatus()).includes('already in use'), 'duplicate identifier is refused');
  await page.click('[data-clip-mode="open"]');
  assert((await val('#clipOpenId')) === 'smoke-plain', 'open form is prefilled with the saved identifier');
  await page.click('#clipOpenBtn');
  await waitFor(async () => (await val('#clipOut')) === 'hello clip', 'unprotected clip opens');
  await page.click('[data-clip-mode="save"]');
  await page.fill('#clipSaveId', 'smoke-locked'); await page.fill('#clipText', 'top secret!'); await page.fill('#clipSavePw', 'pw-123');
  await page.click('#clipSaveBtn');
  await waitFor(async () => (await clipStatus()).includes('Saved'), 'protected clip saved: ' + await clipStatus(), 20000);
  const stored = await page.evaluate(() => JSON.stringify(window.__clipStore.get('smoke-locked')));
  assert(!stored.includes('top secret!') && !stored.includes('pw-123'), 'protected clip is encrypted before upload');
  await page.click('[data-clip-mode="open"]');
  await page.fill('#clipOpenPw', '');
  await page.click('#clipOpenBtn');
  await waitFor(async () => (await clipStatus()).includes('password-protected'), 'protected clip asks for the password');
  await page.fill('#clipOpenPw', 'wrong'); await page.click('#clipOpenBtn');
  await waitFor(async () => /password/i.test(await clipStatus()) && (await val('#clipOut')) === '', 'wrong password does not reveal the clip', 20000);
  await page.fill('#clipOpenPw', 'pw-123'); await page.click('#clipOpenBtn');
  await waitFor(async () => (await val('#clipOut')) === 'top secret!', 'correct password decrypts the clip', 20000);
  await page.click('#clipDeleteBtn'); await page.click('#clipDeleteBtn');
  await waitFor(async () => (await clipStatus()).includes('Deleted'), 'clip deleted');
  assert((await page.evaluate(() => window.__clipStore.has('smoke-locked'))) === false, 'deleted clip is gone from the store');
  await page.click('[data-clip-mode="save"]'); await page.fill('#clipSaveId', '');
  await page.click('#clipSaveBtn');
  assert((await val('#clipSaveId')).length === 10, 'empty identifier generates a random one');
  await openTool('api');

  // ---------- responsive: workbench collapses to a single column on small screens ----------
  await page.setViewportSize({ width: 700, height: 900 });
  assert(!(await page.isVisible('#wbResizer')), 'splitter hidden on narrow screens');
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('#apiLayout')).gridTemplateColumns.split(' ').length);
  assert(cols === 1, 'single column layout on narrow screens');
  await page.setViewportSize({ width: 1280, height: 800 });

  if (pageErrors.length) throw new Error('Page errors:\n' + pageErrors.join('\n'));
  await browser.close();
  await new Promise(r => server.close(r));
  console.log('SMOKE TESTS PASSED');
}

main().catch((e) => { console.error(e); process.exit(1); });
