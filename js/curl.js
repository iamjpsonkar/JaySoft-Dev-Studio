// cURL command parser -> Dev Studio request objects. Pure (no DOM) so it can be unit-tested in Node.
import { createLogger } from './log.js';
const log = createLogger('curl');

const SHORT_WITH_ARG = new Set(['X', 'H', 'd', 'F', 'u', 'b', 'A', 'e', 'o', 'm', 'T', 'x', 'w', 'c', 'K', 'E', 'D']);
const LONG_WITH_ARG = new Set([
  'request', 'header', 'data', 'data-raw', 'data-binary', 'data-ascii', 'data-urlencode', 'form', 'form-string', 'user',
  'cookie', 'user-agent', 'referer', 'url', 'output', 'max-time', 'connect-timeout', 'upload-file', 'proxy', 'cert', 'key',
  'cacert', 'write-out', 'cookie-jar', 'config', 'json', 'retry', 'limit-rate', 'resolve', 'oauth2-bearer', 'dump-header',
]);
const IGNORED_FLAGS = new Set(['s', 'S', 'v', 'i', 'L', 'f', 'N', 'g', '#', 'silent', 'show-error', 'verbose', 'include',
  'location', 'compressed', 'fail', 'globoff', 'no-buffer', 'http1.1', 'http2', 'ipv4', 'ipv6', 'path-as-is', 'tr-encoding',
  'location-trusted', 'progress-bar', 'no-keepalive']);

export function isCurlCommand(text) { return /^\s*(\$\s*)?curl(\.exe)?\s/i.test(String(text || '')); }

/** Split a shell command line into tokens (POSIX quoting, $'..' ANSI-C, line continuations, best-effort Windows cmd `^`). */
export function tokenize(input) {
  let s = String(input || '').replace(/\r\n/g, '\n');
  const cmdStyle = /\^\n/.test(s) || /\^"/.test(s);
  if (cmdStyle) s = s.replace(/\^\n/g, ' ').replace(/\^([\s\S])/g, '$1');
  s = s.replace(/\\\n/g, ' ');
  const tokens = [];
  let cur = '';
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      has = true;
      const end = s.indexOf("'", i + 1);
      if (end < 0) { cur += s.slice(i + 1); i = s.length; break; }
      cur += s.slice(i + 1, end); i = end;
    } else if (c === '"') {
      has = true;
      let j = i + 1;
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === '\\' && j + 1 < s.length && '"\\$`\n'.includes(s[j + 1])) { cur += s[j + 1]; j++; } else cur += s[j];
      }
      i = j;
    } else if (c === '$' && s[i + 1] === "'") {
      has = true;
      let j = i + 2;
      for (; j < s.length && s[j] !== "'"; j++) {
        if (s[j] === '\\' && j + 1 < s.length) {
          const n = s[++j];
          if (n === 'n') cur += '\n'; else if (n === 't') cur += '\t'; else if (n === 'r') cur += '\r';
          else if (n === 'x' && /^[0-9a-fA-F]{1,2}/.test(s.slice(j + 1, j + 3))) { const h = s.slice(j + 1, j + 3).match(/^[0-9a-fA-F]{1,2}/)[0]; cur += String.fromCharCode(parseInt(h, 16)); j += h.length; }
          else if (n === 'u' && /^[0-9a-fA-F]{4}/.test(s.slice(j + 1, j + 5))) { cur += String.fromCharCode(parseInt(s.slice(j + 1, j + 5), 16)); j += 4; }
          else cur += n;
        } else cur += s[j];
      }
      i = j;
    } else if (c === '\\' && i + 1 < s.length) {
      has = true; cur += s[++i];
    } else if (/\s/.test(c)) {
      if (has) { tokens.push(cur); cur = ''; has = false; }
    } else if (c === ';' && !has && cur === '') {
      // command separator at token start: stop (only the first command is parsed)
      break;
    } else { cur += c; has = true; }
  }
  if (has) tokens.push(cur);
  return tokens;
}

function splitQuery(url) {
  const noHash = url.split('#')[0];
  const q = noHash.indexOf('?');
  if (q < 0) return { base: noHash, params: [] };
  const params = noHash.slice(q + 1).split('&').filter(Boolean).map((pair) => {
    const eq = pair.indexOf('=');
    const dec = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } };
    return { key: dec(eq < 0 ? pair : pair.slice(0, eq)), value: eq < 0 ? '' : dec(pair.slice(eq + 1)), enabled: true };
  });
  return { base: noHash.slice(0, q), params };
}

function encodeDataUrlencode(v) {
  const eq = v.indexOf('=');
  if (eq === 0) return encodeURIComponent(v.slice(1));
  if (eq > 0) return `${v.slice(0, eq)}=${encodeURIComponent(v.slice(eq + 1))}`;
  return encodeURIComponent(v);
}

function emptyRequest() {
  return {
    name: '', method: 'GET', url: '', params: [], headers: [], bodyType: 'none', body: '', formData: [],
    authType: 'none', auth: {}, timeout: 30000, tests: [],
  };
}

/** Parse ONE curl command. Returns { request, warnings }. Throws if no URL is found. */
export function parseCurl(command) {
  const tokens = tokenize(command);
  const warnings = [];
  if (!tokens.length) throw new Error('Empty command');
  let i = 0;
  if (tokens[0] === '$') i++;
  if (/^curl(\.exe)?$/i.test(tokens[i] || '')) i++;

  let method = '';
  let url = '';
  const headers = [];
  const dataParts = [];
  const formParts = [];
  let userPass = '';
  let getMode = false;
  let head = false;
  let jsonFlag = false;
  let timeoutMs = 0;
  let dataFlagSeen = false;

  const takeArg = (name, inline) => {
    if (inline !== undefined) return inline;
    if (i + 1 >= tokens.length) { warnings.push(`Option ${name} is missing its value`); return ''; }
    return tokens[++i];
  };

  const handle = (name, value, isShort) => {
    switch (name) {
      case 'X': case 'request': method = value.toUpperCase(); break;
      case 'H': case 'header': {
        const idx = value.indexOf(':');
        if (idx > 0) headers.push({ key: value.slice(0, idx).trim(), value: value.slice(idx + 1).trim(), enabled: true });
        else if (value.endsWith(';')) warnings.push(`Header "${value}" has no value and was skipped`);
        else warnings.push(`Header "${value}" is malformed and was skipped`);
        break;
      }
      case 'd': case 'data': case 'data-raw': case 'data-ascii': dataFlagSeen = true;
        if (name !== 'data-raw' && value.startsWith('@')) { warnings.push(`File reference "${value}" cannot be read in the browser; attach the file manually`); break; }
        dataParts.push(value); break;
      case 'data-binary': dataFlagSeen = true;
        if (value.startsWith('@')) { warnings.push(`File reference "${value}" cannot be read in the browser; attach the file manually`); break; }
        dataParts.push(value); break;
      case 'data-urlencode': dataFlagSeen = true; dataParts.push(encodeDataUrlencode(value)); break;
      case 'json': dataFlagSeen = true; jsonFlag = true; dataParts.push(value); break;
      case 'F': case 'form': case 'form-string': {
        const eq = value.indexOf('=');
        if (eq < 0) { warnings.push(`Form field "${value}" is malformed and was skipped`); break; }
        const key = value.slice(0, eq);
        let val = value.slice(eq + 1).replace(/;type=[^;]*$/i, '');
        if (name !== 'form-string' && val.startsWith('@')) formParts.push({ key, value: val.slice(1), enabled: true, type: 'file' });
        else if (name !== 'form-string' && val.startsWith('<')) { warnings.push(`Form field "${key}" reads from a file (${val.slice(1)}); set its value manually`); formParts.push({ key, value: '', enabled: true, type: 'text' }); }
        else formParts.push({ key, value: val, enabled: true, type: 'text' });
        break;
      }
      case 'u': case 'user': userPass = value; break;
      case 'b': case 'cookie': headers.push({ key: 'Cookie', value, enabled: true }); break;
      case 'A': case 'user-agent': headers.push({ key: 'User-Agent', value, enabled: true }); break;
      case 'e': case 'referer': headers.push({ key: 'Referer', value, enabled: true }); break;
      case 'oauth2-bearer': headers.push({ key: 'Authorization', value: `Bearer ${value}`, enabled: true }); break;
      case 'url': url = value; break;
      case 'G': case 'get': getMode = true; break;
      case 'I': case 'head': head = true; break;
      case 'm': case 'max-time': { const n = parseFloat(value); if (n > 0) timeoutMs = Math.round(n * 1000); break; }
      case 'k': case 'insecure': warnings.push('-k/--insecure ignored: TLS verification cannot be disabled from the browser (the local agent supports it)'); break;
      case 'x': case 'proxy': warnings.push('--proxy ignored: proxies are not supported by the browser transport'); break;
      case 'o': case 'output': case 'O': case 'remote-name': case 'w': case 'write-out': case 'c': case 'cookie-jar': case 'D': case 'dump-header': break;
      case 'T': case 'upload-file': warnings.push('--upload-file is not supported; attach the file as a binary body manually'); break;
      case 'cert': case 'key': case 'cacert': case 'E': warnings.push(`--${name.length === 1 ? 'cert' : name} (TLS client config) is ignored`); break;
      default:
        if (IGNORED_FLAGS.has(name)) break;
        warnings.push(`Unknown option ${isShort ? '-' : '--'}${name} was ignored`);
    }
  };

  for (; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.startsWith('--') && t.length > 2) {
      const eq = t.indexOf('=');
      const name = eq > 0 ? t.slice(2, eq) : t.slice(2);
      const inline = eq > 0 ? t.slice(eq + 1) : undefined;
      if (LONG_WITH_ARG.has(name)) handle(name, takeArg(`--${name}`, inline), false);
      else handle(name, '', false);
    } else if (t.startsWith('-') && t.length > 1 && t !== '-') {
      for (let k = 1; k < t.length; k++) {
        const ch = t[k];
        if (SHORT_WITH_ARG.has(ch)) {
          const rest = t.slice(k + 1);
          handle(ch, rest ? rest : takeArg(`-${ch}`), true);
          break;
        }
        handle(ch, '', true);
      }
    } else if (!url) {
      url = t;
    } else {
      warnings.push(`Extra argument "${t.length > 60 ? t.slice(0, 60) + '…' : t}" was ignored (only the first URL is imported)`);
    }
  }

  if (!url) throw new Error('No URL found in the cURL command');
  const req = emptyRequest();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = (/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(url) ? 'http://' : 'https://') + url;
  const { base, params } = splitQuery(url);
  req.url = base;
  req.params = params;
  req.headers = headers;
  if (timeoutMs) req.timeout = timeoutMs;

  // Authorization header -> Auth tab; -u -> Basic
  const authIdx = req.headers.findIndex((h) => h.key.toLowerCase() === 'authorization');
  if (authIdx >= 0) {
    const v = req.headers[authIdx].value;
    const bearer = v.match(/^Bearer\s+(.+)$/i);
    const basic = v.match(/^Basic\s+(.+)$/i);
    if (bearer) { req.authType = 'bearer'; req.auth = { token: bearer[1] }; req.headers.splice(authIdx, 1); }
    else if (basic) {
      try { const dec = atob(basic[1]); const c = dec.indexOf(':'); req.authType = 'basic'; req.auth = { user: dec.slice(0, c < 0 ? dec.length : c), pass: c < 0 ? '' : dec.slice(c + 1) }; req.headers.splice(authIdx, 1); } catch { /* keep as header */ }
    }
  }
  if (userPass) {
    const c = userPass.indexOf(':');
    req.authType = 'basic';
    req.auth = { user: c < 0 ? userPass : userPass.slice(0, c), pass: c < 0 ? '' : userPass.slice(c + 1) };
  }

  const ctIdx = req.headers.findIndex((h) => h.key.toLowerCase() === 'content-type');
  const contentType = ctIdx >= 0 ? req.headers[ctIdx].value.toLowerCase() : '';
  const data = dataParts.join('&');

  if (jsonFlag) {
    if (!headers.some((h) => h.key.toLowerCase() === 'content-type')) req.headers.push({ key: 'Content-Type', value: 'application/json', enabled: true });
    if (!headers.some((h) => h.key.toLowerCase() === 'accept')) req.headers.push({ key: 'Accept', value: 'application/json', enabled: true });
  }

  if (formParts.length) {
    req.bodyType = 'formdata';
    req.formData = formParts;
    if (ctIdx >= 0 && contentType.startsWith('multipart/')) req.headers.splice(ctIdx, 1);
  } else if (dataFlagSeen && getMode) {
    for (const p of data.split('&').filter(Boolean)) {
      const eq = p.indexOf('=');
      const dec = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } };
      req.params.push({ key: dec(eq < 0 ? p : p.slice(0, eq)), value: eq < 0 ? '' : dec(p.slice(eq + 1)), enabled: true });
    }
  } else if (dataFlagSeen) {
    req.body = data;
    if (jsonFlag || contentType.includes('json')) req.bodyType = 'json';
    else if (contentType.includes('graphql')) req.bodyType = 'text';
    else if (contentType.includes('x-www-form-urlencoded')) req.bodyType = 'form';
    else if (!contentType) {
      let isJson = false;
      try { JSON.parse(data); isJson = true; } catch { /* not json */ }
      req.bodyType = isJson ? 'json' : 'form';
    } else req.bodyType = 'text';
  }

  req.method = method || (head ? 'HEAD' : getMode ? 'GET' : (req.bodyType !== 'none' ? 'POST' : 'GET'));
  if (head && !method) req.method = 'HEAD';
  try { req.name = `${req.method} ${new URL(base.replace(/\{\{[^}]+\}\}/g, 'x')).pathname || '/'}`; } catch { req.name = `${req.method} ${base}`; }

  log.debug('parsed curl', { method: req.method, headers: req.headers.length, params: req.params.length, bodyType: req.bodyType, warnings: warnings.length });
  return { request: req, warnings };
}

/** Parse one or more curl commands separated by blank lines / lines starting with `curl`. */
export function parseCurlMany(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const chunks = [];
  let cur = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const continued = n > 0 && /(\\|\^)\s*$/.test(lines[n - 1]);
    if (/^\s*(\$\s*)?curl(\.exe)?\s/i.test(line) && !continued && cur.length) { chunks.push(cur.join('\n')); cur = []; }
    cur.push(line);
  }
  if (cur.length) chunks.push(cur.join('\n'));
  const requests = [];
  const warnings = [];
  for (const c of chunks.filter((x) => x.trim())) {
    const r = parseCurl(c);
    requests.push(r.request);
    warnings.push(...r.warnings);
  }
  return { requests, warnings };
}

const shq = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
/** Shared by the Code generator: a resolved request {method,url,headers,body} -> multi-line curl command. */
export function toCurl({ method, url, headers = {}, body = '', formParts = null }) {
  const lines = [`curl -X ${method} ${shq(url)}`];
  for (const [k, v] of Object.entries(headers)) lines.push(`  -H ${shq(`${k}: ${v}`)}`);
  if (formParts) for (const p of formParts) lines.push(`  -F ${shq(p.type === 'file' ? `${p.key}=@${p.value}` : `${p.key}=${p.value}`)}`);
  else if (body) lines.push(`  --data-raw ${shq(body)}`);
  return lines.join(' \\\n');
}
