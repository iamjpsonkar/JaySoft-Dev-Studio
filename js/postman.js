// Postman Collection v2.0/v2.1 + environment import, and v2.1 export. Pure/DOM-free.
import { createLogger } from './log.js';
const log = createLogger('postman');

let seq = 0;
const nid = (p) => `${p}_${Date.now().toString(36)}_${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const execToText = (s) => (Array.isArray(s?.exec) ? s.exec.join('\n') : typeof s?.exec === 'string' ? s.exec : '');
const kv = (arr, valueKey = 'value') => (arr || []).map((x) => ({ key: x.key ?? '', value: x[valueKey] ?? '', enabled: x.disabled !== true }));
const pmAuthPairs = (a, type) => Object.fromEntries((a?.[type] || []).map((p) => [p.key, p.value]));

export function mapAuth(a, warnings, where) {
  if (!a) return { authType: 'inherit', auth: {} };
  switch (a.type) {
    case 'noauth': return { authType: 'none', auth: {} };
    case 'bearer': return { authType: 'bearer', auth: { token: pmAuthPairs(a, 'bearer').token || '' } };
    case 'basic': { const p = pmAuthPairs(a, 'basic'); return { authType: 'basic', auth: { user: p.username || '', pass: p.password || '' } }; }
    case 'apikey': { const p = pmAuthPairs(a, 'apikey'); return { authType: 'apikey', auth: { keyName: p.key || '', keyValue: p.value || '', keyIn: p.in === 'query' ? 'query' : 'header' } }; }
    case 'oauth2': { const p = pmAuthPairs(a, 'oauth2'); return { authType: 'oauth2', auth: { token: p.accessToken || '', prefix: p.headerPrefix || 'Bearer' } }; }
    default: warnings.push(`${where}: auth type "${a.type}" is not supported and was set to None`); return { authType: 'none', auth: {} };
  }
}

function urlToParts(url, warnings, where) {
  if (!url) return { url: '', params: [] };
  if (typeof url === 'string') return splitRaw(url);
  let raw = url.raw;
  if (!raw) {
    const host = Array.isArray(url.host) ? url.host.join('.') : url.host || '';
    const path = Array.isArray(url.path) ? url.path.join('/') : url.path || '';
    raw = `${url.protocol ? `${url.protocol}://` : ''}${host}${url.port ? `:${url.port}` : ''}${path ? `/${path}` : ''}`;
  }
  let { url: base, params } = splitRaw(raw);
  if (Array.isArray(url.query) && url.query.length) params = kv(url.query).filter((p) => p.key || p.value);
  for (const v of url.variable || []) {
    if (v.key && v.value) base = base.replace(new RegExp(`/:${v.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=/|$)`), `/${v.value}`);
    else if (v.key) warnings.push(`${where}: path variable ":${v.key}" has no value`);
  }
  return { url: base, params };
}
function splitRaw(raw) {
  const noHash = raw.split('#')[0];
  const q = noHash.indexOf('?');
  if (q < 0) return { url: noHash, params: [] };
  const dec = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } };
  const params = noHash.slice(q + 1).split('&').filter(Boolean).map((p) => { const e = p.indexOf('='); return { key: dec(e < 0 ? p : p.slice(0, e)), value: e < 0 ? '' : dec(p.slice(e + 1)), enabled: true }; });
  return { url: noHash.slice(0, q), params };
}

function mapEvents(events) {
  const scripts = { pre: '', test: '', enabled: false, imported: false };
  for (const e of events || []) {
    if (e.listen === 'prerequest') scripts.pre = execToText(e.script);
    else if (e.listen === 'test') scripts.test = execToText(e.script);
  }
  scripts.imported = !!(scripts.pre || scripts.test);
  return scripts;
}

export function mapRequest(item, warnings, ctxName) {
  const r = item.request && typeof item.request === 'object' ? item.request : { method: 'GET', url: String(item.request || '') };
  const where = `${ctxName}${item.name || 'request'}`;
  const { url, params } = urlToParts(r.url, warnings, where);
  const out = {
    id: nid('req'), name: item.name || 'Untitled request', method: String(r.method || 'GET').toUpperCase(), url, params,
    headers: kv(r.header), bodyType: 'none', body: '', formData: [], gqlVars: '', timeout: 30000, tests: [],
  };
  const b = r.body;
  if (b) {
    if (b.mode === 'raw') {
      out.body = b.raw || '';
      const lang = b.options?.raw?.language;
      let isJson = lang === 'json';
      if (!lang) { try { JSON.parse(out.body); isJson = true; } catch { /* text */ } }
      out.bodyType = isJson ? 'json' : 'text';
    } else if (b.mode === 'urlencoded') {
      out.bodyType = 'form';
      out.body = (b.urlencoded || []).filter((p) => !p.disabled && p.key).map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value ?? '')}`).join('&');
    } else if (b.mode === 'formdata') {
      out.bodyType = 'formdata';
      out.formData = (b.formdata || []).map((p) => {
        if (p.type === 'file') warnings.push(`${where}: form-data file field "${p.key}" must be re-attached`);
        return { key: p.key || '', value: p.type === 'file' ? (Array.isArray(p.src) ? p.src[0] : p.src) || '' : p.value ?? '', enabled: p.disabled !== true, type: p.type === 'file' ? 'file' : 'text' };
      });
    } else if (b.mode === 'graphql') {
      out.bodyType = 'graphql'; out.body = b.graphql?.query || ''; out.gqlVars = b.graphql?.variables || '';
    } else if (b.mode === 'file') {
      warnings.push(`${where}: binary file body must be re-attached`);
    }
  }
  Object.assign(out, mapAuth(r.auth, warnings, where));
  const scripts = mapEvents(item.event);
  if (scripts.imported) out.scripts = scripts;
  return out;
}

function mapItems(items, warnings, path, counters) {
  return (items || []).map((it) => {
    if (Array.isArray(it.item)) {
      counters.folders++;
      const folder = { type: 'folder', id: nid('fld'), name: it.name || 'Folder', items: mapItems(it.item, warnings, `${path}${it.name || 'Folder'} / `, counters) };
      if (it.auth) Object.assign(folder, mapAuth(it.auth, warnings, `${path}${it.name}`));
      const s = mapEvents(it.event); if (s.imported) folder.scripts = s;
      return folder;
    }
    counters.requests++;
    return mapRequest(it, warnings, path);
  });
}

/** Detect Postman JSON shape. */
export function detectPostman(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj.info && Array.isArray(obj.item) && (obj.info.schema || obj.info.name !== undefined)) return 'collection';
  if (Array.isArray(obj.values) && (obj.name !== undefined || obj._postman_variable_scope)) return obj._postman_variable_scope === 'globals' ? 'globals' : 'environment';
  return null;
}

export function importPostmanCollection(obj) {
  const warnings = [];
  const counters = { folders: 0, requests: 0 };
  const col = {
    id: nid('col'), name: obj.info?.name || 'Imported collection', description: typeof obj.info?.description === 'string' ? obj.info.description : obj.info?.description?.content || '',
    vars: kv(obj.variable), items: mapItems(obj.item, warnings, '', counters),
  };
  if (obj.auth) Object.assign(col, mapAuth(obj.auth, warnings, 'Collection'));
  const s = mapEvents(obj.event); if (s.imported) col.scripts = s;
  const scriptCount = JSON.stringify(col).match(/"imported":true/g)?.length || 0;
  if (scriptCount) warnings.push(`${scriptCount} script block(s) were imported DISABLED; review and enable them per request`);
  log.info('imported postman collection', { requests: counters.requests, folders: counters.folders, warnings: warnings.length });
  return { collection: col, warnings, stats: { ...counters, scripts: scriptCount } };
}

export function importPostmanEnvironment(obj) {
  return {
    environment: { id: nid('env'), name: obj.name || 'Imported environment', vars: (obj.values || []).map((v) => ({ key: v.key || '', value: v.value ?? '', enabled: v.enabled !== false, secret: v.type === 'secret' })).filter((v) => v.key) },
    isGlobals: obj._postman_variable_scope === 'globals', warnings: [],
  };
}

// ---------- export ----------
const lines = (t) => String(t || '').split('\n');
function authToPm(authType, auth) {
  if (authType === 'bearer') return { type: 'bearer', bearer: [{ key: 'token', value: auth.token || '', type: 'string' }] };
  if (authType === 'basic') return { type: 'basic', basic: [{ key: 'username', value: auth.user || '', type: 'string' }, { key: 'password', value: auth.pass || '', type: 'string' }] };
  if (authType === 'apikey') return { type: 'apikey', apikey: [{ key: 'key', value: auth.keyName || '', type: 'string' }, { key: 'value', value: auth.keyValue || '', type: 'string' }, { key: 'in', value: auth.keyIn === 'query' ? 'query' : 'header', type: 'string' }] };
  if (authType === 'oauth2') return { type: 'oauth2', oauth2: [{ key: 'accessToken', value: auth.token || '', type: 'string' }, { key: 'headerPrefix', value: auth.prefix || 'Bearer', type: 'string' }] };
  if (authType === 'none') return { type: 'noauth' };
  return undefined;
}
function requestToPm(r) {
  const params = (r.params || []).filter((p) => p.key || p.value);
  const raw = r.url + (params.length ? `?${params.map((p) => `${p.key}=${p.value}`).join('&')}` : '');
  const out = { name: r.name || `${r.method} ${r.url}`, request: { method: r.method || 'GET', header: (r.headers || []).map((h) => ({ key: h.key, value: h.value, ...(h.enabled === false ? { disabled: true } : {}) })), url: { raw, query: params.map((p) => ({ key: p.key, value: p.value, ...(p.enabled === false ? { disabled: true } : {}) })) } } };
  const bt = r.bodyType || 'none';
  if (bt === 'json' || bt === 'text') out.request.body = { mode: 'raw', raw: r.body || '', options: { raw: { language: bt === 'json' ? 'json' : 'text' } } };
  else if (bt === 'form') out.request.body = { mode: 'urlencoded', urlencoded: (r.body || '').split('&').filter(Boolean).map((p) => { const e = p.indexOf('='); return { key: decodeURIComponent(e < 0 ? p : p.slice(0, e)), value: e < 0 ? '' : decodeURIComponent(p.slice(e + 1)) }; }) };
  else if (bt === 'formdata') out.request.body = { mode: 'formdata', formdata: (r.formData || []).map((p) => (p.type === 'file' ? { key: p.key, type: 'file', src: p.value } : { key: p.key, value: p.value, type: 'text' })) };
  else if (bt === 'graphql') out.request.body = { mode: 'graphql', graphql: { query: r.body || '', variables: r.gqlVars || '' } };
  const a = authToPm(r.authType, r.auth || {}); if (a && r.authType !== 'inherit') out.request.auth = a;
  const ev = [];
  if (r.scripts?.pre) ev.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: lines(r.scripts.pre) } });
  if (r.scripts?.test) ev.push({ listen: 'test', script: { type: 'text/javascript', exec: lines(r.scripts.test) } });
  if (ev.length) out.event = ev;
  return out;
}
function itemsToPm(items) {
  return (items || []).map((it) => {
    if (it.type === 'folder') {
      const f = { name: it.name, item: itemsToPm(it.items) };
      const a = authToPm(it.authType, it.auth || {}); if (a && it.authType !== 'inherit') f.auth = a;
      return f;
    }
    return requestToPm(it);
  });
}
export function exportPostmanCollection(col) {
  const out = {
    info: { name: col.name, description: col.description || '', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: itemsToPm(col.items),
  };
  if (col.vars?.length) out.variable = col.vars.map((v) => ({ key: v.key, value: v.value }));
  const a = authToPm(col.authType, col.auth || {}); if (a && col.authType !== 'inherit') out.auth = a;
  return out;
}
export function exportPostmanEnvironment(env) {
  return { id: env.id, name: env.name, values: (env.vars || []).map((v) => ({ key: v.key, value: v.value, enabled: v.enabled !== false, type: v.secret ? 'secret' : 'default' })), _postman_variable_scope: 'environment' };
}
