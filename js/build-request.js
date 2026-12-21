// Single source of truth for turning a stored request into a sendable one (variables, auth, body). Pure/DOM-free.
import { createLogger } from './log.js';
const log = createLogger('build');

export const FORBIDDEN_HEADERS = ['accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method',
  'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'te',
  'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via'];

export function forbiddenHeadersIn(headers) {
  return Object.keys(headers || {}).filter((k) => FORBIDDEN_HEADERS.includes(k.toLowerCase()) || /^(proxy-|sec-)/i.test(k));
}

const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
const DYNAMIC = {
  $guid: uuid, $randomUUID: uuid,
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1001)),
};

/** Turn scope input (array of {key,value,enabled} or plain object) into a plain object. */
export function scopeToObject(scope) {
  if (!scope) return {};
  if (!Array.isArray(scope)) return { ...scope };
  const o = {};
  for (const v of scope) if (v && v.key && v.enabled !== false) o[v.key] = v.value ?? '';
  return o;
}

/** Merge scopes lowest -> highest priority: globals < collection < environment < local. */
export function mergeVars(...scopes) { return Object.assign({}, ...scopes.map(scopeToObject)); }

export function resolveText(str, vars = {}, unresolved) {
  if (typeof str !== 'string' || !str.includes('{{')) return str;
  return str.replace(/\{\{\s*([\w.$-]+)\s*\}\}/g, (m, k) => {
    if (k[0] === '$') return DYNAMIC[k] ? DYNAMIC[k]() : m;
    if (Object.prototype.hasOwnProperty.call(vars, k)) return String(vars[k]);
    if (unresolved) unresolved.add(k);
    return m;
  });
}

const b64 = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};

/** Walk nearest-first chain of {authType, auth} until a non-inherit one is found. */
export function effectiveAuth(req, chain = []) {
  if ((req.authType || 'none') !== 'inherit') return { authType: req.authType || 'none', auth: req.auth || {} };
  for (const a of chain) if (a && a.authType && a.authType !== 'inherit') return { authType: a.authType, auth: a.auth || {} };
  return { authType: 'none', auth: {} };
}

/**
 * @param req   stored request (flat shape, see curl.js emptyRequest)
 * @param opts  { vars: object, authChain: [{authType,auth}] nearest-first (folder, collection) }
 * @returns { method, url, headers, body, bodyKind, formParts, binaryFile, warnings, unresolved }
 */
export function buildResolvedRequest(req, opts = {}) {
  const vars = opts.vars || {};
  const unresolved = new Set();
  const warnings = [];
  const R = (s) => resolveText(s, vars, unresolved);

  const rawUrl = R(String(req.url || '').trim());
  if (!rawUrl) throw new Error('Enter a URL');
  const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  for (const p of req.params || []) if (p.enabled !== false && p.key) u.searchParams.append(R(p.key), R(p.value ?? ''));

  const headers = {};
  for (const h of req.headers || []) if (h.enabled !== false && h.key) headers[R(h.key)] = R(h.value ?? '');
  const hasHeader = (n) => Object.keys(headers).some((k) => k.toLowerCase() === n.toLowerCase());
  const dropHeader = (n) => { for (const k of Object.keys(headers)) if (k.toLowerCase() === n.toLowerCase()) delete headers[k]; };

  const { authType, auth } = effectiveAuth(req, opts.authChain);
  if (authType === 'bearer') { const t = R((auth.token || '').trim()); if (t) headers.Authorization = `Bearer ${t}`; }
  else if (authType === 'oauth2') { const t = R((auth.token || '').trim()); if (t) headers.Authorization = `${R(auth.prefix || 'Bearer')} ${t}`; }
  else if (authType === 'basic') headers.Authorization = `Basic ${b64(`${R(auth.user || '')}:${R(auth.pass || '')}`)}`;
  else if (authType === 'apikey') {
    const n = R((auth.keyName || '').trim()); const v = R(auth.keyValue || '');
    if (n) { if (auth.keyIn === 'query') u.searchParams.append(n, v); else headers[n] = v; }
  }

  const method = String(req.method || 'GET').toUpperCase();
  const bodyType = req.bodyType || 'none';
  let body = null;
  let bodyKind = 'none';
  let formParts = null;
  let binaryFile = null;
  if (!['GET', 'HEAD'].includes(method) && bodyType !== 'none') {
    if (bodyType === 'formdata') {
      bodyKind = 'multipart';
      formParts = (req.formData || []).filter((p) => p.enabled !== false && p.key).map((p) => ({ key: R(p.key), value: R(p.value ?? ''), type: p.type === 'file' ? 'file' : 'text', file: p.file || null }));
      dropHeader('content-type');
    } else if (bodyType === 'binary') {
      bodyKind = 'binary'; binaryFile = req.binaryFile || null;
      if (!binaryFile) warnings.push('Binary body selected but no file attached');
    } else if (bodyType === 'graphql') {
      bodyKind = 'text';
      let variables;
      const vtxt = R(req.gqlVars || '').trim();
      if (vtxt) { try { variables = JSON.parse(vtxt); } catch { warnings.push('GraphQL variables are not valid JSON and were omitted'); } }
      body = JSON.stringify({ query: R(req.body || ''), ...(variables !== undefined ? { variables } : {}) });
      if (!hasHeader('content-type')) headers['Content-Type'] = 'application/json';
    } else {
      bodyKind = 'text';
      body = R(req.body || '');
      if (bodyType === 'json' && !hasHeader('content-type')) headers['Content-Type'] = 'application/json';
      if (bodyType === 'form' && !hasHeader('content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
  }
  if (unresolved.size) warnings.push(`Unresolved variables: ${[...unresolved].map((k) => `{{${k}}}`).join(', ')}`);
  log.debug('built request', { method, headers: Object.keys(headers).length, bodyKind, unresolved: unresolved.size });
  return { method, url: u.toString(), headers, body, bodyKind, formParts, binaryFile, warnings, unresolved: [...unresolved] };
}
