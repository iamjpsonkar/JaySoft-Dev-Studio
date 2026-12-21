// Minimal cookie jar. Only useful with the Local agent transport: browsers hide Set-Cookie and forbid the Cookie header.
export function parseSetCookie(str, url) {
  const u = new URL(url);
  const parts = String(str).split(';').map((s) => s.trim());
  const eq = parts[0].indexOf('=');
  if (eq <= 0) return null;
  const c = { name: parts[0].slice(0, eq), value: parts[0].slice(eq + 1), domain: u.hostname, hostOnly: true, path: '/', secure: false, httpOnly: false, expires: null };
  const dir = u.pathname.replace(/\/[^/]*$/, '') || '/';
  c.path = dir;
  let maxAge = null;
  for (const p of parts.slice(1)) {
    const i = p.indexOf('=');
    const k = (i < 0 ? p : p.slice(0, i)).toLowerCase();
    const v = i < 0 ? '' : p.slice(i + 1);
    if (k === 'domain' && v) { c.domain = v.replace(/^\./, '').toLowerCase(); c.hostOnly = false; }
    else if (k === 'path' && v.startsWith('/')) c.path = v;
    else if (k === 'secure') c.secure = true;
    else if (k === 'httponly') c.httpOnly = true;
    else if (k === 'max-age') maxAge = parseInt(v, 10);
    else if (k === 'expires') { const t = Date.parse(v); if (!Number.isNaN(t)) c.expires = t; }
  }
  if (maxAge !== null && !Number.isNaN(maxAge)) c.expires = Date.now() + maxAge * 1000;
  return c;
}

export function createJar(initial = []) {
  let cookies = Array.isArray(initial) ? [...initial] : [];
  const live = () => { const now = Date.now(); cookies = cookies.filter((c) => c.expires === null || c.expires > now); return cookies; };
  return {
    add(setCookies, url) {
      for (const s of setCookies || []) {
        const c = parseSetCookie(s, url);
        if (!c) continue;
        cookies = cookies.filter((x) => !(x.name === c.name && x.domain === c.domain && x.path === c.path));
        if (c.expires === null || c.expires > Date.now()) cookies.push(c);
      }
    },
    headerFor(url) {
      const u = new URL(url);
      return live().filter((c) => (c.hostOnly ? u.hostname === c.domain : u.hostname === c.domain || u.hostname.endsWith(`.${c.domain}`))
        && u.pathname.startsWith(c.path) && (!c.secure || u.protocol === 'https:'))
        .sort((a, b) => b.path.length - a.path.length).map((c) => `${c.name}=${c.value}`).join('; ');
    },
    list: () => [...live()],
    remove(i) { cookies.splice(i, 1); },
    clear() { cookies = []; },
    toJSON: () => live(),
  };
}
