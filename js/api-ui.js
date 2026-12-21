// API client UI that sits on top of the pure modules: modal helpers, collection tree (folders, drag-and-drop),
// save/settings dialogs, import dialog (+ cURL paste detection), Collection Runner, transport settings, cookie jar, splitter.
import { importText } from './import.js';
import { isCurlCommand, parseCurl } from './curl.js';
import { exportPostmanCollection, exportPostmanEnvironment } from './postman.js';
import { flatten, runCollection, parseDataFile } from './runner.js';
import { loadTransportSettings, saveTransportSettings, agentTransport, extensionTransport } from './transport.js';

const COLLAPSED_KEY = 'devstudio.api.collapsed';
const SPLIT_KEY = 'devstudio.api.split';

export function initApiUi(h) {
  const { $, $$, escapeAttr: esc, toast, log } = h;
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || ''); } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
  const download = (name, text, type = 'application/json') => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };

  // ---------------------------------------------------------------- modal
  const modal = $('modal'); const titleEl = $('modalTitle'); const bodyEl = $('modalBody'); const footEl = $('modalFoot');
  let current = null;
  function closeModal(result) {
    if (!current) return;
    const c = current; current = null;
    modal.hidden = true; bodyEl.innerHTML = ''; footEl.innerHTML = '';
    modal.querySelector('.modal').classList.remove('wide');
    if (c.onClose) c.onClose(result);
    if (c.returnFocus?.focus) c.returnFocus.focus();
  }
  function openModal({ title, body, actions = [], wide = false, onClose }) {
    if (current) closeModal();
    titleEl.textContent = title;
    bodyEl.innerHTML = '';
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
    footEl.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.className = `btn${a.primary ? ' primary' : ''}${a.danger ? ' danger-hover' : ''}`; b.textContent = a.label; b.id = a.id || '';
      b.addEventListener('click', () => a.onClick(b));
      footEl.appendChild(b);
    }
    modal.querySelector('.modal').classList.toggle('wide', !!wide);
    current = { onClose, returnFocus: document.activeElement };
    modal.hidden = false;
    (bodyEl.querySelector('input:not([type=checkbox]):not([type=file]), textarea, select') || footEl.querySelector('.primary'))?.focus();
    return { body: bodyEl, foot: footEl, close: closeModal };
  }
  $('modalClose').addEventListener('click', () => closeModal(null));
  modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(null); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) { e.preventDefault(); closeModal(null); } });

  function askText(title, label, value = '') {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; closeModal(v); };
      const m = openModal({ title, body: `<label class="stack">${esc(label)}<input class="field" id="askInput" value="${esc(value)}"></label>`, onClose: (v) => resolve(v ?? null),
        actions: [{ label: 'Cancel', onClick: () => finish(null) }, { label: 'OK', primary: true, onClick: () => finish($('askInput').value.trim() || null) }] });
      m.body.querySelector('#askInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') finish($('askInput').value.trim() || null); });
      m.body.querySelector('#askInput').select();
    });
  }
  function askConfirm(title, message, okLabel = 'OK') {
    return new Promise((resolve) => {
      openModal({ title, body: `<p style="margin:0">${esc(message)}</p>`, onClose: (v) => resolve(v === true),
        actions: [{ label: 'Cancel', onClick: () => closeModal(false) }, { label: okLabel, primary: true, onClick: () => closeModal(true) }] });
    });
  }

  // ---------------------------------------------------------------- tree helpers
  const walkItems = (items, fn, parent = null) => { for (const it of items || []) { fn(it, parent); if (it.type === 'folder') walkItems(it.items, fn, it); } };
  const findNode = (col, id) => { let hit = null; walkItems(col.items, (it, parent) => { if (it.id === id) hit = { node: it, parent }; }); return hit; };
  const containerOf = (col, parent) => (parent ? parent.items : col.items);
  const isDescendant = (folder, id) => { let r = false; walkItems(folder.items, (it) => { if (it.id === id) r = true; }); return r; };
  const folderOptions = (col) => { const out = [{ id: '', label: '(collection root)' }]; const rec = (items, prefix) => items.forEach((it) => { if (it.type === 'folder') { out.push({ id: it.id, label: `${prefix}${it.name}` }); rec(it.items || [], `${prefix}${it.name} / `); } }); rec(col.items || [], ''); return out; };
  const countReq = (items) => { let n = 0; walkItems(items, (it) => { if (it.type !== 'folder') n++; }); return n; };
  const mutate = (fn) => { const cols = h.getCollections(); fn(cols); h.setCollections(cols); renderTree(); };

  // ---------------------------------------------------------------- tree
  let collapsed = new Set(lsGet(COLLAPSED_KEY, []));
  let filter = '';
  const saveCollapsed = () => lsSet(COLLAPSED_KEY, [...collapsed]);
  let dragPayload = null;

  function matchesFilter(it) { if (!filter) return true; const q = filter.toLowerCase(); return (it.name || '').toLowerCase().includes(q) || (it.url || '').toLowerCase().includes(q); }
  function branchMatches(it) { if (it.type !== 'folder') return matchesFilter(it); return matchesFilter(it) || (it.items || []).some(branchMatches); }

  function btn(label, title, act, cls = '') { return `<button class="tn-btn ${cls}" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}">${label}</button>`; }

  function renderTree() {
    const root = $('apiCollectionsList'); if (!root) return;
    const cols = h.getCollections();
    const activeRef = h.activeTabRef();
    root.innerHTML = '';
    cols.forEach((col) => {
      if (filter && !(col.items || []).some(branchMatches) && !(col.name || '').toLowerCase().includes(filter.toLowerCase())) return;
      const open = filter ? true : !collapsed.has(col.id);
      const wrap = document.createElement('div');
      const head = document.createElement('div');
      head.className = 'tree-node'; head.dataset.id = col.id; head.dataset.kind = 'col'; head.style.fontWeight = '650';
      head.innerHTML = `<span class="twisty">${open ? '▾' : '▸'}</span><span class="tn-name">${esc(col.name)}</span><span class="muted small">${countReq(col.items)}</span><span class="tn-actions">${btn('▶', 'Run collection', 'run')}${btn('＋', 'New folder', 'addfolder')}${btn('⚙', 'Collection settings (auth, variables, scripts)', 'settings')}${btn('⤓', 'Export as Postman v2.1', 'export')}${btn('✎', 'Rename', 'rename')}${btn('✕', 'Delete collection', 'delete', 'danger')}</span>`;
      head.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) { if (collapsed.has(col.id)) collapsed.delete(col.id); else collapsed.add(col.id); saveCollapsed(); renderTree(); return; }
        e.stopPropagation();
        if (act === 'run') openRunner(col.id);
        else if (act === 'addfolder') { const n = await askText('New folder', 'Folder name'); if (n) mutate((c) => { c.find((x) => x.id === col.id).items.push({ type: 'folder', id: h.newId('fld'), name: n, items: [] }); }); }
        else if (act === 'settings') openNodeSettings(col.id, null);
        else if (act === 'export') { download(`${col.name.replace(/[^\w.-]+/g, '_')}.postman_collection.json`, JSON.stringify(exportPostmanCollection(col), null, 2)); toast('Exported Postman v2.1 collection'); }
        else if (act === 'rename') { const n = await askText('Rename collection', 'Name', col.name); if (n) mutate((c) => { c.find((x) => x.id === col.id).name = n; }); }
        else if (act === 'delete') { if (await askConfirm('Delete collection', `Delete "${col.name}" and everything in it?`, 'Delete')) mutate((c) => { c.splice(c.findIndex((x) => x.id === col.id), 1); }); }
      });
      attachDrop(head, col.id, null, 'col');
      wrap.appendChild(head);
      if (open) wrap.appendChild(renderItems(col, col.items || [], activeRef));
      root.appendChild(wrap);
    });
    if (!root.children.length) root.innerHTML = `<div class="muted small">${filter ? 'No matching requests.' : 'No collections. Create one or import cURL / Postman / OpenAPI.'}</div>`;
  }

  function renderItems(col, items, activeRef) {
    const box = document.createElement('div'); box.className = 'tree-children';
    items.filter(branchMatches).forEach((it) => {
      const row = document.createElement('div');
      row.className = 'tree-node'; row.draggable = true; row.dataset.id = it.id;
      if (it.type === 'folder') {
        const open = filter ? true : !collapsed.has(it.id);
        row.dataset.kind = 'folder';
        row.innerHTML = `<span class="twisty">${open ? '▾' : '▸'}</span><span class="tn-name">📁 ${esc(it.name)}</span><span class="tn-actions">${btn('▶', 'Run folder', 'run')}${btn('＋', 'New subfolder', 'addfolder')}${btn('⚙', 'Folder settings', 'settings')}${btn('✎', 'Rename', 'rename')}${btn('✕', 'Delete folder', 'delete', 'danger')}</span>`;
        row.addEventListener('click', async (e) => {
          const act = e.target.closest('[data-act]')?.dataset.act;
          if (!act) { if (collapsed.has(it.id)) collapsed.delete(it.id); else collapsed.add(it.id); saveCollapsed(); renderTree(); return; }
          e.stopPropagation();
          if (act === 'run') openRunner(col.id, it.id);
          else if (act === 'addfolder') { const n = await askText('New subfolder', 'Folder name'); if (n) mutate((c) => { findNode(c.find((x) => x.id === col.id), it.id).node.items.push({ type: 'folder', id: h.newId('fld'), name: n, items: [] }); }); }
          else if (act === 'settings') openNodeSettings(col.id, it.id);
          else if (act === 'rename') { const n = await askText('Rename folder', 'Name', it.name); if (n) mutate((c) => { findNode(c.find((x) => x.id === col.id), it.id).node.name = n; }); }
          else if (act === 'delete') { if (await askConfirm('Delete folder', `Delete "${it.name}" and its ${countReq(it.items)} request(s)?`, 'Delete')) mutate((c) => { const col2 = c.find((x) => x.id === col.id); const f = findNode(col2, it.id); const arr = containerOf(col2, f.parent); arr.splice(arr.findIndex((x) => x.id === it.id), 1); }); }
        });
        attachDrop(row, col.id, it.id, 'folder');
        const wrap = document.createElement('div'); wrap.appendChild(row);
        if (open) wrap.appendChild(renderItems(col, it.items || [], activeRef));
        box.appendChild(wrap);
      } else {
        row.dataset.kind = 'req';
        if (activeRef && activeRef.itemId === it.id) row.classList.add('active-req');
        const pending = it.scripts?.imported && it.scripts.enabled !== true;
        row.innerHTML = `<span class="twisty"></span><span class="method ${String(it.method || 'GET').toLowerCase()}">${esc(it.method || 'GET')}</span><span class="tn-name" title="${esc(it.url || '')}">${esc(it.name || it.url || 'Untitled')}</span>${pending ? '<span class="script-badge" title="Imported scripts are disabled">scripts off</span>' : ''}<span class="tn-actions">${btn('⧉', 'Duplicate', 'dup')}${btn('✎', 'Rename', 'rename')}${btn('✕', 'Delete', 'delete', 'danger')}</span>`;
        row.addEventListener('click', async (e) => {
          const act = e.target.closest('[data-act]')?.dataset.act;
          if (!act) { h.openRequestInTab(it, { colId: col.id, itemId: it.id }); renderTree(); return; }
          e.stopPropagation();
          if (act === 'dup') mutate((c) => { const col2 = c.find((x) => x.id === col.id); const f = findNode(col2, it.id); const arr = containerOf(col2, f.parent); const copy = JSON.parse(JSON.stringify(it)); copy.id = h.newId('req'); copy.name = `${it.name || 'Request'} copy`; arr.splice(arr.findIndex((x) => x.id === it.id) + 1, 0, copy); });
          else if (act === 'rename') { const n = await askText('Rename request', 'Name', it.name); if (n) mutate((c) => { findNode(c.find((x) => x.id === col.id), it.id).node.name = n; }); }
          else if (act === 'delete') mutate((c) => { const col2 = c.find((x) => x.id === col.id); const f = findNode(col2, it.id); const arr = containerOf(col2, f.parent); arr.splice(arr.findIndex((x) => x.id === it.id), 1); });
        });
        attachDrop(row, col.id, it.id, 'req');
        box.appendChild(row);
      }
      row.addEventListener('dragstart', (e) => { dragPayload = { colId: col.id, itemId: it.id }; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', it.id); } catch { /* ignore */ } });
      row.addEventListener('dragend', () => { dragPayload = null; row.classList.remove('dragging'); $$('.drop-target').forEach((x) => x.classList.remove('drop-target')); });
    });
    return box;
  }

  function attachDrop(el, colId, targetId, kind) {
    el.addEventListener('dragover', (e) => { if (!dragPayload || dragPayload.colId !== colId || dragPayload.itemId === targetId) return; e.preventDefault(); el.classList.add('drop-target'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('drop-target');
      const p = dragPayload; dragPayload = null;
      if (!p || p.colId !== colId || p.itemId === targetId) return;
      mutate((cols) => {
        const col = cols.find((c) => c.id === colId); const src = findNode(col, p.itemId); if (!src) return;
        if (src.node.type === 'folder' && (src.node.id === targetId || isDescendant(src.node, targetId))) { toast('Cannot move a folder into itself', 'error'); return; }
        const from = containerOf(col, src.parent); from.splice(from.findIndex((x) => x.id === p.itemId), 1);
        if (kind === 'col') col.items.push(src.node);
        else if (kind === 'folder') findNode(col, targetId).node.items.push(src.node);
        else { const t = findNode(col, targetId); const to = containerOf(col, t.parent); to.splice(to.findIndex((x) => x.id === targetId), 0, src.node); }
      });
    });
  }

  $('apiColSearch')?.addEventListener('input', (e) => { filter = e.target.value.trim(); renderTree(); });
  $('apiNewCollection')?.addEventListener('click', async () => { const n = await askText('New collection', 'Collection name'); if (n) mutate((c) => { c.push({ id: h.newId('col'), name: n, description: '', vars: [], items: [] }); }); });

  // ---------------------------------------------------------------- save request
  $('apiSaveReq')?.addEventListener('click', () => {
    const req = h.normalizeRequestForStorage(h.collectRequest());
    if (!req.name) req.name = req.url || 'Untitled request';
    const ref = h.activeTabRef();
    if (ref) {
      const cols = h.getCollections(); const col = cols.find((c) => c.id === ref.colId); const hit = col && findNode(col, ref.itemId);
      if (hit) { const id = hit.node.id; Object.keys(hit.node).forEach((k) => delete hit.node[k]); Object.assign(hit.node, req, { id }); h.setCollections(cols); renderTree(); toast('Request updated'); return; }
    }
    openSaveDialog(req);
  });
  function openSaveDialog(req) {
    const cols = h.getCollections();
    const wrap = document.createElement('div'); wrap.style.display = 'contents';
    wrap.innerHTML = `<label class="stack">Request name<input class="field" id="svName" value="${esc(req.name)}"></label>
      <label class="stack">Collection<select class="field" id="svCol">${cols.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}<option value="__new__">+ New collection…</option></select></label>
      <label class="stack">Folder<select class="field" id="svFolder"></select></label>`;
    const m = openModal({ title: 'Save request', body: wrap, actions: [{ label: 'Cancel', onClick: () => closeModal(null) }, { label: 'Save', primary: true, onClick: save }] });
    const refreshFolders = () => { const c = h.getCollections().find((x) => x.id === $('svCol').value); $('svFolder').innerHTML = c ? folderOptions(c).map((f) => `<option value="${esc(f.id)}">${esc(f.label)}</option>`).join('') : '<option value="">(new collection root)</option>'; };
    $('svCol').addEventListener('change', refreshFolders); refreshFolders();
    async function save() {
      const name = $('svName').value.trim() || req.name; let colId = $('svCol').value; const folderId = $('svFolder').value;
      const item = { ...req, name, id: h.newId('req') };
      let newColName = null;
      if (colId === '__new__') { newColName = await askText('New collection', 'Collection name', 'My Collection'); if (!newColName) return; }
      const cols = h.getCollections();
      let col;
      if (newColName) { col = { id: h.newId('col'), name: newColName, description: '', vars: [], items: [] }; cols.push(col); colId = col.id; }
      else col = cols.find((c) => c.id === colId);
      const target = folderId ? findNode(col, folderId)?.node.items : col.items;
      (target || col.items).push(item);
      h.setCollections(cols); h.setActiveTabRef({ colId, itemId: item.id }); h.syncTabFromUI(); renderTree(); m.close(); toast(`Saved to ${col.name}`);
    }
  }

  // ---------------------------------------------------------------- collection / folder settings
  function openNodeSettings(colId, folderId) {
    const cols = h.getCollections(); const col = cols.find((c) => c.id === colId); if (!col) return;
    const node = folderId ? findNode(col, folderId).node : col;
    const isCol = !folderId;
    const a = node.auth || {};
    const authTypes = [['inherit', isCol ? 'None (no auth)' : 'Inherit from parent'], ['bearer', 'Bearer token'], ['basic', 'Basic auth'], ['apikey', 'API key'], ['oauth2', 'OAuth 2.0 (access token)']];
    const wrap = document.createElement('div'); wrap.style.display = 'contents';
    wrap.innerHTML = `<label class="stack">Name<input class="field" id="nsName" value="${esc(node.name)}"></label>
      <div class="note">Auth applies to requests set to “Inherit”. Prefer <code>{{variables}}</code> over literal secrets: saved values are stored as typed in this browser.</div>
      <div class="row"><label class="stack" style="flex:1">Auth type<select class="field" id="nsAuthType">${authTypes.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label></div>
      <div class="apikey-grid" id="nsAuthFields"></div>
      ${isCol ? '<div><div class="pane-label"><span>Collection variables</span><button class="link-btn" id="nsAddVar" type="button">+ Add</button></div><div class="kv-editor" id="nsVars"></div></div>' : ''}
      <div><div class="pane-label"><span>Scripts (run for every request below)</span><label class="check small"><input type="checkbox" id="nsScriptsOn"> Enabled</label></div>
      ${node.scripts?.imported ? '<div class="note warn">These scripts were imported and are disabled. Review them before enabling.</div>' : ''}
      <textarea class="editor small mono" id="nsPre" spellcheck="false" placeholder="// pre-request"></textarea><textarea class="editor small mono" id="nsTest" spellcheck="false" placeholder="// tests" style="margin-top:8px"></textarea></div>`;
    const m = openModal({ title: `${isCol ? 'Collection' : 'Folder'} settings`, wide: true, body: wrap, actions: [{ label: 'Cancel', onClick: () => closeModal(null) }, { label: 'Save', primary: true, onClick: save }] });
    $('nsAuthType').value = node.authType || 'inherit';
    const fields = () => {
      const t = $('nsAuthType').value; const box = $('nsAuthFields');
      box.innerHTML = t === 'bearer' ? '<input class="field mono" id="nsToken" placeholder="Token or {{variable}}">'
        : t === 'basic' ? '<input class="field mono" id="nsUser" placeholder="Username"><input class="field mono" id="nsPass" type="password" placeholder="Password">'
        : t === 'apikey' ? '<input class="field mono" id="nsKeyName" placeholder="Key name"><input class="field mono" id="nsKeyValue" placeholder="Value"><select class="field" id="nsKeyIn"><option value="header">Header</option><option value="query">Query</option></select>'
        : t === 'oauth2' ? '<input class="field mono" id="nsToken" placeholder="Access token or {{variable}}"><input class="field mono" id="nsPrefix" placeholder="Prefix" value="Bearer">' : '';
      const set = (id, v) => { if ($(id) && v) $(id).value = v; };
      set('nsToken', a.token); set('nsUser', a.user); set('nsPass', a.pass); set('nsKeyName', a.keyName); set('nsKeyValue', a.keyValue); set('nsKeyIn', a.keyIn); set('nsPrefix', a.prefix);
    };
    $('nsAuthType').addEventListener('change', fields); fields();
    $('nsPre').value = node.scripts?.pre || ''; $('nsTest').value = node.scripts?.test || ''; $('nsScriptsOn').checked = node.scripts ? node.scripts.enabled === true : true;
    if (isCol) {
      const vars = $('nsVars');
      const addVar = (v = {}) => { const r = document.createElement('div'); r.className = 'kv-row-editor'; r.innerHTML = `<input type="checkbox" ${v.enabled === false ? '' : 'checked'}><input class="field mono" placeholder="Key" value="${esc(v.key || '')}"><input class="field mono" placeholder="Value" value="${esc(v.value || '')}"><button class="btn ghost-btn icon-del" type="button">✕</button>`; r.querySelector('button').addEventListener('click', () => r.remove()); vars.appendChild(r); };
      (node.vars || []).forEach(addVar); if (!(node.vars || []).length) addVar();
      $('nsAddVar').addEventListener('click', () => addVar());
    }
    function save() {
      const cols2 = h.getCollections(); const col2 = cols2.find((c) => c.id === colId); const n = folderId ? findNode(col2, folderId).node : col2;
      n.name = $('nsName').value.trim() || n.name;
      const t = $('nsAuthType').value; const g = (id) => $(id)?.value || '';
      n.authType = t;
      n.auth = h.normalizeRequestForStorage({ authType: t, auth: { token: g('nsToken'), user: g('nsUser'), pass: g('nsPass'), keyName: g('nsKeyName'), keyValue: g('nsKeyValue'), keyIn: g('nsKeyIn') || 'header', prefix: g('nsPrefix') || 'Bearer' } }).auth;
      const pre = $('nsPre').value; const test = $('nsTest').value;
      if (pre.trim() || test.trim()) n.scripts = { pre, test, enabled: $('nsScriptsOn').checked, imported: false }; else delete n.scripts;
      if (isCol) n.vars = $$('.kv-row-editor', $('nsVars')).map((r) => { const i = r.querySelectorAll('input'); return { enabled: i[0].checked, key: i[1].value.trim(), value: i[2].value }; }).filter((v) => v.key);
      h.setCollections(cols2); renderTree(); m.close(); toast('Settings saved');
    }
  }

  // ---------------------------------------------------------------- import
  function openImport(opts = {}) {
    const wrap = document.createElement('div'); wrap.style.display = 'contents';
    wrap.innerHTML = `<div class="drop-zone" id="impDrop">Paste below, or drop / <label class="link-btn" style="cursor:pointer">choose a file<input type="file" id="impFile" accept=".json,.txt,.sh,application/json,text/plain" hidden></label>. Supported: <b>cURL</b>, Postman collection &amp; environment (v2.x), OpenAPI 3 / Swagger 2 (JSON), Dev Studio export.</div>
      <textarea class="editor mono" id="impText" spellcheck="false" placeholder="curl -X POST https://api.example.com/v1/items \\\n  -H 'Content-Type: application/json' \\\n  -d '{&quot;name&quot;:&quot;demo&quot;}'"></textarea>
      <div id="impPreview" class="meta">Nothing detected yet.</div>
      <div id="impTarget" class="row" hidden><span class="meta">cURL target:</span><label class="check"><input type="radio" name="impT" value="current" checked> Current tab</label><label class="check"><input type="radio" name="impT" value="new"> New tab</label></div>
      <ul class="warn-list" id="impWarn" hidden></ul>`;
    let parsed = null;
    const m = openModal({ title: 'Import', wide: true, body: wrap, actions: [{ label: 'Cancel', onClick: () => closeModal(null) }, { label: 'Import', id: 'impGo', primary: true, onClick: run }] });
    const text = $('impText'); const prev = $('impPreview'); const warn = $('impWarn');
    const describe = (r) => ({ curl: `cURL: ${r.requests?.length} request(s)`, 'postman-collection': `Postman collection “${r.collection?.name}”: ${r.stats?.requests} request(s), ${r.stats?.folders} folder(s)`, 'postman-environment': `Postman environment “${r.environment?.name}”: ${r.environment?.vars.length} variable(s)${r.isGlobals ? ' (globals)' : ''}`, openapi: `OpenAPI “${r.collection?.name}”: ${r.stats?.requests} operation(s) in ${r.stats?.folders} folder(s)`, devstudio: `Dev Studio export: ${r.collections?.length || 0} collection(s), ${r.environments?.length || 0} environment(s)` }[r.kind] || r.kind);
    const analyse = () => {
      parsed = null; warn.hidden = true; $('impTarget').hidden = true;
      if (!text.value.trim()) { prev.textContent = 'Nothing detected yet.'; prev.className = 'meta'; return; }
      try {
        parsed = importText(text.value);
        prev.textContent = `Detected ${describe(parsed)}`; prev.className = 'meta'; prev.style.color = 'var(--ok)';
        $('impTarget').hidden = parsed.kind !== 'curl';
        if (parsed.warnings?.length) { warn.hidden = false; warn.innerHTML = parsed.warnings.slice(0, 12).map((w) => `<li>${esc(w)}</li>`).join('') + (parsed.warnings.length > 12 ? `<li>…and ${parsed.warnings.length - 12} more</li>` : ''); }
      } catch (e) { prev.textContent = e.message; prev.style.color = 'var(--danger)'; }
    };
    text.addEventListener('input', analyse);
    const loadFile = async (f) => { if (f) { text.value = await f.text(); analyse(); } };
    $('impFile').addEventListener('change', (e) => loadFile(e.target.files?.[0]));
    const dz = $('impDrop');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); loadFile(e.dataTransfer.files?.[0]); });
    if (opts.text) { text.value = opts.text; analyse(); }

    async function run() {
      if (!parsed) { analyse(); if (!parsed) return; }
      const r = parsed; const warnings = [...(r.warnings || [])];
      try {
        let summary = '';
        if (r.kind === 'curl') {
          const target = wrap.querySelector('input[name=impT]:checked')?.value || 'current';
          r.requests.forEach((req, i) => { if (i === 0 && target === 'current' && r.requests.length === 1) { h.loadRequest(req); h.setActiveTabRef(null); h.syncTabFromUI(); } else h.openRequestInTab(req, null); });
          h.syncTabFromUI();
          summary = r.requests.length === 1 ? `Imported 1 request (${r.requests[0].method} ${r.requests[0].url})` : `Imported ${r.requests.length} requests into new tabs`;
        } else if (r.kind === 'postman-collection' || r.kind === 'openapi') {
          const cols = h.getCollections(); cols.push(h.normalizeCollectionForStorage(r.collection)); h.setCollections(cols); h.showSideTab('collections'); renderTree();
          summary = `Imported collection “${r.collection.name}” (${r.stats.requests} requests, ${r.stats.folders} folders)`;
        } else if (r.kind === 'postman-environment') {
          if (r.isGlobals) { const g = h.getGlobals(); r.environment.vars.forEach((v) => { const f = g.find((x) => x.key === v.key); if (f) f.value = v.value; else g.push({ key: v.key, value: v.value, enabled: v.enabled }); }); h.setGlobals(g); }
          else { const envs = h.getEnvs(); envs.push(r.environment); h.setEnvs(envs); h.setActiveEnv(r.environment.id); }
          h.renderEnvSelects(); summary = `Imported ${r.isGlobals ? 'globals' : `environment “${r.environment.name}”`} (${r.environment.vars.length} variables)`;
        } else if (r.kind === 'devstudio') {
          if (!(await askConfirm('Replace data?', 'A Dev Studio export replaces your saved collections and environments. Continue?', 'Replace'))) return;
          h.importDevStudioData({ collections: r.collections, environments: r.environments, history: r.history }); summary = 'Imported Dev Studio export';
        }
        log.info('import done', { kind: r.kind, warnings: warnings.length });
        toast(summary + (warnings.length ? ` (${warnings.length} warning${warnings.length > 1 ? 's' : ''})` : ''));
        if (warnings.length) {
          bodyEl.innerHTML = `<p style="margin:0"><b>${esc(summary)}</b></p><p class="meta" style="margin:0">Review the notes below:</p><ul class="warn-list">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`;
          footEl.innerHTML = ''; const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Done'; b.addEventListener('click', () => closeModal(null)); footEl.appendChild(b);
        } else m.close();
      } catch (e) { log.error('import failed', { error: e.message }); toast(`Import failed: ${e.message}`, 'error'); }
    }
  }
  ['apiImportBtn', 'apiRailImport', 'apiImportMenu'].forEach((id) => $(id)?.addEventListener('click', () => { $('apiMenu') && ($('apiMenu').open = false); openImport(); }));
  $('apiImportFile')?.addEventListener('change', async (e) => { const f = e.target.files?.[0]; if (f) openImport({ text: await f.text() }); e.target.value = ''; });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i' && !$('tool-api').hidden && !current) { e.preventDefault(); openImport(); } });

  // paste (or drop) a cURL command straight into the URL bar
  const urlEl = $('apiUrl');
  const importCurlIntoTab = (t) => {
    try {
      const { request, warnings } = parseCurl(t);
      const keep = $('apiReqName').value.trim(); if (keep) request.name = keep;
      h.loadRequest(request); h.syncTabFromUI();
      toast(`Imported cURL: ${request.method} ${request.url}${warnings.length ? ` (${warnings.length} note${warnings.length > 1 ? 's' : ''}: ${warnings[0]})` : ''}`);
      log.info('curl pasted into url bar', { warnings: warnings.length });
    } catch (e) { toast(`cURL import failed: ${e.message}`, 'error'); }
  };
  urlEl?.addEventListener('paste', (e) => { const t = e.clipboardData?.getData('text') || ''; if (isCurlCommand(t)) { e.preventDefault(); importCurlIntoTab(t); } });
  urlEl?.addEventListener('drop', (e) => { const t = e.dataTransfer?.getData('text') || ''; if (isCurlCommand(t)) { e.preventDefault(); importCurlIntoTab(t); } });

  // ---------------------------------------------------------------- export
  $('apiExportData')?.addEventListener('click', () => { download('dev-studio-api.json', JSON.stringify(h.exportDevStudioData(), null, 2)); toast('Exported Dev Studio data'); });
  $('apiEnvExport')?.addEventListener('click', () => {
    const id = $('apiEnvSelect').value;
    const env = id === '__globals__' ? { id: 'globals', name: 'Globals', vars: h.getGlobals() } : h.getEnvs().find((e) => e.id === id); if (!env) return;
    const out = exportPostmanEnvironment(env); if (id === '__globals__') out._postman_variable_scope = 'globals';
    download(`${env.name.replace(/[^\w.-]+/g, '_')}.postman_environment.json`, JSON.stringify(out, null, 2)); toast('Exported Postman environment');
  });

  // ---------------------------------------------------------------- runner
  function openRunner(colId, folderId) {
    const cols = h.getCollections(); if (!cols.length) { toast('Create a collection first', 'error'); return; }
    const targets = []; cols.forEach((c) => { targets.push({ v: `${c.id}|`, l: c.name }); walkItems(c.items, (it) => { if (it.type === 'folder') targets.push({ v: `${c.id}|${it.id}`, l: `${c.name} / ${it.name}` }); }); });
    const wrap = document.createElement('div'); wrap.style.display = 'contents';
    wrap.innerHTML = `<div class="row"><label class="stack" style="flex:1;min-width:220px">Run<select class="field" id="rnTarget">${targets.map((t) => `<option value="${esc(t.v)}">${esc(t.l)}</option>`).join('')}</select></label>
      <label class="stack">Iterations<input class="field" id="rnIter" type="number" min="1" value="1" style="width:90px"></label>
      <label class="stack">Delay (ms)<input class="field" id="rnDelay" type="number" min="0" value="0" style="width:100px"></label></div>
      <div class="row"><label class="check"><input type="checkbox" id="rnStop"> Stop on first failure</label><label class="stack">Data file (CSV / JSON array, one iteration per row)<input type="file" id="rnData" class="field" accept=".csv,.json,text/csv,application/json"></label></div>
      <div class="note">Uses the transport selected in Settings and the active environment. Saved requests keep values as typed, so prefer <code>{{variables}}</code> for tokens. Failed = status ≥ 400, script error or failed test.</div>
      <div id="rnSummary" class="meta"></div>
      <div style="overflow:auto"><table class="run-table"><thead><tr><th>#</th><th>Request</th><th>Status</th><th>Time</th><th>Tests</th><th>Notes</th></tr></thead><tbody id="rnRows"></tbody></table></div>`;
    let controller = null; let lastRun = null;
    openModal({ title: 'Collection Runner', wide: true, body: wrap, onClose: () => controller?.abort(), actions: [
      { label: 'Export results', id: 'rnExport', onClick: () => lastRun && download('run-results.json', JSON.stringify(lastRun, null, 2)) },
      { label: 'Close', onClick: () => closeModal(null) }, { label: 'Run', id: 'rnRun', primary: true, onClick: start }] });
    $('rnTarget').value = `${colId || cols[0].id}|${folderId || ''}`;
    async function start(runBtn) {
      if (controller) { controller.abort(); return; }
      const [cid, fid] = $('rnTarget').value.split('|'); const col = h.getCollections().find((c) => c.id === cid);
      let items = flatten(col); if (fid) items = items.filter((i) => i.folderIds.includes(fid));
      if (!items.length) { toast('Nothing to run', 'error'); return; }
      let dataRows = []; const file = $('rnData').files?.[0];
      try { if (file) dataRows = parseDataFile(await file.text()); } catch (e) { toast(`Data file error: ${e.message}`, 'error'); return; }
      const scopes = h.makeScopes(col); controller = new AbortController(); runBtn.textContent = 'Stop'; $('rnRows').innerHTML = '';
      log.info('runner start', { requests: items.length, rows: dataRows.length });
      const { results, summary } = await runCollection({
        items, iterations: parseInt($('rnIter').value, 10) || 1, delayMs: parseInt($('rnDelay').value, 10) || 0, stopOnFail: $('rnStop').checked, dataRows, signal: controller.signal,
        executeFor: (item, { row }) => h.runnerExecute(item, { scopes, row, signal: controller.signal }),
        onResult: (r) => {
          const tr = document.createElement('tr'); if (r.failed) tr.className = 'failed';
          const t = r.tests || []; const tp = t.filter((x) => x.pass).length;
          const notes = [r.error, ...t.filter((x) => !x.pass).map((x) => `✗ ${x.name}${x.error ? `: ${x.error}` : ''}`)].filter(Boolean).join(' · ');
          tr.innerHTML = `<td>${r.iteration}</td><td><b>${esc(r.method || '')}</b> ${esc(r.name || '')}<div class="meta">${esc(r.path || '')}</div></td><td>${esc(r.status || '—')}</td><td>${r.ms ?? ''} ms</td><td>${t.length ? `${tp}/${t.length}` : '—'}</td><td>${esc(notes)}</td>`;
          $('rnRows').appendChild(tr);
        },
      });
      h.persistScopes(scopes, col); h.saveJar(); renderCookies();
      lastRun = { collection: col.name, folder: fid || null, finishedAt: new Date().toISOString(), summary, results: results.map(({ logs, ...r }) => r) };
      $('rnSummary').textContent = `${summary.total} request(s), ${summary.failed} failed · ${summary.tests - summary.testsFailed}/${summary.tests} tests passed${summary.stopped ? ' · stopped' : ''}`;
      controller = null; runBtn.textContent = 'Run';
    }
  }
  $('apiRunnerBtn')?.addEventListener('click', () => openRunner());

  // ---------------------------------------------------------------- transport settings
  const modeLabel = { direct: 'Direct', agent: 'Local agent', proxy: 'Proxy', extension: 'Extension' };
  function applyTransportUi() {
    const s = loadTransportSettings();
    $('apiTransportMode').value = s.mode; $('apiAgentUrl').value = s.agentUrl; $('apiAgentToken').value = s.agentToken; $('apiProxyUrl').value = s.proxyUrl; $('apiProxyToken').value = s.proxyToken; $('apiInsecure').checked = !!s.insecure;
    $('apiTransportAgent').hidden = s.mode !== 'agent'; $('apiTransportProxy').hidden = s.mode !== 'proxy'; $('apiTransportExt').hidden = s.mode !== 'extension';
    const pill = $('apiTransportPill'); pill.textContent = `Transport: ${modeLabel[s.mode] || s.mode}`; pill.classList.toggle('on', s.mode !== 'direct');
  }
  const saveTransportFromUi = () => { saveTransportSettings({ mode: $('apiTransportMode').value, agentUrl: $('apiAgentUrl').value.trim() || 'http://127.0.0.1:7878', agentToken: $('apiAgentToken').value.trim(), proxyUrl: $('apiProxyUrl').value.trim(), proxyToken: $('apiProxyToken').value.trim(), insecure: $('apiInsecure').checked }); applyTransportUi(); };
  ['apiTransportMode', 'apiAgentUrl', 'apiAgentToken', 'apiProxyUrl', 'apiProxyToken', 'apiInsecure'].forEach((id) => $(id)?.addEventListener('change', saveTransportFromUi));
  $('apiTransportPill')?.addEventListener('click', () => h.showReqTab('settings'));
  $('apiTransportTest')?.addEventListener('click', async () => {
    saveTransportFromUi(); const meta = $('apiTransportMeta'); meta.textContent = 'Connecting…';
    try { const r = await agentTransport.ping(loadTransportSettings()); meta.textContent = `Connected (${r.agent}, Node ${r.node})`; meta.style.color = 'var(--ok)'; log.info('agent ping ok'); }
    catch (e) { meta.style.color = 'var(--danger)'; meta.textContent = /failed to fetch|networkerror|load failed/i.test(e.message) ? 'Cannot reach the agent. Is it running? (Browsers may also ask permission to access local devices.)' : e.message; log.warn('agent ping failed', { error: e.message }); }
  });
  $('apiExtTest')?.addEventListener('click', async () => {
    const meta = $('apiExtMeta'); meta.textContent = 'Checking…'; meta.style.color = '';
    try { const r = await extensionTransport.ping(); meta.style.color = 'var(--ok)'; meta.textContent = `Extension detected (v${r.version})`; log.info('extension ping ok'); }
    catch (e) { meta.style.color = 'var(--danger)'; meta.textContent = e.message; log.warn('extension ping failed', { error: e.message }); }
  });
  applyTransportUi();

  // ---------------------------------------------------------------- keyboard shortcuts (API tool only)
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || $('tool-api').hidden || current) return;
    if (e.key === 'Enter') { const b = $('apiSend'); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
    else if (e.key.toLowerCase() === 's') { e.preventDefault(); $('apiSaveReq').click(); }
  });

  // ---------------------------------------------------------------- cookies
  function renderCookies() {
    const root = $('apiCookiesList'); if (!root) return;
    const jar = h.getJar(); const list = jar.list();
    root.innerHTML = list.length ? '' : '<div class="muted small">No cookies stored.</div>';
    list.forEach((c, i) => {
      const el = document.createElement('div'); el.className = 'side-item';
      el.innerHTML = `<div style="min-width:0;flex:1"><div class="url">${esc(c.name)}=${esc(c.value.length > 40 ? `${c.value.slice(0, 40)}…` : c.value)}</div><div class="sub">${esc(c.domain)}${esc(c.path)}${c.secure ? ' · secure' : ''}${c.httpOnly ? ' · httpOnly' : ''}</div></div><button class="side-del" title="Remove">✕</button>`;
      el.querySelector('.side-del').addEventListener('click', () => { jar.remove(i); h.saveJar(); renderCookies(); });
      root.appendChild(el);
    });
  }
  $('apiCookiesClear')?.addEventListener('click', () => { h.getJar().clear(); h.saveJar(); renderCookies(); });

  // ---------------------------------------------------------------- response/request splitter + dock
  const split = $('wbSplit'); const resizer = $('wbResizer');
  const saved = lsGet(SPLIT_KEY, {});
  const applyDock = (dock) => { split.classList.toggle('dock-right', !!dock); resizer.setAttribute('aria-orientation', dock ? 'vertical' : 'horizontal'); };
  const VIEWS = ['request', 'split', 'response'];
  const applyView = (v) => {
    const view = VIEWS.includes(v) ? v : 'split';
    split.classList.toggle('view-req', view === 'request'); split.classList.toggle('view-res', view === 'response');
    $('wbViewSeg')?.querySelectorAll('[data-view]').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    return view;
  };
  applyView(saved.view);
  $('wbViewSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (!b) return;
    const view = applyView(b.dataset.view); lsSet(SPLIT_KEY, { ...lsGet(SPLIT_KEY, {}), view });
    h.log?.debug?.('pane layout changed', { view });
  });
  applyDock(saved.dock); if (saved.h) split.style.setProperty('--req-h', saved.h); if (saved.w) split.style.setProperty('--req-w', saved.w);
  $('apiLayoutToggle')?.addEventListener('click', () => { const dock = !split.classList.contains('dock-right'); applyDock(dock); lsSet(SPLIT_KEY, { ...lsGet(SPLIT_KEY, {}), dock }); $('apiMenu').open = false; });
  resizer?.addEventListener('pointerdown', (e) => {
    e.preventDefault(); resizer.setPointerCapture(e.pointerId); resizer.classList.add('dragging');
    const dock = split.classList.contains('dock-right'); document.body.classList.add(dock ? 'resizing' : 'resizing-row');
    const rect = split.getBoundingClientRect();
    const move = (ev) => {
      if (dock) split.style.setProperty('--req-w', `${Math.max(280, Math.min(rect.width - 240, ev.clientX - rect.left))}px`);
      else split.style.setProperty('--req-h', `${Math.max(120, Math.min(rect.height - 120, ev.clientY - rect.top))}px`);
    };
    const up = () => {
      resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', up); resizer.classList.remove('dragging'); document.body.classList.remove('resizing', 'resizing-row');
      lsSet(SPLIT_KEY, { ...lsGet(SPLIT_KEY, {}), h: split.style.getPropertyValue('--req-h') || undefined, w: split.style.getPropertyValue('--req-w') || undefined });
    };
    resizer.addEventListener('pointermove', move); resizer.addEventListener('pointerup', up);
  });
  const menu = $('apiMenu');
  menu?.addEventListener('click', (e) => { if (e.target.closest('.menu-item')) menu.open = false; });
  document.addEventListener('click', (e) => { if (menu?.open && !menu.contains(e.target)) menu.open = false; });

  return { renderTree, renderCookies, askText, askConfirm, openImport, openRunner, refreshTransport: applyTransportUi };
}
