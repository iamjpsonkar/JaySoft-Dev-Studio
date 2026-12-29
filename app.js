'use strict';

import { createLogger } from './js/log.js';
import { toCurl } from './js/curl.js';
import { buildResolvedRequest, mergeVars, forbiddenHeadersIn, resolveText } from './js/build-request.js';
import { executeRequest } from './js/exec.js';
import { runScript } from './js/script-runner.js';
import { createJar } from './js/cookies.js';
import { getTransport, loadTransportSettings, saveTransportSettings, failureHint, detectAgent, isOpaqueNetworkError } from './js/transport.js';
import { initApiUi } from './js/api-ui.js';
import { initClipUi } from './js/clip-ui.js';

(() => {
  const apiLog = createLogger('api');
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
    // ---------- Password / random string ----------
  const PW_SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{}|;:,.<>?'
  };
  const PW_AMBIGUOUS = new Set(['O', '0', 'I', 'l', '1', '|']);
  function secureRandomInt(max) {
    if (max <= 0) throw new Error('Random range must be positive');
    const range = 0x100000000;
    const limit = range - (range % max);
    const buf = new Uint32Array(1);
    let val;
    do {
      crypto.getRandomValues(buf);
      val = buf[0];
    } while (val >= limit);
    return val % max;
  }
  function buildPasswordSets() {
    const excludeAmbig = Boolean($('pwNoAmbig') && $('pwNoAmbig').checked);
    const filter = (str) => excludeAmbig ? [...str].filter(ch => !PW_AMBIGUOUS.has(ch)).join('') : str;
    const sets = [];
    if ($('pwUpper') && $('pwUpper').checked) sets.push(filter(PW_SETS.upper));
    if ($('pwLower') && $('pwLower').checked) sets.push(filter(PW_SETS.lower));
    if ($('pwDigits') && $('pwDigits').checked) sets.push(filter(PW_SETS.digits));
    if ($('pwSymbols') && $('pwSymbols').checked) sets.push(filter(PW_SETS.symbols));
    return sets.filter(Boolean);
  }
  function generatePassword() {
    safe(() => {
      const sets = buildPasswordSets();
      if (!sets.length) throw new Error('Enable at least one character set');
      const pool = [...new Set(sets.join(''))].join('');
      const rawLen = parseInt(get('pwLen'), 10);
      const len = Math.max(4, Math.min(128, Number.isFinite(rawLen) ? rawLen : 16));
      set('pwLen', String(len));
      if ($('pwLenRange')) $('pwLenRange').value = String(len);
      const chars = [];
      if (len >= sets.length) {
        sets.forEach(s => chars.push(s[secureRandomInt(s.length)]));
      }
      while (chars.length < len) {
        chars.push(pool[secureRandomInt(pool.length)]);
      }
      for (let i = chars.length - 1; i > 0; i--) {
        const j = secureRandomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
      }
      set('pwOut', chars.join(''));
      const entropy = Math.round(len * Math.log2(pool.length));
      if ($('pwMeta')) $('pwMeta').textContent = `${len} chars · pool ${pool.length} · ~${entropy} bits`;
      setStatus(`Generated ${len}-char password (~${entropy} bits)`, 'ok');
    });
  }
  on('pwGen', generatePassword);
  on('pwCopy', () => copyText(get('pwOut')));
  on('pwClear', () => {
    set('pwOut', '');
    if ($('pwMeta')) $('pwMeta').textContent = '—';
    setStatus('Cleared', 'ok');
  });
  if ($('pwLen') && $('pwLenRange')) {
    $('pwLenRange').addEventListener('input', () => {
      set('pwLen', $('pwLenRange').value);
      generatePassword();
    });
    $('pwLen').addEventListener('change', () => {
      const v = Math.max(4, Math.min(128, parseInt(get('pwLen'), 10) || 16));
      set('pwLen', String(v));
      $('pwLenRange').value = String(v);
      generatePassword();
    });
  }
  ['pwUpper', 'pwLower', 'pwDigits', 'pwSymbols', 'pwNoAmbig'].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener('change', generatePassword);
  });
  // ---------- HMAC generator ----------
  async function computeHmac(algo, keyStr, msgStr, fmt) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(keyStr),
      { name: 'HMAC', hash: { name: algo } },
      false,
      ['sign']
    );
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msgStr)));
    if (fmt === 'base64') {
      let bin = '';
      for (const b of sig) bin += String.fromCharCode(b);
      return btoa(bin);
    }
    return [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  async function runHmac() {
    try {
      const key = get('hmacKey');
      if (!key) throw new Error('Enter a secret key');
      const msg = get('hmacMsg');
      const fmt = ($('hmacFmt') && $('hmacFmt').value) || 'hex';
      const [h256, h384, h512] = await Promise.all([
        computeHmac('SHA-256', key, msg, fmt),
        computeHmac('SHA-384', key, msg, fmt),
        computeHmac('SHA-512', key, msg, fmt),
      ]);
      set('hmacSha256', h256);
      set('hmacSha384', h384);
      set('hmacSha512', h512);
      setStatus(`HMAC (${fmt}) generated`, 'ok');
    } catch (e) { setStatus(errMsg(e), 'error'); toast(errMsg(e), 'error'); }
  }
  on('hmacGen', runHmac);
  if ($('hmacFmt')) $('hmacFmt').addEventListener('change', () => { if (get('hmacKey')) runHmac(); });
  on('hmacClear', () => {
    set('hmacKey', ''); set('hmacMsg', '');
    ['hmacSha256', 'hmacSha384', 'hmacSha512'].forEach(id => set(id, ''));
    setStatus('Cleared', 'ok');
  });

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

  // ---------- Text stats & whitespace ----------
  function updateTextStats() {
    const text = get('tsIn');
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split(/\r\n|\r|\n/).length : 0;
    const bytes = new TextEncoder().encode(text).length;
    const crlf = (text.match(/\r\n/g) || []).length;
    const lf = (text.replace(/\r\n/g, '').match(/\n/g) || []).length;
    const eol = crlf && lf ? `Mixed (${crlf} CRLF, ${lf} LF)` : crlf ? `CRLF (${crlf})` : lf ? `LF (${lf})` : 'None';
    const tabs = (text.match(/\t/g) || []).length;
    const blankLines = text ? text.split(/\r\n|\r|\n/).filter(l => !l.trim()).length : 0;
    const edgeSpaces = text ? text.split(/\r\n|\r|\n/).filter(l => /^\s|\s$/.test(l)).length : 0;
    if ($('tsSummary')) $('tsSummary').textContent = `${chars} chars · ${words} words · ${lines} lines · ${bytes} bytes`;
    if ($('tsDetail')) $('tsDetail').textContent = `Line endings: ${eol} · Tabs: ${tabs} · Blank lines: ${blankLines} · Lines w/ edge spaces: ${edgeSpaces}`;
  }
  function applyTextTransform(fn, label) {
    const out = fn(get('tsIn'));
    set('tsIn', out);
    updateTextStats();
    setStatus(label, 'ok');
  }
  if ($('tsIn')) $('tsIn').addEventListener('input', updateTextStats);
  on('tsTrim', () => applyTextTransform(t => t.split(/\r\n|\r|\n/).map(l => l.trim()).join('\n'), 'Trimmed lines'));
  on('tsCollapse', () => applyTextTransform(t => t.replace(/[ \t]{2,}/g, ' '), 'Collapsed extra spaces'));
  on('tsNoBlank', () => applyTextTransform(t => t.split(/\r\n|\r|\n/).filter(l => l.trim().length > 0).join('\n'), 'Removed blank lines'));
  on('tsLf', () => applyTextTransform(t => t.replace(/\r\n|\r/g, '\n'), 'Normalized to LF'));
  on('tsCrlf', () => applyTextTransform(t => t.replace(/\r\n|\r|\n/g, '\r\n'), 'Normalized to CRLF'));
  on('tsTab2Sp', () => applyTextTransform(t => t.replace(/\t/g, '  '), 'Converted tabs to 2 spaces'));
  on('tsSp2Tab', () => applyTextTransform(t => t.replace(/  /g, '\t'), 'Converted 2 spaces to tabs'));
  on('tsCopy', () => copyText(get('tsIn')));
  on('tsClear', () => { set('tsIn', ''); updateTextStats(); setStatus('Cleared', 'ok'); });

  // ---------- HTTP Status & Header Reference ----------
  const HTTP_REF_ITEMS = [['1xx','100','Continue','Request received; continue sending body.'],['1xx','101','Switching Protocols','Server accepts protocol upgrade.'],['1xx','102','Processing','Server is processing the request.'],['1xx','103','Early Hints','Preload hints sent before final response.'],['2xx','200','OK','Request succeeded.'],['2xx','201','Created','Resource created successfully.'],['2xx','202','Accepted','Request accepted for async processing.'],['2xx','204','No Content','Succeeded with no response body.'],['2xx','206','Partial Content','Partial resource returned for Range request.'],['3xx','301','Moved Permanently','Resource permanently moved to new URI.'],['3xx','302','Found','Resource temporarily at another URI.'],['3xx','303','See Other','Redirect client using GET to another URI.'],['3xx','304','Not Modified','Cached version is still valid.'],['3xx','307','Temporary Redirect','Temporary redirect preserving HTTP method.'],['3xx','308','Permanent Redirect','Permanent redirect preserving HTTP method.'],['4xx','400','Bad Request','Malformed request syntax or payload.'],['4xx','401','Unauthorized','Authentication is required.'],['4xx','403','Forbidden','Authenticated but access is denied.'],['4xx','404','Not Found','Requested resource was not found.'],['4xx','405','Method Not Allowed','HTTP method not allowed on resource.'],['4xx','408','Request Timeout','Server timed out waiting for request.'],['4xx','409','Conflict','Request conflicts with current resource state.'],['4xx','410','Gone','Resource permanently removed.'],['4xx','413','Payload Too Large','Request body exceeds server limit.'],['4xx','415','Unsupported Media Type','Media type not supported by server.'],['4xx','422','Unprocessable Entity','Semantic or validation error in request.'],['4xx','429','Too Many Requests','Rate limit exceeded.'],['5xx','500','Internal Server Error','Unexpected server-side error.'],['5xx','501','Not Implemented','Server does not support the functionality.'],['5xx','502','Bad Gateway','Invalid response from upstream server.'],['5xx','503','Service Unavailable','Server temporarily unavailable or overloaded.'],['5xx','504','Gateway Timeout','Upstream server did not respond in time.'],['headers','Accept','Request','Media types the client can process.'],['headers','Authorization','Request','Credentials for authenticating the client.'],['headers','Cache-Control','Caching','Directives for request and response caching.'],['headers','Content-Type','Request / Response','Media type of the message body.'],['headers','Cookie','Request','Stored HTTP cookies sent to the server.'],['headers','Set-Cookie','Response','Server instruction to store a cookie.'],['headers','Location','Response','Target URL for redirects or created resource.'],['headers','ETag','Caching','Identifier for a specific resource version.'],['headers','If-None-Match','Caching','Conditional request using cached ETag.'],['headers','Origin','Request','Origin that initiated the request.'],['headers','User-Agent','Request','Client application, OS, and version info.'],['headers','Access-Control-Allow-Origin','CORS','Origins permitted to read the response.'],['headers','Access-Control-Allow-Methods','CORS','Allowed HTTP methods for CORS requests.'],['headers','Access-Control-Allow-Headers','CORS','Allowed custom headers for CORS requests.'],['headers','Strict-Transport-Security','Security','Enforces HTTPS connections (HSTS).'],['headers','Content-Security-Policy','Security','Restricts allowed resource origins (CSP).'],['headers','X-Content-Type-Options','Security','Prevents MIME-type sniffing (nosniff).'],['headers','X-Frame-Options','Security','Controls framing to prevent clickjacking.'],['headers','Referrer-Policy','Security','Controls referrer info sent with requests.'],['headers','Vary','Caching','Headers that affect cached response matching.'],['headers','Retry-After','Response','Time to wait before retrying a request.']];
  function renderHttpRef() { const list = $('httpRefList'); if (!list) return; const q = ($('httpRefQuery')?.value || '').trim().toLowerCase(); const cat = $('httpRefCat')?.value || 'all'; const matches = HTTP_REF_ITEMS.filter(([c, code, title, desc]) => (cat === 'all' || c === cat) && (!q || `${c} ${code} ${title} ${desc}`.toLowerCase().includes(q))); list.replaceChildren(); matches.forEach(([c, code, title, desc]) => { const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--border);border-radius:10px'; const info = document.createElement('div'); info.style.cssText = 'display:grid;gap:2px;min-width:0'; const head = document.createElement('div'); head.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap'; const codeEl = document.createElement('strong'); codeEl.textContent = code; const titleEl = document.createElement('span'); titleEl.textContent = title; const badge = document.createElement('span'); badge.className = 'pane-hint'; badge.textContent = c === 'headers' ? 'Header' : c; head.append(codeEl, titleEl, badge); const descEl = document.createElement('div'); descEl.className = 'muted'; descEl.textContent = desc; info.append(head, descEl); const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn ghost-btn'; btn.textContent = 'Copy'; btn.addEventListener('click', () => copyText(`${code} ${title}`)); row.append(info, btn); list.append(row); }); if (!matches.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No matching HTTP status codes or headers.'; list.append(empty); } if ($('httpRefCount')) $('httpRefCount').textContent = `${matches.length} items`; }
  if ($('httpRefQuery')) $('httpRefQuery').addEventListener('input', renderHttpRef); if ($('httpRefCat')) $('httpRefCat').addEventListener('change', renderHttpRef); on('httpRefClear', () => { set('httpRefQuery', ''); set('httpRefCat', 'all'); renderHttpRef(); }); renderHttpRef();
  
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
  const RES_TABS = ['body', 'headers', 'preview', 'cookies', 'tests', 'console'];
  const resWrap = { body: 'apiResBodyWrap', headers: 'apiResHeadersWrap', preview: 'apiResPreviewWrap', cookies: 'apiResCookiesWrap', tests: 'apiResTestsWrap', console: 'apiResConsoleWrap' };
  function showResTab(name) {
    $$('.api-tab[data-res-tab]').forEach(t => t.classList.toggle('active', t.dataset.resTab === name));
    RES_TABS.forEach(n => { const el = $(resWrap[n]); if (el) el.hidden = n !== name; });
  }
  $$('.api-tab[data-res-tab]').forEach(tab => tab.addEventListener('click', () => showResTab(tab.dataset.resTab)));
  const SIDE_TITLES = { history: 'History', collections: 'Collections', env: 'Environments', cookies: 'Cookies' };
  function showSideTab(name) {
    $$('.api-side-tab[data-side-tab]').forEach(t => t.classList.toggle('active', t.dataset.sideTab === name));
    Object.keys(SIDE_TITLES).forEach(n => { const el = $('apiSide-' + n); if (el) el.hidden = n !== name; });
    if ($('apiSideTitle')) $('apiSideTitle').textContent = SIDE_TITLES[name] || '';
    if (document.querySelector('.api-layout')?.classList.contains('side-collapsed')) setApiSideCollapsed(false);
  }
  $$('.api-side-tab[data-side-tab]').forEach(tab => tab.addEventListener('click', () => showSideTab(tab.dataset.sideTab)));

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
    const pre = $('count-pre'); if (pre) pre.textContent = $('apiPreScript')?.value.trim() ? '•' : '';
    const tst = $('count-tests'); if (tst) tst.textContent = $('apiTestScript')?.value.trim() ? '•' : '';
  }

  const apiParams = $('apiParams');
  const apiHeaders = $('apiHeaders');
  setKvRows(apiParams, [], [{key:'',value:'',enabled:true}]);
  setKvRows(apiHeaders, [], [{key:'Accept',value:'application/json',enabled:true}]);
  on('apiAddParam', () => { apiParams.appendChild(makeKvRow()); updateCounts(); });
  on('apiAddHeader', () => { apiHeaders.appendChild(makeKvRow()); updateCounts(); });

  // auth
  const authFields = $('apiAuthFields');
  function renderAuth() {
    const t = $('apiAuthType').value;
    authFields.innerHTML = '';
    if (t === 'inherit') authFields.innerHTML = `<div class="note">Uses the auth configured on the parent folder or collection. Edit it from the collection's ⚙ settings.</div>`;
    else if (t === 'bearer') authFields.innerHTML = `<input id="apiToken" class="field mono" placeholder="Bearer token or {{variable}}">`;
    else if (t === 'basic') authFields.innerHTML = `<input id="apiUser" class="field mono" placeholder="Username"><input id="apiPass" class="field mono" placeholder="Password" type="password">`;
    else if (t === 'apikey') authFields.innerHTML = `<input id="apiKeyName" class="field mono" placeholder="Key name (e.g. X-API-Key)"><input id="apiKeyValue" class="field mono" placeholder="Value"><select id="apiKeyIn" class="field"><option value="header">Add to header</option><option value="query">Add to query params</option></select>`;
    else if (t === 'oauth2') {
      authFields.innerHTML = `<input id="apiToken" class="field mono" placeholder="Access token or {{variable}}"><input id="apiOPrefix" class="field mono" placeholder="Header prefix" value="Bearer">
        <details class="menu" style="position:static"><summary class="link-btn">Get new access token…</summary>
        <div class="apikey-grid" style="margin-top:8px">
          <select id="apiOGrant" class="field"><option value="client_credentials">Client credentials</option><option value="password">Password</option></select>
          <input id="apiOTokenUrl" class="field mono" placeholder="Token URL (https://…/oauth/token)">
          <input id="apiOClientId" class="field mono" placeholder="Client ID"><input id="apiOClientSecret" class="field mono" type="password" placeholder="Client secret">
          <input id="apiOScope" class="field mono" placeholder="Scope (optional)">
          <input id="apiOUser" class="field mono" placeholder="Username (password grant)"><input id="apiOPass" class="field mono" type="password" placeholder="Password (password grant)">
          <div class="tool-actions" style="margin:0"><button class="btn" id="apiOFetch" type="button">Request token</button><span class="meta" id="apiOMeta"></span></div>
          <p class="muted small" style="margin:0">Authorization-code/PKCE flows are not supported. The token request goes through the active transport.</p>
        </div></details>`;
      $('apiOFetch').addEventListener('click', fetchOAuthToken);
    }
  }
  if ($('apiAuthType')) { $('apiAuthType').addEventListener('change', renderAuth); renderAuth(); }

  async function fetchOAuthToken() {
    const meta = $('apiOMeta');
    const g = (id) => $(id)?.value?.trim() || '';
    try {
      const vars = currentVars();
      const form = new URLSearchParams({ grant_type: g('apiOGrant') });
      if (g('apiOClientId')) form.set('client_id', g('apiOClientId'));
      if (g('apiOClientSecret')) form.set('client_secret', g('apiOClientSecret'));
      if (g('apiOScope')) form.set('scope', g('apiOScope'));
      if (g('apiOGrant') === 'password') { form.set('username', g('apiOUser')); form.set('password', $('apiOPass').value); }
      const resolved = buildResolvedRequest({ method: 'POST', url: g('apiOTokenUrl'), headers: [{ key: 'Accept', value: 'application/json', enabled: true }], bodyType: 'form', body: form.toString() }, { vars });
      if (meta) meta.textContent = 'Requesting…';
      apiLog.info('oauth token request', { grant: g('apiOGrant'), host: new URL(resolved.url).host });
      const nr = await getTransport(loadTransportSettings()).send(resolved, {});
      const j = JSON.parse(new TextDecoder().decode(nr.bodyBuf));
      if (!j.access_token) throw new Error(j.error_description || j.error || `No access_token (HTTP ${nr.status})`);
      $('apiToken').value = j.access_token;
      if (j.token_type && $('apiOPrefix')) $('apiOPrefix').value = j.token_type[0].toUpperCase() + j.token_type.slice(1);
      if (meta) meta.textContent = j.expires_in ? `Token received (expires in ${j.expires_in}s)` : 'Token received';
      syncTabFromUI();
    } catch (e) { apiLog.warn('oauth token failed', { error: errMsg(e) }); if (meta) meta.textContent = failureHint(e, loadTransportSettings().mode); }
  }

  // body type
  if ($('apiBodyType')) {
    $('apiBodyType').addEventListener('change', () => {
      const t = $('apiBodyType').value;
      $('apiBody').style.display = (t === 'none' || t === 'formdata' || t === 'binary') ? 'none' : '';
      $('apiBody').placeholder = t === 'graphql' ? 'query { viewer { id } }' : t === 'form' ? 'key=value&other=value' : '{"name":"value"}';
      $('apiFormDataWrap').hidden = t !== 'formdata';
      $('apiGqlWrap').hidden = t !== 'graphql';
      $('apiBinaryWrap').hidden = t !== 'binary';
    });
  }

  // multipart form rows (text or file)
  function makeFormRow(r = {}) {
    const row = document.createElement('div');
    row.className = 'form-row-editor';
    const isFile = r.type === 'file';
    row.innerHTML = `<input type="checkbox" ${r.enabled === false ? '' : 'checked'} title="Enable"><input class="field mono" placeholder="Key" value="${escapeAttr(r.key || '')}"><select class="field" data-role="ftype"><option value="text"${isFile ? '' : ' selected'}>Text</option><option value="file"${isFile ? ' selected' : ''}>File</option></select><span class="fv"></span><button class="btn ghost-btn icon-del" title="Remove">✕</button>`;
    const holder = row.querySelector('.fv');
    const paint = () => {
      const file = row.querySelector('[data-role="ftype"]').value === 'file';
      const prev = row._text ?? (r.value || '');
      holder.innerHTML = file ? `<input type="file" class="field">${r.value && r.type === 'file' ? `<div class="muted small">Previously: ${escapeAttr(r.value)}</div>` : ''}` : `<input class="field mono" placeholder="Value" value="${escapeAttr(prev)}">`;
    };
    paint();
    row.querySelector('[data-role="ftype"]').addEventListener('change', paint);
    row.querySelector('.icon-del').addEventListener('click', () => row.remove());
    return row;
  }
  function readFormRows(container) {
    return $$('.form-row-editor', container).map(r => {
      const type = r.querySelector('[data-role="ftype"]').value;
      const input = r.querySelector('.fv input');
      return { enabled: r.querySelector('input[type="checkbox"]').checked, key: r.querySelectorAll('input.field')[0].value, type, value: type === 'file' ? (input.files?.[0]?.name || '') : input.value, file: type === 'file' ? (input.files?.[0] || null) : null };
    });
  }
  function getFormState() { return readFormRows($('apiFormData')).map(({ file, ...rest }) => rest); }
  function setFormRows(rows) {
    const root = $('apiFormData'); root.innerHTML = '';
    (rows && rows.length ? rows : [{}]).forEach(r => root.appendChild(makeFormRow(r)));
  }
  setFormRows([]);
  on('apiAddFormData', () => $('apiFormData').appendChild(makeFormRow()));

  // environments
  const ENV_KEY = 'devstudio.api.envs';
  const HISTORY_KEY = 'devstudio.api.history';
  const COL_KEY = 'devstudio.api.collections';
  const TABS_KEY = 'devstudio.api.tabs';
  const ACTIVE_ENV_KEY = 'devstudio.api.activeEnv';
  function loadJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || ''); } catch { return fallback; } }
  function saveJson(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  // Normalizes a request to the stored shape (defaults for every field); values are stored as entered.
  const normalizeKvRows = (rows) => (rows || []).map(r => ({ ...r, value: r?.value || '' }));
  function normalizeRequestForStorage(req) {
    const r = JSON.parse(JSON.stringify(req || {}));
    r.headers = normalizeKvRows(r.headers);
    r.params = normalizeKvRows(r.params);
    r.formData = normalizeKvRows(r.formData);
    const auth = r.auth || {};
    const oa = auth.oauth || {};
    r.auth = {
      token: auth.token || '',
      user: auth.user || '',
      pass: auth.pass || '',
      keyName: auth.keyName || '',
      keyValue: auth.keyValue || '',
      keyIn: auth.keyIn || 'header',
      prefix: auth.prefix || '',
      oauth: { grant: oa.grant || '', tokenUrl: oa.tokenUrl || '', clientId: oa.clientId || '', clientSecret: oa.clientSecret || '', scope: oa.scope || '', user: oa.user || '', pass: oa.pass || '' },
    };
    return r;
  }
  const normalizeAuthOnly = (authType, auth) => normalizeRequestForStorage({ authType, auth }).auth;
  function normalizeItemsForStorage(items) { return (items || []).map(it => it && it.type === 'folder' ? { ...it, ...(it.auth ? { auth: normalizeAuthOnly(it.authType, it.auth) } : {}), items: normalizeItemsForStorage(it.items) } : normalizeRequestForStorage(it)); }
  function normalizeCollectionForStorage(c) { return { ...c, ...(c.auth ? { auth: normalizeAuthOnly(c.authType, c.auth) } : {}), items: normalizeItemsForStorage(c.items) }; }
  function getEnvs() { return loadJson(ENV_KEY, [{id:'default', name:'Default', vars:[]}]); }
  function setEnvs(v) { saveJson(ENV_KEY, v); }
  function activeEnvId() { return localStorage.getItem(ACTIVE_ENV_KEY) || (getEnvs()[0] || {}).id || 'default'; }
  function setActiveEnv(id) { localStorage.setItem(ACTIVE_ENV_KEY, id); renderEnvSelects(); }

  function renderEnvSelects() {
    const envs = getEnvs();
    const active = activeEnvId();
    const prevEditor = $('apiEnvSelect')?.value;
    ['apiEnvSelect','apiEnvActive'].forEach(id => {
      const sel = $(id); if (!sel) return;
      sel.innerHTML = '';
      envs.forEach(e => { const o = document.createElement('option'); o.value = e.id; o.textContent = e.name; o.selected = e.id === active; sel.appendChild(o); });
      if (id === 'apiEnvActive') {
        const o = document.createElement('option'); o.value = ''; o.textContent = 'No environment'; o.selected = !active;
        // keep simple: first is default
      }
    });
    const ed = $('apiEnvSelect');
    if (ed) { const o = document.createElement('option'); o.value = '__globals__'; o.textContent = 'Globals'; ed.appendChild(o); if (prevEditor === '__globals__') ed.value = '__globals__'; }
    const pill = $('apiStatusEnv'); if (pill) pill.textContent = `Env: ${(envs.find(e => e.id === active) || envs[0] || {}).name || 'none'}`;
    loadEnvEditor();
  }
  function loadEnvEditor() {
    const envs = getEnvs();
    const sel = $('apiEnvSelect');
    if (sel?.value === '__globals__') { setKvRows($('apiEnvVars'), getGlobals().map(v => ({key:v.key, value:v.value, enabled:v.enabled!==false})), []); return; }
    const env = envs.find(e => e.id === sel?.value) || envs[0];
    if (!env) return;
    setKvRows($('apiEnvVars'), (env.vars || []).map(v => ({key:v.key, value:v.value, enabled:v.enabled!==false})), []);
  }
  if ($('apiEnvSelect')) $('apiEnvSelect').addEventListener('change', loadEnvEditor);
  if ($('apiEnvActive')) $('apiEnvActive').addEventListener('change', e => setActiveEnv(e.target.value));
  on('apiEnvAdd', async () => {
    const name = await askText('New environment', 'Environment name'); if (!name) return;
    const envs = getEnvs(); const env = {id: 'env_' + Date.now(), name: name.trim(), vars: []};
    envs.push(env); setEnvs(envs); setActiveEnv(env.id); renderEnvSelects(); $('apiEnvSelect').value = env.id; loadEnvEditor();
  });
  on('apiEnvAddVar', () => $('apiEnvVars').appendChild(makeKvRow()));
  on('apiEnvSave', () => {
    const envs = getEnvs(); const id = $('apiEnvSelect').value;
    if (id === '__globals__') { setGlobals(getKvState($('apiEnvVars')).map(v => ({key:v.key.trim(), value:v.value, enabled:v.enabled})).filter(v => v.key)); toast('Globals saved'); return; }
    const env = envs.find(e => e.id === id); if (!env) return;
    env.vars = getKvState($('apiEnvVars')).map(v => ({key:v.key.trim(), value:v.value, enabled:v.enabled})).filter(v => v.key);
    setEnvs(envs); toast('Environment saved'); renderEnvSelects();
  });
  on('apiEnvDelete', () => {
    let envs = getEnvs(); if (envs.length <= 1) { toast('Cannot delete last environment', 'error'); return; }
    const id = $('apiEnvSelect').value;
    if (id === '__globals__') { toast('Globals cannot be deleted', 'error'); return; }
    envs = envs.filter(e => e.id !== id); setEnvs(envs); setActiveEnv(envs[0].id); renderEnvSelects();
  });

  // ---- variable scopes (globals < collection < environment < local) ----
  const GLOBALS_KEY = 'devstudio.api.globals';
  const COOKIES_KEY = 'devstudio.api.cookies';
  function getGlobals() { return loadJson(GLOBALS_KEY, []); }
  function setGlobals(v) { saveJson(GLOBALS_KEY, v); }
  const varsToObj = (list) => { const o = {}; (list || []).forEach(v => { if (v && v.key && v.enabled !== false) o[v.key] = v.value ?? ''; }); return o; };
  /** Merge a scope object (after scripts ran) back into a stored variable list: updates/adds keys, drops keys scripts unset. */
  const upsertVars = (list, obj) => {
    const out = [];
    for (const v of list || []) { if (!v.key || v.enabled === false || (v.key in obj)) out.push(v.key in obj && v.enabled !== false ? { ...v, value: String(obj[v.key]) } : { ...v }); }
    for (const [k, val] of Object.entries(obj)) if (!out.some(v => v.key === k)) out.push({ key: k, value: String(val), enabled: true });
    return out;
  };
  function activeEnv() { const envs = getEnvs(); return envs.find(e => e.id === activeEnvId()) || envs[0]; }
  /** Locate a saved request in the collection tree. Returns { col, chain:[folders...], node } or null. */
  function locateRef(ref) {
    if (!ref) return null;
    const col = getCollections().find(c => c.id === ref.colId);
    if (!col) return null;
    const walk = (items, chain) => { for (const it of items || []) { if (it.id === ref.itemId) return { chain, node: it }; if (it.type === 'folder') { const r = walk(it.items, [...chain, it]); if (r) return r; } } return null; };
    const hit = walk(col.items, []);
    return hit ? { col, ...hit } : { col, chain: [], node: null };
  }
  function contextForRef(ref) {
    const loc = locateRef(ref);
    if (!loc) return { col: null, authChain: [], scripts: [] };
    const nodes = [loc.col, ...loc.chain];
    const authChain = [...nodes].reverse().filter(n => n.authType && n.authType !== 'inherit').map(n => ({ authType: n.authType, auth: n.auth || {} }));
    const scripts = nodes.filter(n => n.scripts).map(n => ({ ...n.scripts, label: n.name }));
    return { col: loc.col, authChain, scripts };
  }
  function makeScopes(col) {
    return { globals: varsToObj(getGlobals()), collection: varsToObj(col?.vars), environment: varsToObj(activeEnv()?.vars), local: {} };
  }
  function currentVars() { const ctx = contextForRef(activeTabRef()); const sc = makeScopes(ctx.col); return mergeVars(sc.globals, sc.collection, sc.environment, sc.local); }
  /** Write script-modified variables back to storage. */
  function persistScopes(scopes, col) {
    const envs = getEnvs(); const env = envs.find(e => e.id === activeEnvId()) || envs[0];
    if (env) { env.vars = upsertVars(env.vars, scopes.environment); setEnvs(envs); }
    setGlobals(upsertVars(getGlobals(), scopes.globals));
    if (col) { const cols = getCollections(); const c = cols.find(x => x.id === col.id); if (c) { c.vars = upsertVars(c.vars, scopes.collection); setCollections(cols); } }
  }
  const cookieJar = createJar(loadJson(COOKIES_KEY, []));
  const saveJar = () => saveJson(COOKIES_KEY, cookieJar.toJSON());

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
      res.push({ ok, msg });
    }
    const scriptRes = (lastScriptTests || []).map(t => ({ ok: t.pass, msg: `${t.name}${t.error ? ` — ${t.error}` : ''}` }));
    const all = [...scriptRes, ...res];
    const allPass = all.filter(r => r.ok).length;
    const root = $('apiTestsResults');
    if (root) root.innerHTML = all.map(r => `<div class="${r.ok ? 'test-pass' : 'test-fail'}">${r.ok ? 'PASS' : 'FAIL'} — ${escapeAttr(r.msg)}</div>`).join('') || '<div class="muted small">No tests.</div>';
    const meta = $('apiTestsMeta');
    if (meta) meta.textContent = all.length ? `${allPass}/${all.length} passed` : 'No tests';
    const rc = $('count-restests'); if (rc) rc.textContent = all.length ? `(${allPass}/${all.length})` : '';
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

  let scriptsImported = false;
  function updateScriptBanner() {
    const b = $('apiScriptBanner'); if (!b) return;
    b.hidden = !(scriptsImported && !$('apiScriptsEnabled').checked);
  }
  function collectRequest() {
    const gv = (id) => $(id)?.value || '';
    return {
      name: get('apiReqName').trim(),
      method: $('apiMethod').value,
      url: get('apiUrl'),
      params: getKvState(apiParams),
      headers: getKvState(apiHeaders),
      bodyType: $('apiBodyType').value,
      body: get('apiBody'),
      gqlVars: get('apiGqlVars'),
      formData: getFormState(),
      authType: $('apiAuthType').value,
      auth: {
        token: gv('apiToken'), user: gv('apiUser'), pass: gv('apiPass'), keyName: gv('apiKeyName'), keyValue: gv('apiKeyValue'),
        keyIn: gv('apiKeyIn') || 'header', prefix: gv('apiOPrefix') || 'Bearer',
        oauth: { grant: gv('apiOGrant'), tokenUrl: gv('apiOTokenUrl'), clientId: gv('apiOClientId'), clientSecret: gv('apiOClientSecret'), scope: gv('apiOScope'), user: gv('apiOUser'), pass: gv('apiOPass') },
      },
      timeout: parseInt(get('apiTimeout') || '30000', 10) || 30000,
      followRedirects: $('apiFollowRedirects').checked,
      tests: readTestRows(),
      scripts: { pre: get('apiPreScript'), test: get('apiTestScript'), enabled: $('apiScriptsEnabled').checked, imported: scriptsImported },
    };
  }
  /** collectRequest + in-memory File objects (never persisted). */
  function collectRequestForSend() {
    const r = collectRequest();
    r.formData = readFormRows($('apiFormData'));
    r.binaryFile = $('apiBinaryFile')?.files?.[0] || null;
    return r;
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
    set('apiGqlVars', r.gqlVars || '');
    setFormRows(r.formData || []);
    if ($('apiBinaryFile')) $('apiBinaryFile').value = '';
    $('apiAuthType').value = r.authType || 'none';
    renderAuth();
    const a = r.auth || {}; const oa = a.oauth || {};
    const put = (id, v) => { const el = $(id); if (el && v !== undefined && v !== null && v !== '') el.value = v; };
    put('apiToken', a.token); put('apiUser', a.user); put('apiPass', a.pass); put('apiKeyName', a.keyName); put('apiKeyValue', a.keyValue); put('apiKeyIn', a.keyIn); put('apiOPrefix', a.prefix);
    put('apiOGrant', oa.grant); put('apiOTokenUrl', oa.tokenUrl); put('apiOClientId', oa.clientId); put('apiOClientSecret', oa.clientSecret); put('apiOScope', oa.scope); put('apiOUser', oa.user); put('apiOPass', oa.pass);
    set('apiTimeout', String(r.timeout || 30000));
    $('apiFollowRedirects').checked = r.followRedirects !== false;
    setTestRows(r.tests || []);
    const sc = r.scripts || {};
    set('apiPreScript', sc.pre || ''); set('apiTestScript', sc.test || '');
    scriptsImported = !!sc.imported;
    $('apiScriptsEnabled').checked = sc.imported ? sc.enabled === true : sc.enabled !== false;
    updateScriptBanner();
    updateCounts();
    updateVarHint();
  }
  $('apiScriptsEnabled')?.addEventListener('change', () => { updateScriptBanner(); syncTabFromUI(); });

  // history
  function getHistory() { return loadJson(HISTORY_KEY, []); }
  function addHistory(entry) {
    const list = getHistory();
    list.unshift({ ...entry, request: normalizeRequestForStorage(entry.request || {}) });
    saveJson(HISTORY_KEY, list.slice(0, 50));
    renderHistory();
  }
  function renderHistory() {
    const all = getHistory();
    const q = ($('apiHistSearch')?.value || '').trim().toLowerCase();
    const list = all.map((h, idx) => ({ h, idx })).filter(({ h }) => !q || `${h.method} ${h.url} ${h.status}`.toLowerCase().includes(q));
    const root = $('apiHistoryList');
    root.innerHTML = '';
    if (!all.length) { root.innerHTML = '<div class="muted small">No requests yet.</div>'; return; }
    if (!list.length) { root.innerHTML = '<div class="muted small">No matching history.</div>'; return; }
    list.forEach(({ h, idx }) => {
      const el = document.createElement('div');
      el.className = 'side-item';
      el.innerHTML = `<span class="method ${h.method.toLowerCase()}">${escapeAttr(h.method)}</span><div style="min-width:0;flex:1"><div class="url">${escapeAttr(h.url || '(no url)')}</div><div class="sub">${escapeAttr(h.status || '')} ${h.when ? new Date(h.when).toLocaleString() : ''}</div></div><button class="side-del" title="Remove">✕</button>`;
      el.addEventListener('click', (e) => { if (e.target.closest('.side-del')) return; loadRequest(h.request); });
      el.querySelector('.side-del').addEventListener('click', (e) => { e.stopPropagation(); const l = getHistory(); l.splice(idx,1); saveJson(HISTORY_KEY,l); renderHistory(); });
      root.appendChild(el);
    });
  }
  $('apiHistSearch')?.addEventListener('input', () => renderHistory());
  on('apiHistoryClear', () => { saveJson(HISTORY_KEY, []); renderHistory(); });

  // collections: tree of folders + requests. Rendering, dialogs, import and runner live in js/api-ui.js
  let apiUi = null;
  const askText = (title, label, value) => apiUi.askText(title, label, value);
  const askConfirm = (title, message, okLabel) => apiUi.askConfirm(title, message, okLabel);
  let idSeq = 0;
  const newId = (p) => `${p}_${Date.now().toString(36)}_${(idSeq++).toString(36)}${Math.random().toString(36).slice(2, 4)}`;
  function normalizeItems(items) {
    let changed = false;
    (items || []).forEach(it => { if (!it.id) { it.id = newId(it.type === 'folder' ? 'fld' : 'req'); changed = true; } if (it.type === 'folder') { it.items = it.items || []; if (normalizeItems(it.items)) changed = true; } });
    return changed;
  }
  function getCollections() {
    const cols = loadJson(COL_KEY, [{id:'col_default', name:'My Collection', items:[]}]);
    let changed = false;
    cols.forEach(c => { if (!c.id) { c.id = newId('col'); changed = true; } if (!c.items) c.items = []; if (normalizeItems(c.items)) changed = true; });
    if (changed) saveJson(COL_KEY, cols);
    return cols;
  }
  function setCollections(v) { saveJson(COL_KEY, v); }
  function renderCollections() { apiUi?.renderTree(); }
  function importDevStudioData(data) {
    if (Array.isArray(data.collections)) setCollections((data.collections || []).map(normalizeCollectionForStorage));
    if (Array.isArray(data.environments)) setEnvs(data.environments);
    if (Array.isArray(data.history)) saveJson(HISTORY_KEY, (data.history || []).slice(0,50).map(h => ({ ...h, request: normalizeRequestForStorage(h.request || {}) })));
    renderCollections(); renderHistory(); renderEnvSelects();
  }
  function exportDevStudioData() {
    return {
      collections: (getCollections() || []).map(normalizeCollectionForStorage),
      environments: getEnvs(),
      globals: getGlobals(),
      history: (getHistory() || []).map(h => ({ ...h, request: normalizeRequestForStorage(h.request || {}) })),
      exportedAt: new Date().toISOString(),
    };
  }
  /** Headless execution for the Collection Runner (shares the pipeline with Send). */
  async function runnerExecute(item, { scopes, row, signal }) {
    const transport = getTransport(loadTransportSettings());
    scopes.local = row ? { ...row } : {};
    const scripts = [...item.scripts];
    const out = await executeRequest(item.req, { scopes, transport, runScript, authChain: item.authChain, scripts, jar: cookieJar, signal, followRedirects: item.req.followRedirects !== false, sendRequest: makeScriptSender(transport, scopes, signal) });
    saveJar();
    return { status: out.nr.status, ms: out.nr.ms, tests: out.tests, error: out.scriptError || '', nextRequest: out.nextRequest, logs: out.logs, via: out.nr.via };
  }

  // send
  const hdr = (nr, name) => (nr.headers.find(([k]) => k.toLowerCase() === name) || [])[1] || '';
  /** pm.sendRequest host: accepts Postman-style specs ({url, method, header, body:{raw}}) and goes through the active transport. */
  function makeScriptSender(transport, scopes, signal) {
    return async (spec) => {
      const hs = Array.isArray(spec.header) ? spec.header : Object.entries(spec.header || {}).map(([key, value]) => ({ key, value }));
      const raw = spec.body?.raw;
      const resolved = buildResolvedRequest({ method: spec.method || 'GET', url: spec.url, headers: hs.map(h => ({ key: h.key, value: h.value, enabled: true })), bodyType: raw ? 'text' : 'none', body: raw || '' }, { vars: mergeVars(scopes.globals, scopes.collection, scopes.environment, scopes.local) });
      const nr = await transport.send(resolved, { signal });
      return { code: nr.status, status: nr.statusText, headers: nr.headers, body: new TextDecoder().decode(nr.bodyBuf), responseTime: nr.ms };
    };
  }

  // ---- unresolved {{variable}} hint under the URL bar ----
  function updateVarHint() {
    const el = $('apiVarHint'); if (!el) return;
    const un = new Set(); let vars = {};
    try { vars = currentVars(); } catch { /* storage unavailable */ }
    const texts = [get('apiUrl'), ...getKvState(apiParams).filter(r => r.enabled).flatMap(r => [r.key, r.value]), ...getKvState(apiHeaders).filter(r => r.enabled).flatMap(r => [r.key, r.value]), get('apiBody')];
    texts.forEach(t => resolveText(t || '', vars, un));
    el.hidden = !un.size;
    if (un.size) el.textContent = `Unresolved variable${un.size > 1 ? 's' : ''}: ${[...un].map(k => `{{${k}}}`).join(', ')} (define in Env or the collection)`;
  }
  ['apiUrl', 'apiBody'].forEach(id => $(id)?.addEventListener('input', updateVarHint));
  ['apiPanel-params', 'apiPanel-headers'].forEach(id => $(id)?.addEventListener('input', updateVarHint));
  $('apiEnvActive')?.addEventListener('change', updateVarHint);

  // ---- response Preview (HTML in a script-less, network-less sandboxed iframe; images via blob URL) ----
  let previewUrl = '';
  function renderPreview(contentType, bodyText, bodyBuf) {
    const box = $('apiResPreview'); if (!box) return;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
    box.innerHTML = '';
    const ct = (contentType || '').toLowerCase();
    if (ct.includes('text/html') && bodyText) {
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', ''); f.referrerPolicy = 'no-referrer'; f.title = 'Response preview';
      f.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'">${bodyText}`;
      box.appendChild(f);
    } else if (/^image\/(png|jpe?g|gif|webp|bmp|x-icon)/.test(ct) && bodyBuf?.byteLength) {
      previewUrl = URL.createObjectURL(new Blob([bodyBuf], { type: ct.split(';')[0] }));
      const img = document.createElement('img'); img.src = previewUrl; img.alt = 'Response image'; box.appendChild(img);
    } else box.innerHTML = '<span class="muted small">No preview for this content type (HTML and common images are supported).</span>';
  }

  // ---- fix bar: offered when Direct fails with the opaque browser error ----
  function showFixBar(show, msg) { const b = $('apiFixBar'); if (!b) return; b.hidden = !show; if (show) $('apiFixMsg').textContent = msg; }
  $('apiFixAgent')?.addEventListener('click', async () => {
    const s = loadTransportSettings();
    $('apiFixMsg').textContent = 'Looking for a local agent…';
    const found = await detectAgent(s.agentUrl);
    saveTransportSettings({ ...s, mode: 'agent' });
    apiUi?.refreshTransport();
    $$('.api-tab[data-api-tab]').find(t => t.dataset.apiTab === 'settings')?.click();
    if (found === 'absent') { $('apiFixMsg').textContent = 'No agent found at ' + s.agentUrl + '. Download the agent script under Settings → Transport and run `node dev-studio-agent.mjs` (or `npm run agent` from the repo), then paste its token there and Send again.'; apiLog.info('agent not found'); }
    else { $('apiFixMsg').textContent = 'Agent found. Paste its token in Settings → Transport, then Send again.'; $('apiAgentToken')?.focus(); apiLog.info('agent detected', { state: found }); }
  });

  let lastScriptTests = [];
  function renderConsole(logs) {
    const el = $('apiConsole'); if (!el) return;
    el.textContent = logs.length ? logs.map(l => `[${l.level}] ${l.source ? l.source + ': ' : ''}${l.text}`).join('\n') : 'No console output.';
    const c = $('count-console'); if (c) c.textContent = logs.length ? `(${logs.length})` : '';
  }
  function renderResCookies(setCookies) {
    const el = $('apiResCookies'); if (el) el.textContent = setCookies?.length ? setCookies.join('\n') : 'No cookies in this response (or they are hidden by the browser on the Direct transport).';
  }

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
    showFixBar(false);

    let controller = null;
    let timer = null;
    let timedOut = false;
    const settings = loadTransportSettings();
    try {
      const reqModel = collectRequestForSend();
      const ctx = contextForRef(activeTabRef());
      const scopes = makeScopes(ctx.col);
      const scripts = [...ctx.scripts];
      if (reqModel.scripts && reqModel.scripts.enabled && (reqModel.scripts.pre || reqModel.scripts.test)) scripts.push({ ...reqModel.scripts, label: reqModel.name || 'request' });
      const timeout = Math.max(0, parseInt(get('apiTimeout') || '30000', 10) || 30000);
      controller = new AbortController();
      activeController = controller;
      timer = timeout > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeout) : null;
      const transport = getTransport(settings);
      apiLog.info('send', { via: transport.id, method: reqModel.method, scripts: scripts.length, tab: requestTabId });
      const out = await executeRequest(reqModel, {
        scopes, transport, runScript, authChain: ctx.authChain, scripts, jar: cookieJar, signal: controller.signal,
        followRedirects: $('apiFollowRedirects').checked, sendRequest: makeScriptSender(transport, scopes, controller.signal),
      });
      if (!isCurrentApiRequest(requestToken, requestTabId)) return;
      persistScopes(scopes, ctx.col); saveJar(); apiUi?.renderCookies();
      const { nr, resolved } = out;
      const { method, url } = resolved;
      const ms = nr.ms;
      const contentType = hdr(nr, 'content-type');
      const bodyBuf = nr.bodyBuf;
      const bytes = bodyBuf.byteLength;
      let headersText = nr.headers.map(([k, v]) => `${k}: ${v}`).join('\n');
      const headersRestricted = !headersText && nr.opaque;
      if (!headersText) headersText = headersRestricted ? '(headers unavailable — CORS-limited/opaque response)' : '(no headers)';

      const isHead = method === 'HEAD';
      const noBody = isHead || nr.status === 204 || nr.status === 205 || bytes === 0;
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
      apiLastStatus = nr.status;
      apiLastTimeMs = ms;
      apiLastContentType = contentType;
      apiLastBodyBytes = bytes;
      apiLastView = isJson ? 'pretty' : 'raw';
      apiBodyPreviewLimit = API_BODY_PREVIEW_CHARS;

      if (noBody) {
        apiLastBodyNote = isHead ? 'No body (HEAD request).' : (nr.status === 204 || nr.status === 205 ? `No body (HTTP ${nr.status}).` : 'Empty response body.');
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
      outHeaders.textContent = headersText;
      renderResCookies(nr.setCookies);
      renderPreview(contentType, bodyText, bodyBuf);
      showFixBar(false);
      lastScriptTests = out.tests || [];
      renderConsole(out.logs || []);
      const ok = nr.status >= 200 && nr.status < 300;
      const statusText = `${nr.status} ${nr.statusText || ''}`.trim();
      setApiStatusHint(statusText || `HTTP ${nr.status}`, ok ? 'ok' : 'error');
      const pills = [
        { cls: ok ? 'ok' : 'err', text: statusText },
        { text: `${ms} ms` },
        { text: fmtBytes(bytes) },
      ];
      if (contentType) pills.push({ text: contentType });
      pills.push({ text: `via ${nr.via}` });
      if (nr.redirected) pills.push({ text: 'redirected' });
      if (noBody) pills.push({ text: isHead ? 'HEAD/no body' : 'No body' });
      if (binary) pills.push({ cls: 'warn', text: 'Binary/unsupported' });
      if (headersRestricted) pills.push({ cls: 'warn', text: 'CORS-limited headers' });
      if (resolved.warnings.length) pills.push({ cls: 'warn', text: resolved.warnings[0].slice(0, 70) });
      const forbidden = settings.mode === 'direct' ? forbiddenHeadersIn(resolved.headers) : [];
      if (forbidden.length) pills.push({ cls: 'warn', text: `Browser ignores: ${forbidden.join(', ')}` });
      if (out.scriptError) pills.push({ cls: 'err', text: `Script error: ${out.scriptError.slice(0, 80)}` });
      setApiResMeta(pills);
      addHistory({ method, url, status: nr.status, when: Date.now(), request: reqSnapshot });
      if (!ok) setStatus(`HTTP ${nr.status}`, 'error'); else setStatus(`HTTP ${nr.status} (${ms} ms)`, 'ok');
      runApiTests();
    } catch (e) {
      if (!isCurrentApiRequest(requestToken, requestTabId)) return;
      const aborted = e?.name === 'AbortError';
      const canceled = aborted && !!activeCancelReason;
      const timeoutHit = aborted && timedOut && !canceled;
      const raw = e?.message ? e.message : String(e);
      const invalid = /Enter a URL|Invalid URL|^Invalid request/i.test(raw);
      const label = canceled ? 'Canceled' : timeoutHit ? 'Timeout' : invalid ? 'Invalid request' : 'Network / CORS error';
      const msg = canceled ? activeCancelReason : timeoutHit ? 'Request timed out' : failureHint(e, settings.mode);
      apiLog.warn('send failed', { label, via: settings.mode, error: raw });
      showFixBar(!canceled && !timeoutHit && settings.mode === 'direct' && isOpaqueNetworkError(e), 'The server may be down, or the browser blocked the request (CORS). The browser cannot tell which.');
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
    const ctx = contextForRef(activeTabRef());
    const sc = makeScopes(ctx.col);
    let r;
    try { r = buildResolvedRequest(collectRequestForSend(), { vars: mergeVars(sc.globals, sc.collection, sc.environment, sc.local), authChain: ctx.authChain }); }
    catch { r = buildResolvedRequest({ ...collectRequest(), url: 'https://api.example.com' }, {}); }
    return r;
  }

  function generateCode(lang) {
    const r = buildCurrentRequestResolved();
    const { method, url, headers, body } = r;
    const escS = (v) => String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    if (lang === 'fetch') {
      if (r.bodyKind === 'multipart') {
        const fields = r.formParts.map(p => p.type === 'file' ? `form.append('${escS(p.key)}', fileInput.files[0]); // ${p.value || 'select a file'}` : `form.append('${escS(p.key)}', '${escS(p.value)}');`).join('\n');
        return `const form = new FormData();\n${fields}\n\nconst res = await fetch('${escS(url)}', { method: '${method}', headers: ${JSON.stringify(headers, null, 2)}, body: form });\nconsole.log(res.status, await res.text());`;
      }
      const opt = { method, headers };
      if (body) opt.body = body;
      return `const res = await fetch('${escS(url)}', ${JSON.stringify(opt, null, 2)});\nconst data = await res.text();\nconsole.log(res.status, data);`;
    }
    if (lang === 'python') {
      const hdr = JSON.stringify(headers, null, 2);
      if (r.bodyKind === 'multipart') {
        const data = JSON.stringify(Object.fromEntries(r.formParts.filter(p => p.type !== 'file').map(p => [p.key, p.value])), null, 2);
        const files = r.formParts.filter(p => p.type === 'file').map(p => `    ${JSON.stringify(p.key)}: open(${JSON.stringify(p.value || 'file.bin')}, 'rb'),`).join('\n');
        return `import requests\n\nres = requests.request(\n    ${JSON.stringify(method)},\n    ${JSON.stringify(url)},\n    headers=${hdr},\n    data=${data},\n    files={\n${files}\n    },\n    timeout=30,\n)\nprint(res.status_code)\nprint(res.text)`;
      }
      const bodyArg = body ? `,\n    data=${JSON.stringify(body)}` : '';
      return `import requests\n\nres = requests.request(\n    ${JSON.stringify(method)},\n    ${JSON.stringify(url)},\n    headers=${hdr}${bodyArg},\n    timeout=30,\n)\nprint(res.status_code)\nprint(res.text)`;
    }
    return toCurl({ method, url, headers, body, formParts: r.bodyKind === 'multipart' ? r.formParts : null });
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
    const r = normalizeRequestForStorage(req || collectRequest());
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
      const el = document.createElement('div');
      el.className = 'req-tab' + (t.id === activeTabId ? ' active' : '');
      el.setAttribute('role', 'tab'); el.tabIndex = 0;
      el.innerHTML = `<span class="name">${escapeAttr(t.name || t.req?.method || 'Request')}</span><button type="button" class="close" title="Close" aria-label="Close tab">×</button>`;
      const activate = () => {
        saveActiveTab();
        if (activeTabId !== t.id) {
          cancelActiveRequest('Canceled — switched tab');
          activeTabId = t.id;
          localStorage.setItem('devstudio.api.activeTab', activeTabId);
          clearApiResponseState();
        }
        loadRequest(t.req);
        renderReqTabs();
      };
      const closeTab = () => {
        let list = getTabs();
        apiLog.debug('close request tab', { tabId: t.id, open: list.length, wasActive: activeTabId === t.id });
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
      };
      el.querySelector('.close').addEventListener('click', (e) => { e.stopPropagation(); closeTab(); });
      el.addEventListener('click', activate);
      el.addEventListener('keydown', (e) => {
        if (e.target !== el) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
        else if (e.key === 'Delete') { e.preventDefault(); closeTab(); }
      });
      root.appendChild(el);
    });
  }
  function saveActiveTab() {
    const tabs = getTabs();
    const t = tabs.find(x => x.id === activeTabId);
    if (!t) return;
    t.req = normalizeRequestForStorage(collectRequest());
    t.name = t.req.name || `${t.req.method} ${t.req.url || 'Request'}`.slice(0, 28);
    setTabs(tabs);
  }
  function syncTabFromUI() { saveActiveTab(); renderReqTabs(); }
  function activeTabRef() { return getTabs().find(t => t.id === activeTabId)?.ref || null; }
  function setActiveTabRef(ref) { const tabs = getTabs(); const t = tabs.find(x => x.id === activeTabId); if (t) { t.ref = ref; setTabs(tabs); } }
  /** Open a request in a tab (reusing the tab already bound to the same saved item, if any). */
  function openRequestInTab(req, ref) {
    cancelActiveRequest('Canceled — switched tab');
    saveActiveTab();
    const tabs = getTabs();
    let tab = ref && tabs.find(t => t.ref && t.ref.itemId === ref.itemId);
    if (!tab) { tab = newTabData(JSON.parse(JSON.stringify(req))); if (ref) tab.ref = ref; tabs.push(tab); setTabs(tabs); }
    activeTabId = tab.id; localStorage.setItem('devstudio.api.activeTab', activeTabId);
    clearApiResponseState(); loadRequest(tab.req); renderReqTabs();
  }
  on('apiNewTab', () => { cancelActiveRequest('Canceled — new tab'); saveActiveTab(); const tabs = getTabs(); const t = newTabData({method:'GET',url:'',params:[{key:'',value:'',enabled:true}],headers:[{key:'Accept',value:'application/json',enabled:true}],bodyType:'json',body:'',formData:[],authType:'none',auth:{},timeout:30000,name:''}); tabs.push(t); setTabs(tabs); activeTabId = t.id; localStorage.setItem('devstudio.api.activeTab', activeTabId); clearApiResponseState(); loadRequest(t.req); renderReqTabs(); });
  on('apiDupReq', () => { cancelActiveRequest('Canceled — duplicated tab'); saveActiveTab(); const tabs = getTabs(); const cur = tabs.find(x=>x.id===activeTabId); const t = newTabData(JSON.parse(JSON.stringify(cur?.req || collectRequest()))); t.name = (t.req.name || 'Request') + ' copy'; tabs.push(t); setTabs(tabs); activeTabId=t.id; localStorage.setItem('devstudio.api.activeTab', activeTabId); clearApiResponseState(); loadRequest(t.req); renderReqTabs(); });

  // save active tab when key fields change
  ['apiReqName','apiUrl','apiMethod','apiBody','apiBodyType','apiAuthType','apiTimeout','apiPreScript','apiTestScript','apiGqlVars','apiFollowRedirects'].forEach(id => {
    const el = $(id); if (!el) return;
    el.addEventListener('change', syncTabFromUI);
    el.addEventListener('input', () => { clearTimeout(el._tabTimer); el._tabTimer = setTimeout(syncTabFromUI, 400); });
  });


  // headers/params/auth/form rows are created dynamically: delegate so edits persist into the active tab
  ['apiPanel-params', 'apiPanel-headers', 'apiPanel-auth'].forEach(id => {
    const el = $(id); if (!el) return;
    el.addEventListener('input', () => { clearTimeout(el._tabTimer); el._tabTimer = setTimeout(syncTabFromUI, 400); });
    el.addEventListener('change', () => { clearTimeout(el._tabTimer); el._tabTimer = setTimeout(syncTabFromUI, 100); });
  });

  on('apiClearSecrets', async () => {
    if (!(await askConfirm('Clear API data', 'Clear saved API history, collections, request tabs, globals, cookies and environment variables from this browser?', 'Clear'))) return;
    saveJson(GLOBALS_KEY, []); saveJson(COOKIES_KEY, []); cookieJar.clear();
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

  // initialize tabs
  ensureTabs();
  const _active = getTabs().find(t => t.id === activeTabId);
  if (_active?.req) loadRequest(_active.req);
  renderReqTabs();

  apiUi = initApiUi({
    $, $$, escapeAttr, toast, setStatus, errMsg, newId, log: createLogger('api-ui'),
    getCollections, setCollections, getEnvs, setEnvs, getGlobals, setGlobals,
    collectRequest, loadRequest, syncTabFromUI, openRequestInTab, activeTabRef, setActiveTabRef, getTabs,
    activeEnvId, setActiveEnv, renderEnvSelects, renderHistory, normalizeCollectionForStorage, normalizeRequestForStorage,
    importDevStudioData, exportDevStudioData, getJar: () => cookieJar, saveJar,
    makeScopes, persistScopes, runnerExecute, showSideTab, showReqTab: (name) => { $('apiPanel-settings') && $$('.api-tab[data-api-tab]').find(t => t.dataset.apiTab === name)?.click(); },
  });

  renderEnvSelects();
  renderHistory();
  renderCollections();
  apiUi.renderCookies();
  initClipUi({ $, $$, toast, copyText });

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
