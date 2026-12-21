// Postman-compatible `pm.*` subset. `pmRuntimeFactory` is deliberately SELF-CONTAINED (no imports/closures)
// so script-runner.js can inline it via Function#toString into a Web Worker, and unit tests can run it in Node.
//
// Supported: pm.environment/globals/collectionVariables/variables (get/set/unset/has/toObject/clear), pm.request
// (method/url/headers/body, mutable in pre-request), pm.response (code/status/responseTime/headers/text()/json()/to.*),
// pm.test, pm.expect (chai-like subset), pm.sendRequest, pm.setNextRequest, pm.info, console.*.
// NOT supported: require(), CryptoJS/lodash/moment/tv4, pm.cookies, pm.iterationData, pm.visualizer, pm.vault.
export function pmRuntimeFactory() {
  class AssertionError extends Error { constructor(m) { super(m); this.name = 'AssertionError'; } }
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Object.prototype.toString.call(v).slice(8, -1).toLowerCase());
  const show = (v) => { try { const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v); return s === undefined ? String(v) : (s.length > 80 ? `${s.slice(0, 80)}…` : s); } catch { return String(v); } };
  const deepEq = (a, b) => {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a !== a && b !== b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a); const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEq(a[k], b[k]));
  };

  function makeExpect(obj, neg = false, deep = false) {
    const a = {};
    const test = (cond, msg, nmsg) => { if (neg ? cond : !cond) throw new AssertionError(neg ? nmsg : msg); return a; };
    ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'but', 'does', 'still', 'also'].forEach((w) => Object.defineProperty(a, w, { get: () => a }));
    Object.defineProperty(a, 'not', { get: () => makeExpect(obj, !neg, deep) });
    Object.defineProperty(a, 'deep', { get: () => makeExpect(obj, neg, true) });
    const flag = (n, fn, m, nm) => Object.defineProperty(a, n, { get: () => test(fn(), m, nm) });
    flag('ok', () => !!obj, `expected ${show(obj)} to be truthy`, `expected ${show(obj)} to be falsy`);
    flag('true', () => obj === true, `expected ${show(obj)} to be true`, `expected ${show(obj)} not to be true`);
    flag('false', () => obj === false, `expected ${show(obj)} to be false`, `expected ${show(obj)} not to be false`);
    flag('null', () => obj === null, `expected ${show(obj)} to be null`, 'expected value not to be null');
    flag('undefined', () => obj === undefined, `expected ${show(obj)} to be undefined`, 'expected value not to be undefined');
    flag('exist', () => obj !== null && obj !== undefined, `expected ${show(obj)} to exist`, 'expected value not to exist');
    flag('empty', () => (typeof obj === 'string' || Array.isArray(obj) ? obj.length === 0 : obj && typeof obj === 'object' ? Object.keys(obj).length === 0 : false), `expected ${show(obj)} to be empty`, `expected ${show(obj)} not to be empty`);
    const m = (names, fn) => names.forEach((n) => { a[n] = (...args) => fn(...args); });
    m(['equal', 'equals', 'eq'], (v) => test(deep ? deepEq(obj, v) : obj === v, `expected ${show(obj)} to equal ${show(v)}`, `expected ${show(obj)} not to equal ${show(v)}`));
    m(['eql', 'eqls'], (v) => test(deepEq(obj, v), `expected ${show(obj)} to deeply equal ${show(v)}`, `expected ${show(obj)} not to deeply equal ${show(v)}`));
    m(['include', 'includes', 'contain', 'contains'], (v) => {
      let ok = false;
      if (typeof obj === 'string') ok = obj.includes(v);
      else if (Array.isArray(obj)) ok = deep ? obj.some((x) => deepEq(x, v)) : obj.includes(v);
      else if (obj && typeof obj === 'object' && v && typeof v === 'object') ok = Object.keys(v).every((k) => deepEq(obj[k], v[k]));
      return test(ok, `expected ${show(obj)} to include ${show(v)}`, `expected ${show(obj)} not to include ${show(v)}`);
    });
    m(['property'], (...args) => {
      const [name, val] = args;
      const has = obj !== null && obj !== undefined && Object.prototype.hasOwnProperty.call(Object(obj), name);
      if (args.length < 2) return test(has, `expected ${show(obj)} to have property ${show(name)}`, `expected ${show(obj)} not to have property ${show(name)}`);
      return test(has && (deep ? deepEq(obj[name], val) : obj[name] === val), `expected ${show(obj)} to have property ${show(name)} of ${show(val)}`, `expected ${show(obj)} not to have property ${show(name)} of ${show(val)}`);
    });
    m(['a', 'an'], (t) => test(typeOf(obj) === String(t).toLowerCase(), `expected ${show(obj)} to be a ${t}`, `expected ${show(obj)} not to be a ${t}`));
    m(['above', 'gt', 'greaterThan'], (n) => test(obj > n, `expected ${show(obj)} to be above ${n}`, `expected ${show(obj)} not to be above ${n}`));
    m(['below', 'lt', 'lessThan'], (n) => test(obj < n, `expected ${show(obj)} to be below ${n}`, `expected ${show(obj)} not to be below ${n}`));
    m(['least', 'gte'], (n) => test(obj >= n, `expected ${show(obj)} to be at least ${n}`, `expected ${show(obj)} not to be at least ${n}`));
    m(['most', 'lte'], (n) => test(obj <= n, `expected ${show(obj)} to be at most ${n}`, `expected ${show(obj)} not to be at most ${n}`));
    m(['within'], (lo, hi) => test(obj >= lo && obj <= hi, `expected ${show(obj)} to be within ${lo}..${hi}`, `expected ${show(obj)} not to be within ${lo}..${hi}`));
    m(['lengthOf', 'length'], (n) => test(obj != null && obj.length === n, `expected length ${obj?.length} to equal ${n}`, `expected length not to equal ${n}`));
    m(['match'], (re) => test(re.test(String(obj)), `expected ${show(obj)} to match ${re}`, `expected ${show(obj)} not to match ${re}`));
    m(['string'], (s) => test(String(obj).includes(s), `expected ${show(obj)} to contain string ${show(s)}`, `expected ${show(obj)} not to contain string ${show(s)}`));
    m(['oneOf'], (list) => test(list.includes(obj), `expected ${show(obj)} to be one of ${show(list)}`, `expected ${show(obj)} not to be one of ${show(list)}`));
    m(['keys', 'key'], (...ks) => { const keys = (Array.isArray(ks[0]) ? ks[0] : ks); const have = Object.keys(obj || {}); return test(keys.every((k) => have.includes(k)), `expected ${show(have)} to have keys ${show(keys)}`, `expected ${show(have)} not to have keys ${show(keys)}`); });
    return a;
  }

  const scopeApi = (store) => ({
    get: (k) => store[k], set: (k, v) => { store[k] = v; }, unset: (k) => { delete store[k]; },
    has: (k) => Object.prototype.hasOwnProperty.call(store, k), toObject: () => ({ ...store }), clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
  });
  const fmtLog = (args) => args.map((x) => (typeof x === 'string' ? x : show(x))).join(' ');

  return async function run(code, ctx, host = {}) {
    const vars = { environment: { ...(ctx.vars?.environment || {}) }, globals: { ...(ctx.vars?.globals || {}) }, collection: { ...(ctx.vars?.collection || {}) }, local: { ...(ctx.vars?.local || {}) } };
    const tests = []; const logs = []; const pending = [];
    let nextRequest; let error = null;

    const req = ctx.request ? { method: ctx.request.method, url: ctx.request.url, headers: (ctx.request.headers || []).map((h) => ({ ...h })), body: ctx.request.body ? { ...ctx.request.body } : { mode: 'raw', raw: '' } } : null;
    const headerList = (list) => ({
      get: (n) => (list.find((h) => h.key.toLowerCase() === String(n).toLowerCase()) || {}).value,
      has: (n) => list.some((h) => h.key.toLowerCase() === String(n).toLowerCase()),
      add: (h) => { list.push({ key: h.key, value: h.value }); },
      upsert: (h) => { const f = list.find((x) => x.key.toLowerCase() === h.key.toLowerCase()); if (f) f.value = h.value; else list.push({ key: h.key, value: h.value }); },
      remove: (n) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].key.toLowerCase() === String(n).toLowerCase()) list.splice(i, 1); },
      toObject: () => Object.fromEntries(list.map((h) => [h.key, h.value])),
      all: () => list,
    });
    const resp = ctx.response ? (() => {
      const r = ctx.response; const hl = r.headers || [];
      const o = {
        code: r.code, status: r.status, responseTime: r.responseTime, responseSize: r.responseSize,
        headers: { get: (n) => (hl.find(([k]) => k.toLowerCase() === String(n).toLowerCase()) || [])[1], has: (n) => hl.some(([k]) => k.toLowerCase() === String(n).toLowerCase()), toObject: () => Object.fromEntries(hl) },
        text: () => r.body || '', json: () => JSON.parse(r.body || ''),
      };
      const T = (cond, msg) => { if (!cond) throw new AssertionError(msg); };
      o.to = { have: { status: (c) => T(typeof c === 'number' ? r.code === c : r.status === c, `expected response to have status ${c} but got ${r.code}`), header: (n) => T(o.headers.has(n), `expected response to have header ${n}`), jsonBody: () => { try { JSON.parse(r.body || ''); } catch { T(false, 'expected response to have a JSON body'); } } }, be: { ok: undefined, success: undefined, error: undefined } };
      Object.defineProperty(o.to.be, 'ok', { get: () => T(r.code >= 200 && r.code < 300, `expected 2xx but got ${r.code}`) });
      Object.defineProperty(o.to.be, 'success', { get: () => T(r.code >= 200 && r.code < 300, `expected 2xx but got ${r.code}`) });
      Object.defineProperty(o.to.be, 'error', { get: () => T(r.code >= 400, `expected 4xx/5xx but got ${r.code}`) });
      return o;
    })() : undefined;

    const pm = {
      environment: scopeApi(vars.environment), globals: scopeApi(vars.globals), collectionVariables: scopeApi(vars.collection),
      variables: {
        get: (k) => [vars.local, vars.environment, vars.collection, vars.globals].map((s) => s[k]).find((v) => v !== undefined),
        set: (k, v) => { vars.local[k] = v; }, unset: (k) => { delete vars.local[k]; }, has: (k) => [vars.local, vars.environment, vars.collection, vars.globals].some((s) => Object.prototype.hasOwnProperty.call(s, k)),
        toObject: () => ({ ...vars.globals, ...vars.collection, ...vars.environment, ...vars.local }),
      },
      info: { eventName: ctx.info?.eventName || '', requestName: ctx.info?.requestName || '' },
      request: req ? { get method() { return req.method; }, set method(v) { req.method = v; }, get url() { return req.url; }, set url(v) { req.url = String(v); }, headers: headerList(req.headers), body: req.body } : undefined,
      response: resp,
      expect: (v) => makeExpect(v),
      test(name, fn) {
        const rec = { name: String(name), pass: true, error: '' }; tests.push(rec);
        try {
          const r = fn();
          if (r && typeof r.then === 'function') pending.push(r.then(() => {}, (e) => { rec.pass = false; rec.error = e?.message || String(e); }));
        } catch (e) { rec.pass = false; rec.error = e?.message || String(e); }
      },
      sendRequest(input, cb) {
        const spec = typeof input === 'string' ? { url: input, method: 'GET' } : input;
        const p = Promise.resolve().then(() => (host.sendRequest ? host.sendRequest(spec) : Promise.reject(new Error('pm.sendRequest is not available'))));
        const wrapped = p.then((r) => {
          const res = { code: r.code, status: r.status, headers: { get: (n) => ((r.headers || []).find(([k]) => k.toLowerCase() === String(n).toLowerCase()) || [])[1] }, text: () => r.body || '', json: () => JSON.parse(r.body || ''), responseTime: r.responseTime };
          if (cb) cb(null, res); return res;
        }, (e) => { if (cb) { cb(e, undefined); return undefined; } throw e; });
        pending.push(wrapped.catch((e) => { error = error || `pm.sendRequest failed: ${e?.message || e}`; }));
        return wrapped;
      },
      setNextRequest: (n) => { nextRequest = n; },
    };
    const consoleShim = {};
    ['log', 'info', 'warn', 'error', 'debug'].forEach((l) => { consoleShim[l] = (...a) => { logs.push({ level: l, text: fmtLog(a) }); }; });

    try {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      const fn = new AsyncFunction('pm', 'console', 'expect', code);
      await fn(pm, consoleShim, pm.expect);
      for (let guard = 0; pending.length && guard < 50; guard++) await Promise.allSettled(pending.splice(0));
    } catch (e) { error = `${e?.name || 'Error'}: ${e?.message || e}`; }
    return { tests, logs, vars, request: req, nextRequest, error };
  };
}
