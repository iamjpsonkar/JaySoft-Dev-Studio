// OpenAPI 3.x / Swagger 2.0 (JSON) -> Dev Studio collection. Pure/DOM-free.
import { createLogger } from './log.js';
const log = createLogger('openapi');

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch'];
let seq = 0;
const nid = (p) => `${p}_${Date.now().toString(36)}_${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function isOpenApi(obj) { return !!obj && typeof obj === 'object' && (typeof obj.openapi === 'string' || typeof obj.swagger === 'string') && !!obj.paths; }

function deref(spec, node, depth = 0) {
  if (!node || typeof node !== 'object' || !node.$ref || depth > 8) return node;
  if (!node.$ref.startsWith('#/')) return {};
  let cur = spec;
  for (const part of node.$ref.slice(2).split('/')) cur = cur?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
  return deref(spec, cur, depth + 1) || {};
}

export function sampleFromSchema(spec, schema, depth = 0) {
  const s = deref(spec, schema);
  if (!s || depth > 5) return null;
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (s.enum?.length) return s.enum[0];
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x) => sampleFromSchema(spec, x, depth + 1) || {}));
  if (s.oneOf || s.anyOf) return sampleFromSchema(spec, (s.oneOf || s.anyOf)[0], depth + 1);
  const type = s.type || (s.properties ? 'object' : s.items ? 'array' : undefined);
  if (type === 'object') { const o = {}; for (const [k, v] of Object.entries(s.properties || {})) o[k] = sampleFromSchema(spec, v, depth + 1); return o; }
  if (type === 'array') return [sampleFromSchema(spec, s.items, depth + 1)];
  if (type === 'integer' || type === 'number') return 0;
  if (type === 'boolean') return false;
  if (type === 'string') return s.format === 'date-time' ? '2024-01-01T00:00:00Z' : s.format === 'date' ? '2024-01-01' : s.format === 'email' ? 'user@example.com' : s.format === 'uuid' ? '00000000-0000-4000-8000-000000000000' : 'string';
  return null;
}

function baseUrlOf(spec) {
  if (spec.openapi) return (spec.servers?.[0]?.url || '').replace(/\/$/, '') || 'https://api.example.com';
  const scheme = (spec.schemes && spec.schemes[0]) || 'https';
  return `${scheme}://${spec.host || 'api.example.com'}${(spec.basePath || '').replace(/\/$/, '')}`;
}

function authFor(spec, op, vars) {
  const reqs = op.security ?? spec.security;
  if (!reqs || !reqs.length) return { authType: 'none', auth: {} };
  const schemes = spec.components?.securitySchemes || spec.securityDefinitions || {};
  const name = Object.keys(reqs[0] || {})[0];
  const s = deref(spec, schemes[name]);
  if (!s) return { authType: 'none', auth: {} };
  if ((s.type === 'http' && s.scheme === 'bearer') || s.type === 'oauth2') { vars.token = vars.token ?? ''; return { authType: s.type === 'oauth2' ? 'oauth2' : 'bearer', auth: { token: '{{token}}', prefix: 'Bearer' } }; }
  if ((s.type === 'http' && s.scheme === 'basic') || s.type === 'basic') { vars.username = vars.username ?? ''; vars.password = vars.password ?? ''; return { authType: 'basic', auth: { user: '{{username}}', pass: '{{password}}' } }; }
  if (s.type === 'apiKey') { vars.apiKey = vars.apiKey ?? ''; return { authType: 'apikey', auth: { keyName: s.name || 'X-API-Key', keyValue: '{{apiKey}}', keyIn: s.in === 'query' ? 'query' : 'header' } }; }
  return { authType: 'none', auth: {} };
}

export function importOpenApi(spec) {
  const warnings = [];
  const vars = { baseUrl: baseUrlOf(spec) };
  const folders = new Map();
  let count = 0;
  for (const [path, pathItem0] of Object.entries(spec.paths || {})) {
    const pathItem = deref(spec, pathItem0) || {};
    for (const m of METHODS) {
      const op = pathItem[m];
      if (!op) continue;
      count++;
      const params = [...(pathItem.parameters || []), ...(op.parameters || [])].map((p) => deref(spec, p));
      const req = {
        id: nid('req'), name: op.summary || op.operationId || `${m.toUpperCase()} ${path}`, method: m.toUpperCase(),
        url: `{{baseUrl}}${path.replace(/\{([^}]+)\}/g, (_, k) => { vars[k] = vars[k] ?? ''; return `{{${k}}}`; })}`,
        params: [], headers: [], bodyType: 'none', body: '', formData: [], gqlVars: '', timeout: 30000, tests: [],
      };
      for (const p of params) {
        const sample = p.example ?? p.schema?.example ?? p.schema?.default ?? p.default ?? '';
        if (p.in === 'query') req.params.push({ key: p.name, value: String(sample), enabled: !!p.required });
        else if (p.in === 'header') req.headers.push({ key: p.name, value: String(sample), enabled: !!p.required });
        else if (p.in === 'body') { req.bodyType = 'json'; req.body = JSON.stringify(sampleFromSchema(spec, p.schema), null, 2); }
        else if (p.in === 'formData') { req.bodyType = 'formdata'; req.formData.push({ key: p.name, value: '', enabled: true, type: p.type === 'file' ? 'file' : 'text' }); }
      }
      const rb = deref(spec, op.requestBody);
      if (rb?.content) {
        const ct = Object.keys(rb.content)[0];
        const media = rb.content[ct] || {};
        const sample = media.example ?? (media.examples ? Object.values(media.examples)[0]?.value : undefined) ?? sampleFromSchema(spec, media.schema);
        if (ct.includes('json')) { req.bodyType = 'json'; req.body = JSON.stringify(sample, null, 2) ?? ''; }
        else if (ct.includes('x-www-form-urlencoded')) { req.bodyType = 'form'; req.body = Object.entries(sample && typeof sample === 'object' ? sample : {}).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'); }
        else if (ct.includes('multipart')) { req.bodyType = 'formdata'; req.formData = Object.entries(sample && typeof sample === 'object' ? sample : {}).map(([k, v]) => ({ key: k, value: String(v), enabled: true, type: 'text' })); }
        else { req.bodyType = 'text'; req.body = typeof sample === 'string' ? sample : JSON.stringify(sample ?? ''); warnings.push(`${req.name}: body media type "${ct}" imported as raw text`); }
        if (!req.headers.some((h) => h.key.toLowerCase() === 'content-type') && req.bodyType === 'text') req.headers.push({ key: 'Content-Type', value: ct, enabled: true });
      }
      Object.assign(req, authFor(spec, op, vars));
      const tag = (op.tags && op.tags[0]) || 'default';
      if (!folders.has(tag)) folders.set(tag, { type: 'folder', id: nid('fld'), name: tag, items: [] });
      folders.get(tag).items.push(req);
    }
  }
  const col = {
    id: nid('col'), name: spec.info?.title || 'Imported API', description: spec.info?.description || '',
    vars: Object.entries(vars).map(([key, value]) => ({ key, value, enabled: true })), items: [...folders.values()],
  };
  log.info('imported openapi', { operations: count, folders: folders.size });
  return { collection: col, warnings, stats: { requests: count, folders: folders.size, scripts: 0 } };
}
