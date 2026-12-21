// Request execution pipeline shared by the Send button and the Collection Runner:
//   pre-request scripts -> build (vars/auth/body) -> cookies -> transport -> test scripts.
// All side-effecting pieces are injected, so this is unit-testable without a browser.
import { buildResolvedRequest, mergeVars } from './build-request.js';
import { createLogger } from './log.js';
const log = createLogger('exec');

export const REDACTED_MARK = '[REDACTED]';
/** Where a resolved request still carries the storage placeholder (a saved secret that was never re-entered). */
export function findRedacted(r) {
  const hits = [];
  if (r.url.includes(REDACTED_MARK)) hits.push('URL');
  for (const [k, v] of Object.entries(r.headers || {})) if (String(v).includes(REDACTED_MARK)) hits.push(`header "${k}"`);
  if (typeof r.body === 'string' && r.body.includes(REDACTED_MARK)) hits.push('body');
  for (const p of r.formParts || []) if (p.type !== 'file' && String(p.value).includes(REDACTED_MARK)) hits.push(`form field "${p.key}"`);
  return hits;
}

const decodeText = (buf) => { try { return new TextDecoder().decode(buf); } catch { return ''; } };

/** Normalized transport response -> the shape scripts see. */
export function toScriptResponse(nr) {
  return { code: nr.status, status: nr.statusText || '', headers: nr.headers || [], body: decodeText(nr.bodyBuf), responseTime: nr.ms, responseSize: nr.bodyBuf?.byteLength || 0 };
}

function applyScriptRequest(req, sr) {
  if (!sr) return req;
  const out = { ...req, method: sr.method || req.method, url: sr.url ?? req.url, headers: (sr.headers || []).map((h) => ({ key: h.key, value: h.value, enabled: true })) };
  if (sr.body && typeof sr.body.raw === 'string' && !['formdata', 'binary', 'none'].includes(req.bodyType)) out.body = sr.body.raw;
  return out;
}

/**
 * @param req    stored request
 * @param env    { scopes:{globals,collection,environment,local} (plain objects, MUTATED by scripts),
 *                 authChain, scripts:[{pre,test,enabled,label}] (collection -> folder -> request order),
 *                 transport:{id,send}, runScript(code, ctx, opts), jar?, signal?, followRedirects? , sendRequest? }
 * @returns { resolved, nr, tests, logs, nextRequest, error, scriptError, req }
 */
export async function executeRequest(req, env) {
  const { scopes, transport } = env;
  const logs = []; let nextRequest;
  const scripts = (env.scripts || []).filter((s) => s && s.enabled !== false);
  const info = (eventName) => ({ eventName, requestName: req.name || '' });
  let working = req;
  let scriptError = '';

  const runPhase = async (phase) => {
    const tests = [];
    for (const s of scripts) {
      const code = phase === 'pre' ? s.pre : s.test;
      if (!code || !code.trim()) continue;
      const ctx = {
        vars: { environment: scopes.environment, globals: scopes.globals, collection: scopes.collection, local: scopes.local }, info: info(phase === 'pre' ? 'prerequest' : 'test'),
        request: { method: working.method, url: working.url, headers: (working.headers || []).filter((h) => h.enabled !== false && h.key).map((h) => ({ key: h.key, value: h.value })), body: { mode: 'raw', raw: working.body || '' } },
        ...(phase === 'test' ? { response: env._scriptResponse } : {}),
      };
      const r = await env.runScript(code, ctx, { sendRequest: env.sendRequest, timeoutMs: env.scriptTimeoutMs });
      Object.assign(scopes.environment, r.vars.environment); Object.assign(scopes.globals, r.vars.globals);
      Object.assign(scopes.collection, r.vars.collection); Object.assign(scopes.local, r.vars.local);
      for (const scope of ['environment', 'globals', 'collection', 'local']) for (const k of Object.keys(scopes[scope])) if (!(k in r.vars[scope])) delete scopes[scope][k];
      logs.push(...(r.logs || []).map((l) => ({ ...l, source: `${s.label || 'script'} (${phase})` })));
      if (r.nextRequest !== undefined) nextRequest = r.nextRequest;
      if (r.error) { scriptError = `${s.label || 'script'} (${phase}): ${r.error}`; log.warn('script error', { phase, label: s.label }); }
      if (phase === 'pre') working = applyScriptRequest(working, r.request);
      else tests.push(...(r.tests || []).map((t) => ({ ...t, source: s.label || '' })));
    }
    return tests;
  };

  await runPhase('pre');
  const resolved = buildResolvedRequest(working, { vars: mergeVars(scopes.globals, scopes.collection, scopes.environment, scopes.local), authChain: env.authChain });
  const redacted = findRedacted(resolved);
  if (redacted.length) {
    log.warn('blocked send: redacted placeholder present', { where: redacted });
    throw new Error(`Invalid request: ${redacted.join(', ')} still contains "${REDACTED_MARK}" (secrets are not saved by default). Re-enter the value or use a {{variable}}.`);
  }
  resolved.timeoutMs = working.timeout || 30000;
  resolved.followRedirects = env.followRedirects !== false;
  if (env.jar && transport.id !== 'direct' && !Object.keys(resolved.headers).some((k) => k.toLowerCase() === 'cookie')) {
    const c = env.jar.headerFor(resolved.url);
    if (c) resolved.headers.Cookie = c;
  }
  log.debug('executing', { method: resolved.method, via: transport.id });
  const nr = await transport.send(resolved, { signal: env.signal });
  if (env.jar && nr.setCookies?.length) env.jar.add(nr.setCookies, resolved.url);
  env._scriptResponse = toScriptResponse(nr);
  const tests = await runPhase('test');
  return { resolved, nr, tests, logs, nextRequest, scriptError, req: working };
}
