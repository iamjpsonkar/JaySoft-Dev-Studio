'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------- theme ----------
  const THEME_KEY = 'devstudio.theme';
  const themeBtn = $('btnTheme');
  const themeLabel = $('themeLabel');
  const THEMES = ['auto', 'light', 'dark'];
  function applyTheme(v) {
    let actual = v;
    if (v === 'auto') actual = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', actual);
    const label = v.charAt(0).toUpperCase() + v.slice(1);
    if (themeLabel) themeLabel.textContent = label;
    else themeBtn.textContent = label;
    themeBtn.title = `Theme: ${label}`;
    localStorage.setItem(THEME_KEY, v);
  }
  let theme = localStorage.getItem(THEME_KEY) || 'auto';
  applyTheme(theme);
  themeBtn.addEventListener('click', () => { theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]; applyTheme(theme); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (theme === 'auto') applyTheme('auto'); });

  // ---------- status / toast ----------
  let statusTimer;
  function setStatus(msg, kind) {
    const el = $('status');
    el.textContent = msg || '';
    el.style.color = kind === 'error' ? 'var(--danger)' : kind === 'ok' ? 'var(--ok)' : '';
    clearTimeout(statusTimer);
    if (msg) statusTimer = setTimeout(() => { el.textContent = ''; el.style.color = ''; }, 3500);
  }
  let toastTimer;
  function toast(msg, kind) {
    const t = $('toast');
    t.textContent = msg;
    t.className = `toast${kind === 'error' ? ' error' : ''}`;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'error' ? 5000 : 2200);
  }

  async function copyText(text) {
    if (!text) { toast('Nothing to copy', 'error'); return; }
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        toast('Copied to clipboard');
        return;
      } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('copy command failed');
      toast('Copied to clipboard');
    } catch {
      toast('Copy failed', 'error');
    }
  }

  // ---------- nav ----------
  const navItems = $$('.nav-item[data-tool]');
  const tools = $$('.tool[id^="tool-"]');
  const topbarHeading = $('topbarHeading');
  const sidebar = $('sidebar');
  const overlay = $('overlay');
  const menuBtn = $('btnMenu');
  function setMenu(open) {
    if (!sidebar) return;
    sidebar.classList.toggle('open', !!open);
    if (overlay) overlay.hidden = !open;
    if (menuBtn) menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (menuBtn) menuBtn.addEventListener('click', () => setMenu(!sidebar.classList.contains('open')));
  if (overlay) overlay.addEventListener('click', () => setMenu(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setMenu(false);
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !document.activeElement?.isContentEditable) {
        e.preventDefault(); $('toolSearch').focus();
      }
    }
  });

  const wsTabs = $('workspaceTabs');
  const OPEN_KEY = 'devstudio.openTabs';
  function toolLabel(name) {
    const b = navItems.find(x => x.dataset.tool === name);
    return b ? (b.querySelector('.nav-label')?.textContent.trim() || b.textContent.trim()) : name;
  }
  function getOpenTabs() {
    try { const v = JSON.parse(localStorage.getItem(OPEN_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => navItems.some(b => b.dataset.tool === x)) : []; }
    catch { return []; }
  }
  function setOpenTabs(v) { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); }
  function ensureOpenTab(name) {
    const open = getOpenTabs();
    if (!open.includes(name)) { open.push(name); setOpenTabs(open); }
  }
  function renderWorkspaceTabs(active) {
    if (!wsTabs) return;
    const open = getOpenTabs();
    wsTabs.innerHTML = '';
    open.forEach(name => {
      const tab = document.createElement('button');
      tab.className = 'ws-tab' + (name === active ? ' active' : '');
      tab.dataset.tool = name;
      tab.title = toolLabel(name);
      tab.innerHTML = `<span class="label">${escapeAttr(toolLabel(name))}</span><span class="close" title="Close tab">×</span>`;
      tab.addEventListener('click', (e) => {
        if (e.target.closest('.close')) {
          e.stopPropagation();
          closeWorkspaceTab(name);
          return;
        }
        showTool(name);
      });
      wsTabs.appendChild(tab);
    });
  }
  function closeWorkspaceTab(name) {
    let open = getOpenTabs().filter(x => x !== name);
    const active = localStorage.getItem('devstudio.tool') || 'home';
    if (!open.length) open = [active !== name ? active : 'home'];
    setOpenTabs(open);
    if (active === name) showTool(open[open.length - 1]);
    else renderWorkspaceTabs(active);
  }

  function showTool(name) {
    if (!navItems.some(b => b.dataset.tool === name)) name = 'home';
    ensureOpenTab(name);
    tools.forEach((t) => { t.hidden = t.id !== `tool-${name}`; });
    navItems.forEach((b) => b.classList.toggle('active', b.dataset.tool === name));
    const label = toolLabel(name);
    if (topbarHeading) topbarHeading.textContent = name === 'home' ? 'Home' : label;
    localStorage.setItem('devstudio.tool', name);
    const hash = `#${name}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
    renderWorkspaceTabs(name);
    setMenu(false);
    const main = $('main');
    if (main) main.scrollTop = 0;
  }
  navItems.forEach((b) => b.addEventListener('click', () => showTool(b.dataset.tool)));
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-tool]');
    if (!btn) return;
    const name = btn.getAttribute('data-open-tool');
    if (name) showTool(name);
  });
  $('toolSearch').addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase().trim();
    navItems.forEach((b) => {
      const text = b.textContent.toLowerCase();
      const match = !q || text.includes(q) || b.dataset.tool.includes(q);
      b.style.display = match ? '' : 'none';
    });
    $$('.nav-group').forEach((g) => {
      const any = $$('.nav-item', g).some((b) => b.style.display !== 'none');
      g.style.display = any ? '' : 'none';
    });
  });

  // ---------- sidebar hide / resize ----------
  const sidebarBtn = $('btnSidebar');
  const sidebarResizer = $('sidebarResizer');
  const SIDEBAR_KEY = 'devstudio.sidebar';
  function applySidebarState(state) {
    const collapsed = !!state.collapsed;
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    if (sidebarBtn) sidebarBtn.setAttribute('aria-pressed', collapsed ? 'false' : 'true');
    if (sidebar && state.width && !collapsed) sidebar.style.width = Math.max(200, Math.min(520, state.width)) + 'px';
  }
  function readSidebarState() {
    try { return JSON.parse(localStorage.getItem(SIDEBAR_KEY) || '{}'); } catch { return {}; }
  }
  function writeSidebarState(patch) {
    const s = { ...readSidebarState(), ...patch };
    localStorage.setItem(SIDEBAR_KEY, JSON.stringify(s));
    applySidebarState(s);
  }
  applySidebarState(readSidebarState());
  if (sidebarBtn) sidebarBtn.addEventListener('click', () => writeSidebarState({ collapsed: !readSidebarState().collapsed }));
  if (sidebarResizer && sidebar) {
    let startX = 0, startW = 0, dragging = false;
    const onMove = (e) => {
      if (!dragging) return;
      const w = Math.max(200, Math.min(520, startW + (e.clientX - startX)));
      sidebar.style.width = w + 'px';
    };
    const onUp = (e) => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('resizing');
      sidebarResizer.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const w = Math.max(200, Math.min(520, startW + (e.clientX - startX)));
      writeSidebarState({ width: w, collapsed: false });
    };
    sidebarResizer.addEventListener('pointerdown', (e) => {
      if (document.body.classList.contains('sidebar-collapsed')) writeSidebarState({ collapsed: false });
      dragging = true; startX = e.clientX; startW = sidebar.getBoundingClientRect().width;
      document.body.classList.add('resizing');
      sidebarResizer.classList.add('dragging');
      sidebarResizer.setPointerCapture(e.pointerId);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
    sidebarResizer.addEventListener('dblclick', () => writeSidebarState({ width: 280, collapsed: false }));
  }

  // ---------- nav group collapse + drag reorder ----------
  const GROUP_KEY = 'devstudio.navGroups';
  const ORDER_KEY = 'devstudio.navOrder';
  function readJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || ''); } catch { return fallback; } }
  function groupName(g) { return g.querySelector('.nav-group-title')?.textContent.replace(/[▾▸]/g,'').trim() || ''; }
  const groupState = readJSON(GROUP_KEY, {}) || {};
  $$('.nav-group').forEach((g) => {
    const title = g.querySelector('.nav-group-title');
    if (!title) return;
    const name = groupName(g);
    const chev = document.createElement('span');
    chev.className = 'chev';
    chev.innerHTML = '<svg viewBox="0 0 24 24" fill="none" width="14" height="14"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    title.appendChild(chev);
    if (groupState[name]) g.classList.add('collapsed');
    title.addEventListener('click', () => {
      g.classList.toggle('collapsed');
      const st = readJSON(GROUP_KEY, {}) || {};
      st[name] = g.classList.contains('collapsed');
      localStorage.setItem(GROUP_KEY, JSON.stringify(st));
    });
  });

  // drag reorder nav items
  const navOrder = readJSON(ORDER_KEY, null);
  if (Array.isArray(navOrder)) {
    $$('.nav-group').forEach((g) => {
      const items = $$('.nav-item[data-tool]', g);
      const map = new Map(items.map(i => [i.dataset.tool, i]));
      navOrder.forEach(id => { if (map.has(id)) g.appendChild(map.get(id)); });
    });
  }
  let dragItem = null;
  navItems.forEach((item) => {
    item.draggable = true;
    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.textContent = '⋮⋮';
    item.appendChild(handle);
    item.addEventListener('dragstart', (e) => { dragItem = item; item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.dataset.tool); });
    item.addEventListener('dragend', () => { item.classList.remove('dragging'); $$('.nav-group').forEach(g => g.classList.remove('drag-over')); dragItem = null; saveNavOrder(); });
    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (!dragItem || dragItem === item) return;
      const group = item.closest('.nav-group');
      if (!group || dragItem.closest('.nav-group') !== group) return;
      const rect = item.getBoundingClientRect();
      const after = (e.clientY - rect.top) > rect.height / 2;
      group.insertBefore(dragItem, after ? item.nextSibling : item);
    });
  });
  $$('.nav-group').forEach((g) => {
    g.addEventListener('dragover', (e) => { if (dragItem && dragItem.closest('.nav-group') === g) { e.preventDefault(); g.classList.add('drag-over'); } });
    g.addEventListener('dragleave', () => g.classList.remove('drag-over'));
    g.addEventListener('drop', (e) => { e.preventDefault(); g.classList.remove('drag-over'); saveNavOrder(); });
  });
  function saveNavOrder() {
    const order = $$('.nav-item[data-tool]').map(i => i.dataset.tool);
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  }

  // ---------- helpers ----------
  const get = (id) => $(id).value;
  const set = (id, v) => { $(id).value = v; };
  const on = (id, fn) => $(id).addEventListener('click', fn);
  function errMsg(e) { return e && e.message ? e.message : String(e); }
  function safe(fn, okMsg) {
    try { const r = fn(); if (okMsg) setStatus(okMsg, 'ok'); return r; }
    catch (e) { setStatus(errMsg(e), 'error'); toast(errMsg(e), 'error'); }
  }

  // ---------- Base64 ----------
  function utf8ToB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    const clean = b64.replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  on('b64Enc', () => safe(() => set('b64Out', utf8ToB64(get('b64In'))), 'Encoded'));
  on('b64Dec', () => safe(() => set('b64Out', b64ToUtf8(get('b64In'))), 'Decoded'));
  on('b64Swap', () => { const a = get('b64In'); set('b64In', get('b64Out')); set('b64Out', a); });
  on('b64Copy', () => copyText(get('b64Out')));
  on('b64Clear', () => { set('b64In', ''); set('b64Out', ''); });

  // ---------- URL ----------
  on('urlEnc', () => safe(() => set('urlOut', encodeURIComponent(get('urlIn'))), 'Encoded'));
  on('urlEncFull', () => safe(() => set('urlOut', encodeURI(get('urlIn'))), 'Encoded'));
  on('urlDec', () => safe(() => set('urlOut', decodeURIComponent(get('urlIn').replace(/\+/g, '%20'))), 'Decoded'));
  on('urlParse', () => safe(() => {
    const raw = get('urlIn').trim();
    let q = raw;
    try { const u = new URL(raw); q = u.search.startsWith('?') ? u.search.slice(1) : (u.hash.startsWith('#?') ? u.hash.slice(2) : raw); }
    catch { if (raw.includes('?')) q = raw.split('?').slice(1).join('?'); }
    const params = new URLSearchParams(q);
    const obj = {};
    for (const [k, v] of params.entries()) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        if (Array.isArray(obj[k])) obj[k].push(v); else obj[k] = [obj[k], v];
      } else obj[k] = v;
    }
    set('urlOut', JSON.stringify(obj, null, 2));
  }, 'Parsed'));
  on('urlSwap', () => { const a = get('urlIn'); set('urlIn', get('urlOut')); set('urlOut', a); });
  on('urlCopy', () => copyText(get('urlOut')));
  on('urlClear', () => { set('urlIn', ''); set('urlOut', ''); });

  // ---------- HTML Entities ----------
  const HTML_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function htmlEncode(s) { return s.replace(/[&<>"']/g, (c) => HTML_MAP[c]); }
  function htmlDecode(s) {
    const ta = document.createElement('textarea');
    ta.innerHTML = s;
    return ta.value;
  }
  on('htmlEnc', () => safe(() => set('htmlOut', htmlEncode(get('htmlIn'))), 'Encoded'));
  on('htmlDec', () => safe(() => set('htmlOut', htmlDecode(get('htmlIn'))), 'Decoded'));
  on('htmlSwap', () => { const a = get('htmlIn'); set('htmlIn', get('htmlOut')); set('htmlOut', a); });
  on('htmlCopy', () => copyText(get('htmlOut')));
  on('htmlClear', () => { set('htmlIn', ''); set('htmlOut', ''); });
  // ---------- JWT ----------
  function b64urlDecode(str) {
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4;
    if (pad === 2) s += '=='; else if (pad === 3) s += '='; else if (pad === 1) throw new Error('Invalid base64url string');
    return b64ToUtf8(s);
  }
  function fmtTs(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const ms = v > 1e12 ? v : v * 1000;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    return d.toISOString() + ' (' + d.toLocaleString() + ')';
  }
  on('jwtDec', () => safe(() => {
    const token = get('jwtIn').trim();
    if (!token) throw new Error('Paste a JWT token');
    const parts = token.split('.');
    if (parts.length < 2) throw new Error('JWT must have at least 2 dot-separated parts');
    const header = JSON.parse(b64urlDecode(parts[0]));
    const payload = JSON.parse(b64urlDecode(parts[1]));
    set('jwtHeader', JSON.stringify(header, null, 2));
    set('jwtPayload', JSON.stringify(payload, null, 2));
    const meta = [];
    if (payload.exp) meta.push(`exp: ${fmtTs(payload.exp)}`);
    if (payload.iat) meta.push(`iat: ${fmtTs(payload.iat)}`);
    if (payload.nbf) meta.push(`nbf: ${fmtTs(payload.nbf)}`);
    if (payload.exp) {
      const expMs = (payload.exp > 1e12 ? payload.exp : payload.exp * 1000);
      meta.push(expMs < Date.now() ? 'EXPIRED' : 'not expired');
    }
    $('jwtMeta').textContent = meta.join(' · ');
  }, 'Decoded'));
  on('jwtClear', () => { set('jwtIn', ''); set('jwtHeader', ''); set('jwtPayload', ''); $('jwtMeta').textContent = ''; });

  // ---------- JSON format ----------
  function parseJsonInput(text) {
    const t = text.trim();
    if (!t) throw new Error('Input is empty');
    return JSON.parse(t);
  }
  function sortKeysDeep(v) {
    if (Array.isArray(v)) return v.map(sortKeysDeep);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) out[k] = sortKeysDeep(v[k]);
      return out;
    }
    return v;
  }
  on('jsonFmt', () => safe(() => { set('jsonOut', JSON.stringify(parseJsonInput(get('jsonIn')), null, 2)); }, 'Formatted'));
  on('jsonMin', () => safe(() => { set('jsonOut', JSON.stringify(parseJsonInput(get('jsonIn')))); }, 'Minified'));
  on('jsonVal', () => safe(() => {
    const v = parseJsonInput(get('jsonIn'));
    const kind = Array.isArray(v) ? 'array' : (v === null ? 'null' : typeof v);
    const info = kind === 'array' ? `array (${v.length} items)` : kind === 'object' ? `object (${Object.keys(v).length} keys)` : kind;
    $('jsonMeta').textContent = `Valid JSON: ${info}`;
    setStatus(`Valid JSON: ${info}`, 'ok');
  }));
  on('jsonSort', () => safe(() => { set('jsonOut', JSON.stringify(sortKeysDeep(parseJsonInput(get('jsonIn'))), null, 2)); }, 'Keys sorted'));
  on('jsonCopy', () => copyText(get('jsonOut')));
  on('jsonClear', () => { set('jsonIn', ''); set('jsonOut', ''); $('jsonMeta').textContent = ''; });

  // ---------- JSON Diff ----------
  function diffValues(a, b, path, out) {
    if (Object.is(a, b)) return;
    const ta = Array.isArray(a) ? 'array' : (a === null ? 'null' : typeof a);
    const tb = Array.isArray(b) ? 'array' : (b === null ? 'null' : typeof b);
    if (ta !== tb) { out.push({ kind: 'type', path, a: ta, b: tb }); return; }
    if (ta === 'array') {
      const len = Math.max(a.length, b.length);
      for (let i = 0; i < len; i++) {
        const p = `${path}[${i}]`;
        if (i >= a.length) out.push({ kind: 'add', path: p, value: b[i] });
        else if (i >= b.length) out.push({ kind: 'del', path: p, value: a[i] });
        else diffValues(a[i], b[i], p, out);
      }
      return;
    }
    if (ta === 'object') {
      const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
      for (const k of keys) {
        const p = path ? `${path}.${k}` : k;
        if (!(k in a)) out.push({ kind: 'add', path: p, value: b[k] });
        else if (!(k in b)) out.push({ kind: 'del', path: p, value: a[k] });
        else diffValues(a[k], b[k], p, out);
      }
      return;
    }
    out.push({ kind: 'chg', path: path || '(root)', a, b });
  }
  function fmtVal(v) {
    const s = JSON.stringify(v);
    return s === undefined ? String(v) : (s.length > 120 ? s.slice(0, 117) + '...' : s);
  }
  on('jdiffRun', () => safe(() => {
    const a = parseJsonInput(get('jdiffA'));
    const b = parseJsonInput(get('jdiffB'));
    const out = [];
    diffValues(a, b, '', out);
    const target = $('jdiffOut');
    target.innerHTML = '';
    if (!out.length) {
      target.textContent = 'No differences. JSON values are equal.';
      $('jdiffMeta').textContent = 'Equal';
      return;
    }
    $('jdiffMeta').textContent = `${out.length} difference${out.length === 1 ? '' : 's'}`;
    for (const d of out) {
      const line = document.createElement('div');
      if (d.kind === 'add') { line.className = 'diff-add'; line.textContent = `+ ${d.path} = ${fmtVal(d.value)}`; }
      else if (d.kind === 'del') { line.className = 'diff-del'; line.textContent = `- ${d.path} = ${fmtVal(d.value)}`; }
      else if (d.kind === 'type') { line.className = 'diff-chg'; line.textContent = `~ ${d.path} (type: ${d.a} → ${d.b})`; }
      else { line.className = 'diff-chg'; line.textContent = `~ ${d.path}: ${fmtVal(d.a)} → ${fmtVal(d.b)}`; }
      target.appendChild(line);
    }
  }));
  on('jdiffSwap', () => { const a = get('jdiffA'); set('jdiffA', get('jdiffB')); set('jdiffB', a); });
  on('jdiffClear', () => { set('jdiffA', ''); set('jdiffB', ''); $('jdiffOut').textContent = ''; $('jdiffMeta').textContent = ''; });
  // ---------- CSV <-> JSON ----------
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else {
        if (c === '"') inQuotes = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else if (c === '\r') { /* ignore */ }
        else field += c;
      }
    }
    if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
    return rows.filter(r => !(r.length === 1 && r[0] === ''));
  }
  function toCSV(rows) {
    return rows.map(row => row.map(cell => {
      const s = cell === null || cell === undefined ? '' : String(cell);
      if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    }).join(',')).join('\n');
  }
  on('csvToJson', () => safe(() => {
    const rows = parseCSV(get('csvIn'));
    if (!rows.length) throw new Error('No CSV rows found');
    const useHeader = $('csvHeader').checked;
    let out;
    if (useHeader) {
      const headers = rows[0];
      out = rows.slice(1).map(r => {
        const obj = {};
        headers.forEach((h, i) => { obj[h || `col_${i + 1}`] = r[i] ?? ''; });
        return obj;
      });
    } else {
      out = rows;
    }
    set('csvOut', JSON.stringify(out, null, 2));
    $('csvMeta').textContent = `${out.length} row${out.length === 1 ? '' : 's'}`;
  }, 'Converted to JSON'));
  on('jsonToCsv', () => safe(() => {
    const v = parseJsonInput(get('csvIn'));
    if (!Array.isArray(v)) throw new Error('JSON must be an array');
    if (!v.length) { set('csvOut', ''); $('csvMeta').textContent = '0 rows'; return; }
    if (typeof v[0] === 'object' && v[0] !== null && !Array.isArray(v[0])) {
      const headers = Array.from(v.reduce((set, row) => { Object.keys(row || {}).forEach(k => set.add(k)); return set; }, new Set()));
      const rows = [headers, ...v.map(row => headers.map(h => {
        const val = row ? row[h] : '';
        if (val === null || val === undefined) return '';
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val);
      }))];
      set('csvOut', toCSV(rows));
      $('csvMeta').textContent = `${v.length} row${v.length === 1 ? '' : 's'}`;
    } else {
      const rows = v.map(r => Array.isArray(r) ? r : [r]);
      set('csvOut', toCSV(rows));
      $('csvMeta').textContent = `${rows.length} row${rows.length === 1 ? '' : 's'}`;
    }
  }, 'Converted to CSV'));
  on('csvCopy', () => copyText(get('csvOut')));
  on('csvClear', () => { set('csvIn', ''); set('csvOut', ''); $('csvMeta').textContent = ''; });

  // ---------- UUID / ULID ----------
  function uuidv4() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const hex = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const ULID_ALPH = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function ulid() {
    let t = Date.now();
    const timeChars = Array(10);
    for (let i = 9; i >= 0; i--) { timeChars[i] = ULID_ALPH[t % 32]; t = Math.floor(t / 32); }
    const rand = new Uint8Array(10);
    crypto.getRandomValues(rand);
    let randChars = '';
    // encode 80 bits into 16 base32 chars
    let val = 0, bits = 0;
    for (let i = 0; i < rand.length; i++) {
      val = (val << 8) | rand[i];
      bits += 8;
      while (bits >= 5) { bits -= 5; randChars += ULID_ALPH[(val >>> bits) & 31]; }
    }
    if (bits > 0) randChars += ULID_ALPH[(val << (5 - bits)) & 31];
    return timeChars.join('') + randChars.slice(0, 16);
  }
  function genList(fn) {
    const n = Math.max(1, Math.min(200, parseInt(get('uuidCount'), 10) || 1));
    const out = [];
    for (let i = 0; i < n; i++) out.push(fn());
    set('uuidOut', out.join('\n'));
    setStatus(`Generated ${n}`, 'ok');
  }
  on('uuidGen', () => genList(uuidv4));
  on('ulidGen', () => genList(ulid));
  on('uuidCopy', () => copyText(get('uuidOut')));
  on('uuidClear', () => set('uuidOut', ''));

  // ---------- Hash ----------
  async function shaHex(alg, text) {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest(alg, data);
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  on('hashRun', async () => {
    const text = get('hashIn');
    try {
      const [s1, s256, s384, s512] = await Promise.all([
        shaHex('SHA-1', text), shaHex('SHA-256', text), shaHex('SHA-384', text), shaHex('SHA-512', text)
      ]);
      set('hashSha1', s1); set('hashSha256', s256); set('hashSha384', s384); set('hashSha512', s512);
      setStatus('Hashes generated', 'ok');
    } catch (e) { setStatus(errMsg(e), 'error'); toast(errMsg(e), 'error'); }
  });
  on('hashClear', () => { set('hashIn', ''); ['hashSha1','hashSha256','hashSha384','hashSha512'].forEach(id => set(id, '')); });
  $$('[data-copy]').forEach(btn => btn.addEventListener('click', () => copyText(get(btn.dataset.copy))));
  // ---------- Regex ----------
  function getFlags() { return ( $('reG').checked ? 'g' : '') + ($('reI').checked ? 'i' : '') + ($('reM').checked ? 'm' : ''); }
  on('reRun', () => safe(() => {
    const pat = get('rePat');
    if (!pat) throw new Error('Enter a regex pattern');
    const flags = getFlags();
    const re = new RegExp(pat, flags);
    const text = get('reIn');
    const out = [];
    if (re.global) {
      let m;
      let guard = 0;
      while ((m = re.exec(text)) !== null) {
        out.push({ match: m[0], index: m.index, groups: m.slice(1), named: m.groups || null });
        if (m[0] === '') { re.lastIndex++; }
        if (++guard > 5000) { out.push({ note: 'Stopped after 5000 matches' }); break; }
      }
    } else {
      const m = re.exec(text);
      if (m) out.push({ match: m[0], index: m.index, groups: m.slice(1), named: m.groups || null });
    }
    $('reMeta').textContent = `${out.filter(x => x.match !== undefined).length} match(es)`;
    $('reOut').textContent = out.length ? out.map((o, i) => {
      if (o.note) return o.note;
      let s = `#${i + 1}  index=${o.index}  match=${JSON.stringify(o.match)}`;
      if (o.groups && o.groups.length) s += `\n    groups: ${JSON.stringify(o.groups)}`;
      if (o.named && Object.keys(o.named).length) s += `\n    named: ${JSON.stringify(o.named)}`;
      return s;
    }).join('\n') : 'No matches.';
  }));
  on('reClear', () => { set('rePat', ''); set('reIn', ''); $('reOut').textContent = ''; $('reMeta').textContent = ''; });

  // ---------- Epoch ----------
  function renderEpoch(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) throw new Error('Invalid date');
    $('epLocal').textContent = d.toLocaleString();
    $('epUtc').textContent = d.toISOString();
    $('epSec').textContent = String(Math.floor(d.getTime() / 1000));
    $('epMs').textContent = String(d.getTime());
    const diff = d.getTime() - Date.now();
    const abs = Math.abs(diff);
    const sec = Math.round(abs / 1000);
    const min = Math.round(sec / 60);
    const hr = Math.round(min / 60);
    const day = Math.round(hr / 24);
    let rel;
    if (sec < 60) rel = `${sec}s`;
    else if (min < 60) rel = `${min}m`;
    else if (hr < 48) rel = `${hr}h`;
    else rel = `${day}d`;
    $('epRel').textContent = diff === 0 ? 'now' : (diff > 0 ? `in ${rel}` : `${rel} ago`);
  }
  on('epNow', () => { const d = new Date(); set('epIn', String(Math.floor(d.getTime() / 1000))); set('epDateIn', d.toISOString()); safe(() => renderEpoch(d)); });
  on('epToDate', () => safe(() => {
    const raw = get('epIn').trim();
    if (!raw) throw new Error('Enter an epoch value');
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error('Epoch must be a number');
    const ms = Math.abs(n) < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    set('epDateIn', d.toISOString());
    renderEpoch(d);
  }, 'Converted'));
  on('epToEpoch', () => safe(() => {
    const raw = get('epDateIn').trim();
    if (!raw) throw new Error('Enter a date string');
    const d = new Date(raw);
    if (isNaN(d.getTime())) throw new Error('Invalid date string');
    set('epIn', String(Math.floor(d.getTime() / 1000)));
    renderEpoch(d);
  }, 'Converted'));
  on('epClear', () => { set('epIn', ''); set('epDateIn', ''); ['epLocal','epUtc','epSec','epMs','epRel'].forEach(id => $(id).textContent = '-'); });

  // ---------- Case / slug ----------
  function wordsFrom(s) {
    return s
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_\-./]+/g, ' ')
      .replace(/[^A-Za-z0-9 ]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(w => w.toLowerCase());
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function caseConvert(text) {
    const w = wordsFrom(text);
    if (!w.length) return {};
    return {
      'lowercase': w.join(' '),
      'UPPERCASE': w.join(' ').toUpperCase(),
      'Title Case': w.map(cap).join(' '),
      'camelCase': w[0] + w.slice(1).map(cap).join(''),
      'PascalCase': w.map(cap).join(''),
      'snake_case': w.join('_'),
      'SCREAMING_SNAKE': w.join('_').toUpperCase(),
      'kebab-case': w.join('-'),
      'dot.case': w.join('.'),
      'slug': w.join('-').replace(/[^a-z0-9-]/g, '')
    };
  }
  on('caseRun', () => {
    const map = caseConvert(get('caseIn'));
    const root = $('caseOut');
    root.innerHTML = '';
    const entries = Object.entries(map);
    if (!entries.length) { setStatus('Enter some text', 'error'); return; }
    for (const [label, value] of entries) {
      const row = document.createElement('label');
      row.className = 'hash-row';
      const span = document.createElement('span');
      span.textContent = label;
      const input = document.createElement('input');
      input.className = 'field mono';
      input.readOnly = true;
      input.value = value;
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Copy';
      btn.addEventListener('click', (e) => { e.preventDefault(); copyText(value); });
      row.append(span, input, btn);
      root.appendChild(row);
    }
    setStatus('Converted', 'ok');
  });
  on('caseCopyAll', () => {
    const vals = $$('#caseOut input').map(i => i.value).join('\n');
    copyText(vals);
  });
  on('caseClear', () => { set('caseIn', ''); $('caseOut').innerHTML = ''; });

  // ---------- Lorem ----------
  const LOREM_WORDS = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt mollit anim id est laborum'.split(' ');
  function makeParagraph() {
    const len = 40 + Math.floor(Math.random() * 35);
    const words = [];
    for (let i = 0; i < len; i++) words.push(LOREM_WORDS[Math.floor(Math.random() * LOREM_WORDS.length)]);
    const s = words.join(' ');
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  }
  on('loremGen', () => {
    const n = Math.max(1, Math.min(20, parseInt(get('loremCount'), 10) || 3));
    const out = [];
    for (let i = 0; i < n; i++) out.push(makeParagraph());
    set('loremOut', out.join('\n\n'));
  });
  on('loremCopy', () => copyText(get('loremOut')));
  on('loremClear', () => set('loremOut', ''));



  // ---------- pane splitters (drag to resize input/output) ----------
  function initSplitters() {
    $$('.panes2').forEach((container, idx) => {
      const panes = Array.from(container.children).filter(c => c.classList.contains('pane'));
      if (panes.length !== 2 || container.querySelector('.pane-resizer')) return;
      container.classList.add('resizable');
      const resizer = document.createElement('div');
      resizer.className = 'pane-resizer';
      resizer.title = 'Drag to resize panes';
      container.insertBefore(resizer, panes[1]);

      const key = 'devstudio.split.' + (container.closest('.tool')?.id || idx);
      const saved = localStorage.getItem(key);
      if (saved) container.style.setProperty('--split', saved);

      let dragging = false, startX = 0, startW = 0;
      const onMove = (e) => {
        if (!dragging) return;
        const total = container.getBoundingClientRect().width - 10;
        const w = Math.max(220, Math.min(total - 220, startW + (e.clientX - startX)));
        const pct = (w / total) * 100;
        container.style.setProperty('--split', pct + '%');
      };
      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('resizing');
        resizer.classList.remove('dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const val = container.style.getPropertyValue('--split');
        if (val) localStorage.setItem(key, val);
      };
      resizer.addEventListener('pointerdown', (e) => {
        if (window.matchMedia('(max-width: 1120px)').matches) return;
        dragging = true; startX = e.clientX;
        startW = panes[0].getBoundingClientRect().width;
        document.body.classList.add('resizing');
        resizer.classList.add('dragging');
        resizer.setPointerCapture(e.pointerId);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
      resizer.addEventListener('dblclick', () => { container.style.removeProperty('--split'); localStorage.removeItem(key); });

      // hide/show pane content toggles
      panes.forEach((pane, i) => {
        const label = pane.querySelector('.pane-label');
        if (!label || label.querySelector('.pane-toggle')) return;
        const wrap = document.createElement('div');
        wrap.className = 'pane-tools';
        const hint = label.querySelector('.pane-hint');
        if (hint) wrap.appendChild(hint);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pane-toggle';
        btn.textContent = 'Hide';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          pane.classList.toggle('collapsed-pane');
          btn.textContent = pane.classList.contains('collapsed-pane') ? 'Show' : 'Hide';
        });
        wrap.appendChild(btn);
        label.appendChild(wrap);
      });
    });
  }
  initSplitters();

  // ---------- API Client ----------
  function setupTabs(containerSel, panelPrefix, attr) {
    $$(containerSel).forEach((tab) => {
      tab.addEventListener('click', () => {
        const name = tab.dataset[attr];
        $$(containerSel).forEach(t => t.classList.toggle('active', t === tab));
        $$( `[id^="${panelPrefix}"]`).forEach(p => { p.hidden = p.id !== `${panelPrefix}${name}`; });
      });
    });
  }
  setupTabs('.api-tab[data-api-tab]', 'apiPanel-', 'apiTab');
  $$('.api-tab[data-res-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      const name = tab.dataset.resTab;
      $$('.api-tab[data-res-tab]').forEach(t => t.classList.toggle('active', t === tab));
      $('apiResBodyWrap').hidden = name !== 'body';
      $('apiResHeadersWrap').hidden = name !== 'headers';
    });
  });
  $$('.api-side-tab[data-side-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      $$('.api-side-tab[data-side-tab]').forEach(t => t.classList.toggle('active', t === tab));
      const name = tab.dataset.sideTab;
      ['history','collections','env'].forEach(n => { const el = $('apiSide-' + n); if (el) el.hidden = n !== name; });
    });
  });

  const SIDE_COLLAPSED_KEY = 'devstudio.apiSideCollapsed';
  function setApiSideCollapsed(collapsed) {
    const layout = document.querySelector('.api-layout');
    const btn = $('apiSideToggle');
    if (layout) layout.classList.toggle('side-collapsed', !!collapsed);
    if (btn) {
      btn.textContent = collapsed ? '⟩' : '⟨';
      btn.title = collapsed ? 'Show panel' : 'Hide panel';
      btn.setAttribute('aria-label', collapsed ? 'Show API side panel' : 'Hide API side panel');
      btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
    try { localStorage.setItem(SIDE_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch {}
  }
  if ($('apiSideToggle')) {
    $('apiSideToggle').addEventListener('click', () => {
      const collapsed = !document.querySelector('.api-layout')?.classList.contains('side-collapsed');
      setApiSideCollapsed(collapsed);
    });
    setApiSideCollapsed(localStorage.getItem(SIDE_COLLAPSED_KEY) === '1');
  }

  function escapeAttr(s) { return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  let apiLastBody = '';
  let apiLastBodyRaw = '';
  let apiLastBodyPretty = '';
  let apiLastBodyBuf = null;
  let apiLastHeaders = '';
  let apiLastStatus = 0;
  let apiLastTimeMs = 0;
  let apiLastContentType = '';
  let apiLastBodyNote = '';
  let apiLastIsJson = false;
  let apiLastIsBinary = false;
  let apiLastView = 'pretty';
  let apiLastBodyBytes = 0;
  const API_BODY_PREVIEW_CHARS = 200000;
  let apiBodyPreviewLimit = API_BODY_PREVIEW_CHARS;

  let apiRequestSeq = 0;
  let apiRequestPending = false;
  let activeController = null;
  let activeCancelReason = '';

  function setApiStatusHint(text, state) {
    const el = $('apiStatusMeta');
    if (!el) return;
    el.textContent = text;
    el.className = `pane-hint${state ? ' state-' + state : ''}`;
  }
  function setApiRequestPending(pending, token) {
    if (token != null && token !== apiRequestSeq) return;
    apiRequestPending = !!pending;
    const send = $('apiSend');
    const cancel = $('apiCancel');
    if (send) { send.disabled = apiRequestPending; send.textContent = apiRequestPending ? 'Sending…' : 'Send'; }
    if (cancel) cancel.disabled = !apiRequestPending;
  }
  function isCurrentApiRequest(token, tabId) {
    return token === apiRequestSeq && (!tabId || tabId === activeTabId);
  }
  function cancelActiveRequest(reason = 'Canceled') {
    if (!apiRequestPending) return;
    activeCancelReason = reason;
    apiRequestSeq++;
    setApiRequestPending(false);
    if (activeController) {
      try { activeController.abort(); } catch {}
      activeController = null;
    }
    clearApiResponseState(reason, 'warn');
    const meta = $('apiResMeta');
    if (meta) meta.innerHTML = `<span class="res-pill warn">${escapeAttr(reason)}</span>`;
  }
  function clearApiResponseState(message = 'No request sent', state = '') {
    apiLastBody = ''; apiLastBodyRaw = ''; apiLastBodyPretty = ''; apiLastBodyBuf = null; apiLastHeaders = ''; apiLastStatus = 0; apiLastTimeMs = 0; apiLastContentType = ''; apiLastBodyNote = ''; apiLastIsJson = false; apiLastIsBinary = false; apiLastView = 'pretty'; apiLastBodyBytes = 0; apiBodyPreviewLimit = API_BODY_PREVIEW_CHARS;
    renderApiBodyView();
    const meta = $('apiResMeta');
    if (meta) meta.innerHTML = '';
    setApiStatusHint(message, state);
    const testRoot = $('apiTestsResults');
    if (testRoot) testRoot.innerHTML = '';
    const testMeta = $('apiTestsMeta');
    if (testMeta) testMeta.textContent = 'No tests run';
  }

  function fmtBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function isTextualContentType(type) {
    const t = String(type || '').toLowerCase();
    if (!t) return true;
    if (t.startsWith('text/')) return true;
    return /(json|xml|javascript|html|css|csv|yaml|yml|graphql|x-www-form-urlencoded|\+json|\+xml)/.test(t);
  }
  function isBinaryContentType(type) {
    const t = String(type || '').toLowerCase();
    if (!t) return false;
    if (/^(image|audio|video)\//.test(t)) return true;
    if (t.includes('octet-stream') || t.includes('pdf') || t.includes('zip') || t.includes('gzip') || t.includes('font/')) return true;
    return !isTextualContentType(t);
  }
  function looksBinaryText(text) {
    if (!text) return false;
    let bad = 0; const len = Math.min(text.length, 4096);
    for (let i = 0; i < len; i++) { const c = text.charCodeAt(i); if (c === 0 || (c < 7) || (c > 13 && c < 32) || c === 127) bad++; }
    return bad / Math.max(1, len) > 0.1;
  }
  function setApiResMeta(pills) {
    const meta = $('apiResMeta');
    if (!meta) return;
    meta.innerHTML = (pills || []).map(p => `<span class="res-pill ${p.cls || ''}">${escapeAttr(p.text)}</span>`).join('');
  }
  function currentApiBodySource() {
    return apiLastIsJson && apiLastView === 'pretty' ? apiLastBodyPretty : apiLastBodyRaw;
  }
  function renderApiBodyView() {
    const bodyOut = $('apiResBody');
    const headersOut = $('apiResHeaders');
    const note = $('apiResBodyNote');
    const more = $('apiBodyShowMore');
    const viewBtn = $('apiResViewToggle');
    if (viewBtn) {
      viewBtn.hidden = !apiLastIsJson;
      viewBtn.textContent = apiLastView === 'pretty' ? 'Raw' : 'Pretty';
      viewBtn.title = apiLastIsJson ? (apiLastView === 'pretty' ? 'Show raw JSON' : 'Show pretty JSON') : '';
    }
    const source = currentApiBodySource() || (apiLastBodyNote ? '' : 'Send a request to see the response.');
    const q = ($('apiResFilter')?.value || '').trim().toLowerCase();
    const filtered = source ? (q ? filterLines(source, q) : source) : '';
    const truncated = !q && filtered && filtered.length > apiBodyPreviewLimit;
    const shown = truncated ? filtered.slice(0, apiBodyPreviewLimit) : filtered;
    if (bodyOut) bodyOut.textContent = shown || (apiLastBodyNote && !source ? apiLastBodyNote : 'Send a request to see the response.');
    if (note) {
      let msg = apiLastBodyNote || '';
      if (truncated) msg = `${msg ? msg + ' ' : ''}Preview capped at ${fmtBytes(apiBodyPreviewLimit)} of ${fmtBytes(new Blob([filtered]).size)}.`;
      if (q && source) msg = `${msg ? msg + ' ' : ''}Filter matches lines in the ${apiLastIsJson ? apiLastView : 'raw'} view.`;
      note.textContent = msg;
      note.style.display = msg ? 'block' : 'none';
    }
    if (more) more.hidden = !truncated;
    if (headersOut) headersOut.textContent = apiLastHeaders ? (q ? filterLines(apiLastHeaders, q) : apiLastHeaders) : '';
  }

  function makeKvRow(key='', value='', enabled=true) {
    const row = document.createElement('div');
    row.className = 'kv-row-editor';
    row.innerHTML = `<input type="checkbox" ${enabled ? 'checked' : ''} title="Enable"><input class="field mono" placeholder="Key" value="${escapeAttr(key)}"><input class="field mono" placeholder="Value" value="${escapeAttr(value)}"><button class="btn ghost-btn icon-del" title="Remove">✕</button>`;
    row.querySelector('.icon-del').addEventListener('click', () => { row.remove(); updateCounts(); });
    row.querySelectorAll('input').forEach(inp => inp.addEventListener('input', updateCounts));
    return row;
  }
  function readKvRows(container) {
    return $$('.kv-row-editor', container).map(r => {
      const ins = r.querySelectorAll('input');
      return { enabled: ins[0].checked, key: ins[1].value.trim(), value: ins[2].value };
    }).filter(r => r.enabled && r.key);
  }
  function setKvRows(container, rows, defaults=[]) {
    container.innerHTML = '';
    const list = (rows && rows.length ? rows : defaults);
    list.forEach(r => container.appendChild(makeKvRow(r.key || '', r.value || '', r.enabled !== false)));
    if (!container.children.length) container.appendChild(makeKvRow());
    updateCounts();
  }
  function getKvState(container) {
    return $$('.kv-row-editor', container).map(r => {
      const ins = r.querySelectorAll('input');
      return { enabled: ins[0].checked, key: ins[1].value, value: ins[2].value };
    });
  }
  function updateCounts() {
    const pc = readKvRows($('apiParams')).length;
    const hc = readKvRows($('apiHeaders')).length;
    const p = $('count-params'); if (p) p.textContent = pc ? `(${pc})` : '';
    const h = $('count-headers'); if (h) h.textContent = hc ? `(${hc})` : '';
  }

  const apiParams = $('apiParams');
  const apiHeaders = $('apiHeaders');
  const apiFormData = $('apiFormData');
  setKvRows(apiParams, [], [{key:'',value:'',enabled:true}]);
  setKvRows(apiHeaders, [], [{key:'Accept',value:'application/json',enabled:true}]);
  setKvRows(apiFormData, [], [{key:'',value:'',enabled:true}]);
  on('apiAddParam', () => { apiParams.appendChild(makeKvRow()); updateCounts(); });
  on('apiAddHeader', () => { apiHeaders.appendChild(makeKvRow()); updateCounts(); });
  on('apiAddFormData', () => apiFormData.appendChild(makeKvRow()));

  // auth
  const authFields = $('apiAuthFields');
  function renderAuth() {
    const t = $('apiAuthType').value;
    authFields.innerHTML = '';
    if (t === 'bearer') authFields.innerHTML = `<input id="apiToken" class="field mono" placeholder="Bearer token">`;
    else if (t === 'basic') authFields.innerHTML = `<input id="apiUser" class="field mono" placeholder="Username"><input id="apiPass" class="field mono" placeholder="Password" type="password">`;
    else if (t === 'apikey') authFields.innerHTML = `<input id="apiKeyName" class="field mono" placeholder="Header name (e.g. X-API-Key)"><input id="apiKeyValue" class="field mono" placeholder="Value">`;
  }
  if ($('apiAuthType')) { $('apiAuthType').addEventListener('change', renderAuth); renderAuth(); }

  // body type
  if ($('apiBodyType')) {
    $('apiBodyType').addEventListener('change', () => {
      const t = $('apiBodyType').value;
      $('apiBody').style.display = (t === 'none' || t === 'formdata') ? 'none' : '';
      $('apiFormDataWrap').hidden = t !== 'formdata';
    });
  }

  // environments
  const ENV_KEY = 'devstudio.api.envs';
  const HISTORY_KEY = 'devstudio.api.history';
  const COL_KEY = 'devstudio.api.collections';
  const TABS_KEY = 'devstudio.api.tabs';
  const ACTIVE_ENV_KEY = 'devstudio.api.activeEnv';
  const SECRET_STORE_KEY = 'devstudio.api.storeSecrets';
  const REDACTED = '[REDACTED]';
  const SENSITIVE_HEADER_RE = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key)$/i;
  const SENSITIVE_NAME_RE = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|session|credential)/i;
  function loadJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || ''); } catch { return fallback; } }
  function saveJson(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  function getStoreSecrets() { return localStorage.getItem(SECRET_STORE_KEY) === '1'; }
  function setStoreSecrets(v) { localStorage.setItem(SECRET_STORE_KEY, v ? '1' : '0'); }
  function redactSecret(v) { return getStoreSecrets() ? (v || '') : (v ? REDACTED : ''); }
  function isSensitiveKey(key) { const k = String(key || '').trim(); return SENSITIVE_HEADER_RE.test(k) || SENSITIVE_NAME_RE.test(k); }
  function redactKvRows(rows) {
    return (rows || []).map(r => ({ ...r, value: (!getStoreSecrets() && r?.enabled !== false && isSensitiveKey(r?.key)) ? REDACTED : (r?.value || '') }));
  }
  function redactRequestForStorage(req) {
    const r = JSON.parse(JSON.stringify(req || {}));
    r.headers = redactKvRows(r.headers);
    r.params = redactKvRows(r.params);
    r.formData = redactKvRows(r.formData);
    const auth = r.auth || {};
    r.auth = {
      token: redactSecret(auth.token),
      user: getStoreSecrets() ? (auth.user || '') : (auth.user ? REDACTED : ''),
      pass: redactSecret(auth.pass),
      keyName: auth.keyName || '',
      keyValue: redactSecret(auth.keyValue),
    };
    return r;
  }
  function scrubStoredApiData() {
    saveJson(HISTORY_KEY, (loadJson(HISTORY_KEY, []) || []).map(h => ({ ...h, request: redactRequestForStorage(h.request || {}) })).slice(0, 50));
    saveJson(COL_KEY, (loadJson(COL_KEY, [{id:'col_default', name:'My Collection', items:[]}]) || []).map(c => ({ ...c, items: (c.items || []).map(redactRequestForStorage) })));
    saveJson(TABS_KEY, (loadJson(TABS_KEY, []) || []).map(t => ({ ...t, name: t.name || t.req?.name || 'Request', req: redactRequestForStorage(t.req || {}) })));
  }
  function getEnvs() { return loadJson(ENV_KEY, [{id:'default', name:'Default', vars:[]}]); }
  function setEnvs(v) { saveJson(ENV_KEY, v); }
  function activeEnvId() { return localStorage.getItem(ACTIVE_ENV_KEY) || (getEnvs()[0] || {}).id || 'default'; }
  function setActiveEnv(id) { localStorage.setItem(ACTIVE_ENV_KEY, id); renderEnvSelects(); }

  function renderEnvSelects() {
    const envs = getEnvs();
    const active = activeEnvId();
    ['apiEnvSelect','apiEnvActive'].forEach(id => {
      const sel = $(id); if (!sel) return;
      sel.innerHTML = '';
      envs.forEach(e => { const o = document.createElement('option'); o.value = e.id; o.textContent = e.name; o.selected = e.id === active; sel.appendChild(o); });
      if (id === 'apiEnvActive') {
        const o = document.createElement('option'); o.value = ''; o.textContent = 'No environment'; o.selected = !active;
        // keep simple: first is default
      }
    });
    loadEnvEditor();
  }
  function loadEnvEditor() {
    const envs = getEnvs();
    const sel = $('apiEnvSelect');
    const env = envs.find(e => e.id === sel?.value) || envs[0];
    if (!env) return;
    setKvRows($('apiEnvVars'), (env.vars || []).map(v => ({key:v.key, value:v.value, enabled:v.enabled!==false})), []);
  }
  if ($('apiEnvSelect')) $('apiEnvSelect').addEventListener('change', loadEnvEditor);
  if ($('apiEnvActive')) $('apiEnvActive').addEventListener('change', e => setActiveEnv(e.target.value));
  on('apiEnvAdd', () => {
    const name = prompt('Environment name'); if (!name) return;
    const envs = getEnvs(); const env = {id: 'env_' + Date.now(), name: name.trim(), vars: []};
    envs.push(env); setEnvs(envs); setActiveEnv(env.id); renderEnvSelects(); $('apiEnvSelect').value = env.id; loadEnvEditor();
  });
  on('apiEnvAddVar', () => $('apiEnvVars').appendChild(makeKvRow()));
  on('apiEnvSave', () => {
    const envs = getEnvs(); const id = $('apiEnvSelect').value; const env = envs.find(e => e.id === id); if (!env) return;
    env.vars = getKvState($('apiEnvVars')).map(v => ({key:v.key.trim(), value:v.value, enabled:v.enabled})).filter(v => v.key);
    setEnvs(envs); toast('Environment saved'); renderEnvSelects();
  });
  on('apiEnvDelete', () => {
    let envs = getEnvs(); if (envs.length <= 1) { toast('Cannot delete last environment', 'error'); return; }
    const id = $('apiEnvSelect').value;
    envs = envs.filter(e => e.id !== id); setEnvs(envs); setActiveEnv(envs[0].id); renderEnvSelects();
  });

  function resolveVars(str) {
    if (typeof str !== 'string') return str;
    const envs = getEnvs();
    const env = envs.find(e => e.id === activeEnvId()) || envs[0];
    const map = {};
    (env?.vars || []).forEach(v => { if (v.enabled !== false && v.key) map[v.key] = v.value; });
    return str.replace(/\{\{\s*([a-zA-Z0-9_.\-]+)\s*\}\}/g, (_, k) => Object.prototype.hasOwnProperty.call(map, k) ? map[k] : `{{${k}}}`);
  }

  // --- tests ---
  function readTestRows() {
    const rows = [];
    $('apiTests')?.querySelectorAll('.test-row').forEach(row => {
      const type = row.querySelector('[data-role="type"]')?.value || 'status';
      const op = row.querySelector('[data-role="op"]')?.value || 'equals';
      const value = row.querySelector('[data-role="value"]')?.value ?? '';
      rows.push({ type, op, value });
    });
    return rows;
  }
  function setTestRows(rows) {
    const root = $('apiTests'); if (!root) return;
    root.innerHTML = '';
    const list = (rows && rows.length) ? rows : [{type:'status', op:'equals', value:'200'}];
    list.forEach(r => root.appendChild(makeTestRow(r)));
  }
  function makeTestRow(r = {}) {
    const row = document.createElement('div');
    row.className = 'test-row';
    row.innerHTML = `
      <select class="field" data-role="type">
        <option value="status">Status</option>
        <option value="time">Response time (ms)</option>
        <option value="bodyContains">Body contains</option>
        <option value="jsonHas">JSON has key</option>
        <option value="headerContains">Header contains</option>
      </select>
      <select class="field" data-role="op">
        <option value="equals">equals</option>
        <option value="lt">less than</option>
        <option value="contains">contains</option>
        <option value="exists">exists</option>
      </select>
      <input class="field mono" data-role="value" placeholder="Expected value">
      <button class="btn ghost-btn icon-del" title="Remove">✕</button>`;
    row.querySelector('[data-role="type"]').value = r.type || 'status';
    row.querySelector('[data-role="op"]').value = r.op || 'equals';
    row.querySelector('[data-role="value"]').value = r.value ?? '';
    row.querySelector('.icon-del').addEventListener('click', () => { row.remove(); if (!$('apiTests').children.length) setTestRows([]); });
    
    return row;
  }
  function runApiTests() {
    if (!apiLastStatus && !apiLastBody) {
      const root = $('apiTestsResults');
      if (root) root.innerHTML = '<div class="muted small">Send a request first, then run tests.</div>';
      const meta = $('apiTestsMeta');
      if (meta) meta.textContent = 'No response';
      return;
    }
    const tests = readTestRows();
    const res = [];
    let pass = 0;
    const body = apiLastBody || '';
    const headers = apiLastHeaders || '';
    let json = null;
    try { json = JSON.parse(body); } catch {}
    for (const t of tests) {
      let ok = false; let msg = '';
      const val = String(t.value ?? '');
      if (t.type === 'status') {
        const n = Number(val);
        ok = t.op === 'lt' ? apiLastStatus < n : apiLastStatus === n;
        msg = `Status ${apiLastStatus} ${t.op === 'lt' ? '<' : '=='} ${val}`;
      } else if (t.type === 'time') {
        const n = Number(val);
        ok = t.op === 'lt' ? apiLastTimeMs < n : apiLastTimeMs === n;
        msg = `Time ${apiLastTimeMs}ms ${t.op === 'lt' ? '<' : '=='} ${val}ms`;
      } else if (t.type === 'bodyContains') {
        ok = body.toLowerCase().includes(val.toLowerCase());
        msg = `Body contains "${val}"`;
      } else if (t.type === 'headerContains') {
        ok = headers.toLowerCase().includes(val.toLowerCase());
        msg = `Headers contain "${val}"`;
      } else if (t.type === 'jsonHas') {
        const parts = val.split('.').filter(Boolean);
        let cur = json; ok = parts.length > 0;
        for (const p of parts) { if (cur && typeof cur === 'object' && p in cur) cur = cur[p]; else { ok = false; break; } }
        msg = `JSON has "${val}"`;
      }
      if (ok) pass++;
      res.push({ ok, msg });
    }
    const root = $('apiTestsResults');
    if (root) root.innerHTML = res.map(r => `<div class="${r.ok ? 'test-pass' : 'test-fail'}">${r.ok ? 'PASS' : 'FAIL'} — ${escapeAttr(r.msg)}</div>`).join('') || '<div class="muted small">No tests.</div>';
    const meta = $('apiTestsMeta');
    if (meta) meta.textContent = tests.length ? `${pass}/${tests.length} passed` : 'No tests';
  }
  on('apiAddTest', () => $('apiTests')?.appendChild(makeTestRow({type:'status',op:'equals',value:'200'})));
  on('apiRunTests', runApiTests);

  function filterLines(text, query) {
    if (!query) return text;
    const lines = text.split('\n').filter(line => line.toLowerCase().includes(query));
    return lines.length ? lines.join('\n') : '(no matching lines)';
  }
  function applyResponseFilter() { renderApiBodyView(); }
  const resFilter = $('apiResFilter');
  if (resFilter) resFilter.addEventListener('input', applyResponseFilter);
  const viewToggle = $('apiResViewToggle');
  if (viewToggle) viewToggle.addEventListener('click', () => {
    if (!apiLastIsJson) return;
    apiLastView = apiLastView === 'pretty' ? 'raw' : 'pretty';
    renderApiBodyView();
  });
  const showMore = $('apiBodyShowMore');
  if (showMore) showMore.addEventListener('click', () => { apiBodyPreviewLimit = Math.max(apiBodyPreviewLimit * 2, (currentApiBodySource() || '').length); renderApiBodyView(); });

  function buildUrl() {
    const raw = resolveVars(get('apiUrl').trim());
    if (!raw) throw new Error('Enter a URL');
    const u = new URL(raw.match(/^https?:\/\//) ? raw : 'https://' + raw);
    for (const p of readKvRows(apiParams)) u.searchParams.append(resolveVars(p.key), resolveVars(p.value));
    return u.toString();
  }

  function collectRequest() {
    return {
      name: get('apiReqName').trim(),
      method: $('apiMethod').value,
      url: get('apiUrl'),
      params: getKvState(apiParams),
      headers: getKvState(apiHeaders),
      bodyType: $('apiBodyType').value,
      body: get('apiBody'),
      formData: getKvState(apiFormData),
      authType: $('apiAuthType').value,
      auth: {
        token: $('apiToken')?.value || '',
        user: $('apiUser')?.value || '',
        pass: $('apiPass')?.value || '',
        keyName: $('apiKeyName')?.value || '',
        keyValue: $('apiKeyValue')?.value || '',
      },
      timeout: parseInt(get('apiTimeout') || '30000', 10) || 30000,
      tests: readTestRows(),
    };
  }

  function loadRequest(r) {
    if (!r) return;
    set('apiReqName', r.name || '');
    $('apiMethod').value = r.method || 'GET';
    set('apiUrl', r.url || '');
    setKvRows(apiParams, r.params || [], [{key:'',value:'',enabled:true}]);
    setKvRows(apiHeaders, r.headers || [], [{key:'Accept',value:'application/json',enabled:true}]);
    $('apiBodyType').value = r.bodyType || 'json';
    $('apiBodyType').dispatchEvent(new Event('change'));
    set('apiBody', r.body || '');
    setKvRows(apiFormData, r.formData || [], [{key:'',value:'',enabled:true}]);
    $('apiAuthType').value = r.authType || 'none';
    renderAuth();
    if (r.auth) {
      if ($('apiToken')) $('apiToken').value = r.auth.token || '';
      if ($('apiUser')) $('apiUser').value = r.auth.user || '';
      if ($('apiPass')) $('apiPass').value = r.auth.pass || '';
      if ($('apiKeyName')) $('apiKeyName').value = r.auth.keyName || '';
      if ($('apiKeyValue')) $('apiKeyValue').value = r.auth.keyValue || '';
    }
    if (r.timeout) set('apiTimeout', String(r.timeout));
    setTestRows(r.tests || []);
    updateCounts();
  }

  // history
  function getHistory() { return loadJson(HISTORY_KEY, []); }
  function addHistory(entry) {
    const list = getHistory();
    list.unshift({ ...entry, request: redactRequestForStorage(entry.request || {}) });
    saveJson(HISTORY_KEY, list.slice(0, 50));
    renderHistory();
  }
  function renderHistory() {
    const list = getHistory();
    const root = $('apiHistoryList');
    root.innerHTML = '';
    if (!list.length) { root.innerHTML = '<div class="muted small">No requests yet.</div>'; return; }
    list.forEach((h, idx) => {
      const el = document.createElement('div');
      el.className = 'side-item';
      el.innerHTML = `<span class="method ${h.method.toLowerCase()}">${escapeAttr(h.method)}</span><div style="min-width:0;flex:1"><div class="url">${escapeAttr(h.url || '(no url)')}</div><div class="sub">${escapeAttr(h.status || '')} ${h.when ? new Date(h.when).toLocaleString() : ''}</div></div><button class="side-del" title="Remove">✕</button>`;
      el.addEventListener('click', (e) => { if (e.target.closest('.side-del')) return; loadRequest(h.request); });
      el.querySelector('.side-del').addEventListener('click', (e) => { e.stopPropagation(); const l = getHistory(); l.splice(idx,1); saveJson(HISTORY_KEY,l); renderHistory(); });
      root.appendChild(el);
    });
  }
  on('apiHistoryClear', () => { saveJson(HISTORY_KEY, []); renderHistory(); });

  // collections
  function getCollections() { return loadJson(COL_KEY, [{id:'col_default', name:'My Collection', items:[]}]); }
  function setCollections(v) { saveJson(COL_KEY, v); }
  function renderCollections() {
    const cols = getCollections();
    const root = $('apiCollectionsList');
    root.innerHTML = '';
    cols.forEach((col) => {
      const wrap = document.createElement('div');
      wrap.className = 'collection-group';
      const head = document.createElement('div');
      head.className = 'collection-head';
      head.innerHTML = `<span style="flex:1">${escapeAttr(col.name)}</span><span class="muted small">${(col.items||[]).length}</span><button class="side-del" data-act="delcol" title="Delete collection">✕</button>`;
      const items = document.createElement('div');
      items.className = 'collection-items';
      (col.items || []).forEach((item, idx) => {
        const el = document.createElement('div');
        el.className = 'side-item';
        el.innerHTML = `<span class="method ${String(item.method||'GET').toLowerCase()}">${escapeAttr(item.method||'GET')}</span><div style="min-width:0;flex:1"><div class="url">${escapeAttr(item.name || item.url || 'Untitled')}</div></div><button class="side-del" title="Remove">✕</button>`;
        el.addEventListener('click', (e) => { if (e.target.closest('.side-del')) return; loadRequest(item); });
        el.querySelector('.side-del').addEventListener('click', (e) => { e.stopPropagation(); col.items.splice(idx,1); setCollections(cols); renderCollections(); });
        items.appendChild(el);
      });
      head.addEventListener('click', (e) => {
        if (e.target.closest('[data-act="delcol"]')) {
          e.stopPropagation();
          if (!confirm(`Delete collection "${col.name}"?`)) return;
          setCollections(getCollections().filter(c => c.id !== col.id));
          renderCollections();
          return;
        }
        items.hidden = !items.hidden;
      });
      wrap.append(head, items);
      root.appendChild(wrap);
    });
  }
  on('apiNewCollection', () => {
    const name = prompt('Collection name'); if (!name) return;
    const cols = getCollections(); cols.push({id:'col_'+Date.now(), name:name.trim(), items:[]}); setCollections(cols); renderCollections();
  });
  on('apiSaveReq', () => {
    const req = redactRequestForStorage(collectRequest());
    if (!req.name) req.name = req.url || 'Untitled request';
    const cols = getCollections();
    let target = cols[0];
    if (cols.length > 1) {
      const names = cols.map((c,i) => `${i+1}. ${c.name}`).join('\n');
      const pick = prompt(`Save to which collection?\n${names}\n\nEnter number:`, '1');
      const idx = Math.max(1, Math.min(cols.length, parseInt(pick||'1',10)||1)) - 1;
      target = cols[idx];
    }
    target.items.push(req); setCollections(cols); renderCollections(); toast('Request saved');
  });
  on('apiExportData', () => {
    const data = {
      collections: (getCollections() || []).map(c => ({ ...c, items: (c.items || []).map(redactRequestForStorage) })),
      environments: getEnvs(),
      history: (getHistory() || []).map(h => ({ ...h, request: redactRequestForStorage(h.request || {}) })),
      exportedAt: new Date().toISOString(),
      secretsRedacted: !getStoreSecrets(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'dev-studio-api.json'; a.click(); URL.revokeObjectURL(a.href);
  });
  $('apiImportFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data.collections)) setCollections((data.collections || []).map(c => ({ ...c, items: (c.items || []).map(redactRequestForStorage) })));
      if (Array.isArray(data.environments)) setEnvs(data.environments);
      if (Array.isArray(data.history)) saveJson(HISTORY_KEY, (data.history || []).slice(0,50).map(h => ({ ...h, request: redactRequestForStorage(h.request || {}) })));
      scrubStoredApiData();
      renderCollections(); renderHistory(); renderEnvSelects(); toast('Imported');
    } catch (err) { toast('Import failed: ' + errMsg(err), 'error'); }
    e.target.value = '';
  });

  // send
  on('apiSend', async () => {
    const outHeaders = $('apiResHeaders');
    const meta = $('apiResMeta');
    const reqSnapshot = collectRequest();
    const requestToken = ++apiRequestSeq;
    const requestTabId = activeTabId;
    activeCancelReason = '';
    setApiRequestPending(true, requestToken);
    outHeaders.textContent = '';
    meta.innerHTML = '';
    $('apiResBody').textContent = 'Loading...';
    setApiStatusHint('Sending...', 'loading');

    let controller = null;
    let timer = null;
    let timedOut = false;
    try {
      const url = buildUrl();
      const method = $('apiMethod').value;
      const headers = {};
      for (const h of readKvRows(apiHeaders)) headers[resolveVars(h.key)] = resolveVars(h.value);

      const authType = $('apiAuthType').value;
      if (authType === 'bearer') {
        const tok = resolveVars($('apiToken')?.value?.trim() || '');
        if (tok) headers['Authorization'] = 'Bearer ' + tok;
      } else if (authType === 'basic') {
        headers['Authorization'] = 'Basic ' + btoa(resolveVars($('apiUser')?.value || '') + ':' + resolveVars($('apiPass')?.value || ''));
      } else if (authType === 'apikey') {
        const n = resolveVars($('apiKeyName')?.value?.trim() || ''); const v = resolveVars($('apiKeyValue')?.value || '');
        if (n) headers[n] = v;
      }

      const bodyType = $('apiBodyType').value;
      let body;
      if (!['GET','HEAD'].includes(method) && bodyType !== 'none') {
        if (bodyType === 'formdata') {
          const fd = new URLSearchParams();
          for (const p of readKvRows(apiFormData)) fd.append(resolveVars(p.key), resolveVars(p.value));
          body = fd.toString();
          if (!headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded';
        } else {
          body = resolveVars(get('apiBody'));
          if (bodyType === 'json' && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
          if (bodyType === 'form' && !headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded';
        }
      }

      const timeout = Math.max(0, parseInt(get('apiTimeout') || '30000', 10) || 30000);
      controller = new AbortController();
      activeController = controller;
      timer = timeout > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeout) : null;
      const started = performance.now();
      const res = await fetch(url, { method, headers, body, mode: 'cors', signal: controller.signal });
      if (!isCurrentApiRequest(requestToken, requestTabId)) return;
      const ms = Math.round(performance.now() - started);
      const contentType = res.headers.get('content-type') || '';
      const bodyBuf = await res.arrayBuffer();
      if (!isCurrentApiRequest(requestToken, requestTabId)) return;
      const bytes = bodyBuf.byteLength;
      let headersText = [...res.headers.entries()].map(([k,v]) => `${k}: ${v}`).join('\n');
      const headersRestricted = !headersText && res.type === 'opaque';
      if (!headersText) headersText = headersRestricted ? '(headers unavailable — CORS-limited/opaque response)' : '(no headers)';

      const isHead = method === 'HEAD';
      const noBody = isHead || res.status === 204 || res.status === 205 || bytes === 0;
      let bodyText = '';
      let binary = false;
      if (!noBody) {
        const canText = isTextualContentType(contentType) && !isBinaryContentType(contentType);
        if (canText) {
          bodyText = new TextDecoder().decode(bodyBuf);
          if (isBinaryContentType(contentType) || looksBinaryText(bodyText)) binary = true;
        } else {
          binary = true;
        }
      }

      let pretty = bodyText;
      let isJson = false;
      if (!binary && !noBody) {
        try { pretty = JSON.stringify(JSON.parse(bodyText), null, 2); isJson = true; } catch {}
      }

      apiLastBodyRaw = binary ? '' : bodyText;
      apiLastBodyPretty = binary ? '' : pretty;
      apiLastBody = isJson ? pretty : bodyText;
      apiLastBodyBuf = bodyBuf;
      apiLastIsJson = isJson;
      apiLastIsBinary = binary;
      apiLastHeaders = headersText;
      apiLastStatus = res.status;
      apiLastTimeMs = ms;
      apiLastContentType = contentType;
      apiLastBodyBytes = bytes;
      apiLastView = isJson ? 'pretty' : 'raw';
      apiBodyPreviewLimit = API_BODY_PREVIEW_CHARS;

      if (noBody) {
        apiLastBodyNote = isHead ? 'No body (HEAD request).' : (res.status === 204 || res.status === 205 ? `No body (HTTP ${res.status}).` : 'Empty response body.');
        apiLastBodyRaw = ''; apiLastBodyPretty = ''; apiLastBody = '';
      } else if (binary) {
        apiLastBodyNote = `Binary/unsupported content${contentType ? ` (${contentType})` : ''}. Preview not shown; use Download.`;
      } else {
        apiLastBodyNote = '';
      }
      if (headersRestricted) apiLastBodyNote = `${apiLastBodyNote ? apiLastBodyNote + ' ' : ''}Headers may be hidden by CORS.`;

      const filterInput = $('apiResFilter');
      if (filterInput) filterInput.value = '';
      renderApiBodyView();
      const ok = res.ok;
      setApiStatusHint(`${res.status} ${res.statusText || ''}`.trim() || `HTTP ${res.status}`, ok ? 'ok' : 'error');
      const pills = [
        { cls: ok ? 'ok' : 'err', text: `${res.status} ${res.statusText || ''}`.trim() },
        { text: `${ms} ms` },
        { text: fmtBytes(bytes) },
      ];
      if (contentType) pills.push({ text: contentType });
      if (noBody) pills.push({ text: isHead ? 'HEAD/no body' : 'No body' });
      if (binary) pills.push({ cls: 'warn', text: 'Binary/unsupported' });
      if (headersRestricted) pills.push({ cls: 'warn', text: 'CORS-limited headers' });
      setApiResMeta(pills);
      addHistory({ method, url, status: res.status, when: Date.now(), request: reqSnapshot });
      if (!ok) setStatus(`HTTP ${res.status}`, 'error'); else setStatus(`HTTP ${res.status} (${ms} ms)`, 'ok');
      runApiTests();
    } catch (e) {
      if (!isCurrentApiRequest(requestToken, requestTabId)) return;
      const aborted = e?.name === 'AbortError';
      const canceled = aborted && !!activeCancelReason;
      const timeoutHit = aborted && timedOut && !canceled;
      const label = canceled ? 'Canceled' : timeoutHit ? 'Timeout' : 'Network / CORS error';
      const msg = canceled ? activeCancelReason : timeoutHit ? 'Request timed out' : (e?.message ? e.message : String(e));
      clearApiResponseState(label, canceled ? 'warn' : 'error');
      apiLastBodyRaw = msg; apiLastBody = msg;
      apiLastBodyNote = canceled ? '' : 'Request did not return a readable response body.';
      renderApiBodyView();
      setApiStatusHint(label, canceled ? 'warn' : 'error');
      setApiResMeta([{ cls: canceled ? 'warn' : 'err', text: label }, { text: '0 B' }]);
      addHistory({ method: reqSnapshot.method, url: reqSnapshot.url, status: label, when: Date.now(), request: reqSnapshot });
      setStatus(msg, canceled ? '' : 'error');
    } finally {
      if (timer) clearTimeout(timer);
      if (activeController === controller) activeController = null;
      if (isCurrentApiRequest(requestToken, requestTabId)) activeCancelReason = '';
      setApiRequestPending(false, requestToken);
    }
  });
  on('apiCancel', () => cancelActiveRequest('Canceled'));

  on('apiCopyRes', () => copyText(currentApiBodySource() || $('apiResBody').textContent || ''));
  on('apiDownloadRes', () => {
    const hasBinary = apiLastBodyBuf && apiLastIsBinary && apiLastBodyBytes > 0;
    const name = hasBinary ? 'response.bin' : (apiLastIsJson ? 'response.json' : 'response.txt');
    const type = hasBinary ? (apiLastContentType || 'application/octet-stream') : (apiLastIsJson ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8');
    const blob = hasBinary ? new Blob([apiLastBodyBuf], { type }) : new Blob([currentApiBodySource() || ''], { type });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  });
  on('apiClear', () => {
    cancelActiveRequest('Canceled');
    set('apiUrl', ''); set('apiBody', ''); set('apiReqName','');
    clearApiResponseState();
    setKvRows(apiParams, [], [{key:'',value:'',enabled:true}]);
  });

  function buildCurrentRequestResolved() {
    const req = collectRequest();
    let url = '';
    try { url = buildUrl(); } catch { url = req.url || 'https://api.example.com'; }
    const method = req.method;
    const headers = {};
    for (const h of readKvRows(apiHeaders)) headers[resolveVars(h.key)] = resolveVars(h.value);
    const authType = $('apiAuthType').value;
    if (authType === 'bearer') { const tok = resolveVars($('apiToken')?.value?.trim()||''); if (tok) headers['Authorization'] = 'Bearer ' + tok; }
    else if (authType === 'basic') headers['Authorization'] = 'Basic ' + btoa(resolveVars($('apiUser')?.value||'') + ':' + resolveVars($('apiPass')?.value||''));
    else if (authType === 'apikey') { const n = resolveVars($('apiKeyName')?.value?.trim()||''); if (n) headers[n] = resolveVars($('apiKeyValue')?.value||''); }
    let body = '';
    if (!['GET','HEAD'].includes(method) && req.bodyType !== 'none') {
      if (req.bodyType === 'formdata') {
        const fd = new URLSearchParams(); for (const p of readKvRows(apiFormData)) fd.append(resolveVars(p.key), resolveVars(p.value)); body = fd.toString();
        if (!headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      } else {
        body = resolveVars(get('apiBody'));
        if (req.bodyType === 'json' && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
        if (req.bodyType === 'form' && !headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }
    return { method, url, headers, body };
  }

  function generateCode(lang) {
    const { method, url, headers, body } = buildCurrentRequestResolved();
    const escS = (v) => String(v).replace(/\\/g, '\\\\').replace(/'/g, "'\\''");
    if (lang === 'fetch') {
      const opt = { method, headers };
      if (body) opt.body = body;
      return `const res = await fetch('${escS(url)}', ${JSON.stringify(opt, null, 2)});\nconst data = await res.text();\nconsole.log(res.status, data);`;
    }
    if (lang === 'python') {
      const hdr = JSON.stringify(headers, null, 2);
      const bodyArg = body ? `,\n    data=${JSON.stringify(body)}` : '';
      return `import requests\n\nres = requests.request(\n    ${JSON.stringify(method)},\n    ${JSON.stringify(url)},\n    headers=${hdr}${bodyArg},\n    timeout=30,\n)\nprint(res.status_code)\nprint(res.text)`;
    }
    const lines = [`curl -X ${method} '${escS(url)}'`];
    Object.entries(headers).forEach(([k,v]) => lines.push(`  -H '${escS(k)}: ${escS(v)}'`));
    if (body) lines.push(`  --data '${escS(body)}'`);
    return lines.join(' \\\n');
  }

  on('apiCodeBtn', () => {
    try {
      const lang = $('apiCodeLang')?.value || 'curl';
      const code = generateCode(lang);
      $('apiResBody').textContent = code;
      $('apiResMeta').innerHTML = `<span class="res-pill">${escapeAttr(lang)} snippet</span>`;
      setApiStatusHint('Code snippet');
      setStatus('Code snippet generated');
    } catch (e) { setStatus('Code gen failed: ' + errMsg(e), 'error'); }
  });

  // request tabs
  function getTabs() { return loadJson(TABS_KEY, []); }
  function setTabs(v) { saveJson(TABS_KEY, v); }
  function newTabData(req) {
    const r = redactRequestForStorage(req || collectRequest());
    return { id: 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name: r.name || 'New Request', req: r };
  }
  let activeTabId = localStorage.getItem('devstudio.api.activeTab') || '';
  function ensureTabs() {
    let tabs = getTabs();
    if (!tabs.length) { tabs = [newTabData()]; setTabs(tabs); activeTabId = tabs[0].id; }
    if (!tabs.find(t => t.id === activeTabId)) activeTabId = tabs[0].id;
    return tabs;
  }
  function renderReqTabs() {
    const tabs = ensureTabs();
    const root = $('apiReqTabs'); if (!root) return;
    root.innerHTML = '';
    tabs.forEach(t => {
      const el = document.createElement('button');
      el.className = 'req-tab' + (t.id === activeTabId ? ' active' : '');
      el.innerHTML = `<span class="name">${escapeAttr(t.name || t.req?.method || 'Request')}</span><span class="close" title="Close">×</span>`;
      el.addEventListener('click', (e) => {
        if (e.target.closest('.close')) {
          e.stopPropagation();
          let list = getTabs();
          if (list.length <= 1) return;
          list = list.filter(x => x.id !== t.id);
          setTabs(list);
          if (activeTabId === t.id) {
            cancelActiveRequest('Canceled — tab closed');
            activeTabId = list[0].id;
            clearApiResponseState();
            loadRequest(list[0].req);
          }
          localStorage.setItem('devstudio.api.activeTab', activeTabId);
          renderReqTabs();
          return;
        }
        saveActiveTab();
        if (activeTabId !== t.id) {
          cancelActiveRequest('Canceled — switched tab');
          activeTabId = t.id;
          localStorage.setItem('devstudio.api.activeTab', activeTabId);
          clearApiResponseState();
        }
        loadRequest(t.req);
        renderReqTabs();
      });
      root.appendChild(el);
    });
  }
  function saveActiveTab() {
    const tabs = getTabs();
    const t = tabs.find(x => x.id === activeTabId);
    if (!t) return;
    t.req = redactRequestForStorage(collectRequest());
    t.name = t.req.name || `${t.req.method} ${t.req.url || 'Request'}`.slice(0, 28);
    setTabs(tabs);
  }
  function syncTabFromUI() { saveActiveTab(); renderReqTabs(); }
  on('apiNewTab', () => { cancelActiveRequest('Canceled — new tab'); saveActiveTab(); const tabs = getTabs(); const t = newTabData({method:'GET',url:'',params:[{key:'',value:'',enabled:true}],headers:[{key:'Accept',value:'application/json',enabled:true}],bodyType:'json',body:'',formData:[],authType:'none',auth:{},timeout:30000,name:''}); tabs.push(t); setTabs(tabs); activeTabId = t.id; localStorage.setItem('devstudio.api.activeTab', activeTabId); clearApiResponseState(); loadRequest(t.req); renderReqTabs(); });
  on('apiDupReq', () => { cancelActiveRequest('Canceled — duplicated tab'); saveActiveTab(); const tabs = getTabs(); const cur = tabs.find(x=>x.id===activeTabId); const t = newTabData(JSON.parse(JSON.stringify(cur?.req || collectRequest()))); t.name = (t.req.name || 'Request') + ' copy'; tabs.push(t); setTabs(tabs); activeTabId=t.id; localStorage.setItem('devstudio.api.activeTab', activeTabId); clearApiResponseState(); loadRequest(t.req); renderReqTabs(); });

  // save active tab when key fields change
  ['apiReqName','apiUrl','apiMethod','apiBody','apiBodyType','apiAuthType','apiTimeout'].forEach(id => {
    const el = $(id); if (!el) return;
    el.addEventListener('change', syncTabFromUI);
    el.addEventListener('input', () => { clearTimeout(el._tabTimer); el._tabTimer = setTimeout(syncTabFromUI, 400); });
  });

  // override tab selection to keep active tab in sync
  const _oldRenderReqTabs = renderReqTabs;

  const secretToggle = $('apiStoreSecrets');
  if (secretToggle) {
    secretToggle.checked = getStoreSecrets();
    secretToggle.addEventListener('change', () => {
      setStoreSecrets(secretToggle.checked);
      scrubStoredApiData();
      saveActiveTab();
      const active = getTabs().find(t => t.id === activeTabId);
      if (active?.req) loadRequest(active.req);
      renderReqTabs(); renderHistory(); renderCollections();
      toast(getStoreSecrets() ? 'Raw secrets will be stored/exported on this browser' : 'Stored API secrets redacted', getStoreSecrets() ? 'warn' : 'ok');
    });
  }
  on('apiClearSecrets', () => {
    if (!confirm('Clear saved API history, collections, request tabs, and environment variables from this browser?')) return;
    cancelActiveRequest('Canceled — data cleared');
    saveJson(HISTORY_KEY, []);
    saveJson(COL_KEY, [{id:'col_default', name:'My Collection', items:[]}]);
    saveJson(ENV_KEY, [{id:'default', name:'Default', vars:[]}]);
    saveJson(TABS_KEY, []);
    localStorage.removeItem(ACTIVE_ENV_KEY);
    localStorage.removeItem('devstudio.api.activeTab');
    activeTabId = '';
    ensureTabs();
    activeTabId = getTabs()[0].id;
    clearApiResponseState('API data cleared');
    loadRequest(getTabs()[0].req);
    renderReqTabs(); renderHistory(); renderCollections(); renderEnvSelects();
    toast('Local API data cleared');
  });

  if (!getStoreSecrets()) scrubStoredApiData();

  // initialize tabs
  ensureTabs();
  const _active = getTabs().find(t => t.id === activeTabId);
  if (_active?.req) loadRequest(_active.req);
  renderReqTabs();

  renderEnvSelects();
  renderHistory();
  renderCollections();

  // ---------- init ----------
  const initial = (location.hash || '').replace('#', '') || localStorage.getItem('devstudio.tool') || 'home';
  const exists = navItems.some(b => b.dataset.tool === initial);
  const startTool = exists ? initial : 'home';
  const open = getOpenTabs();
  if (!open.length) setOpenTabs([startTool]);
  showTool(startTool);

  // prefill epoch with now for convenience
  const now = new Date();
  set('epIn', String(Math.floor(now.getTime() / 1000)));
  set('epDateIn', now.toISOString());
  renderEpoch(now);
})();
