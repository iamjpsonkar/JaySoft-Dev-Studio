// Collection Runner orchestration: flatten tree (inheriting folder/collection auth + scripts), iterate with optional data rows,
// honour pm.setNextRequest, delay, stop-on-failure. Execution itself is injected (`executeFor`).
import { createLogger } from './log.js';
const log = createLogger('runner');

/** Flatten a collection/folder into ordered [{req, path, authChain, scripts}] */
export function flatten(node, parent = { authChain: [], scripts: [], path: [], folderIds: [] }) {
  const out = [];
  const here = {
    authChain: node.authType && node.authType !== 'inherit' ? [{ authType: node.authType, auth: node.auth || {} }, ...parent.authChain] : parent.authChain,
    scripts: node.scripts ? [...parent.scripts, { ...node.scripts, label: node.name }] : parent.scripts,
    path: [...parent.path, ...(parent.path.length || node.type === 'folder' || node.items ? [node.name] : [])],
    folderIds: node.type === 'folder' ? [...(parent.folderIds || []), node.id] : (parent.folderIds || []),
  };
  for (const it of node.items || []) {
    if (it.type === 'folder') out.push(...flatten(it, { ...here, path: [...here.path] }));
    else out.push({ req: it, path: here.path.join(' / '), folderIds: here.folderIds, authChain: here.authChain, scripts: it.scripts ? [...here.scripts, { ...it.scripts, label: it.name }] : here.scripts });
  }
  return out;
}

/** Parse CSV/JSON data file text into rows of {key: value}. */
export function parseDataFile(text) {
  const t = String(text || '').trim();
  if (!t) return [];
  if (t.startsWith('[')) { const arr = JSON.parse(t); if (!Array.isArray(arr)) throw new Error('JSON data file must be an array of objects'); return arr.map((o) => ({ ...o })); }
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x !== '')) rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/**
 * @param opts { items: flatten() output, iterations, delayMs, stopOnFail, dataRows, executeFor(item, {iteration,row}) -> {status,ms,tests,error,nextRequest}, onResult, signal }
 */
export async function runCollection(opts) {
  const { items, delayMs = 0, stopOnFail = false, dataRows = [], executeFor, onResult, signal } = opts;
  const iterations = dataRows.length ? dataRows.length : Math.max(1, opts.iterations || 1);
  const results = [];
  let stopped = false;
  log.info('run start', { requests: items.length, iterations, delayMs, stopOnFail });
  outer: for (let it = 0; it < iterations; it++) {
    const row = dataRows[it] || null;
    let idx = 0; let hops = 0;
    while (idx < items.length) {
      if (signal?.aborted) { stopped = true; break outer; }
      if (++hops > items.length * 50) { log.warn('setNextRequest loop guard tripped'); break; }
      const item = items[idx];
      let r;
      const started = Date.now();
      try { r = await executeFor(item, { iteration: it, row }); } catch (e) { r = { status: 0, ms: Date.now() - started, tests: [], error: e?.message || String(e) }; }
      const failed = !!r.error || (r.status >= 400) || (r.tests || []).some((t) => !t.pass);
      const rec = { iteration: it + 1, name: item.req.name || item.req.url, path: item.path, method: item.req.method, ...r, failed };
      results.push(rec);
      if (onResult) onResult(rec, results);
      if (failed && stopOnFail) { stopped = true; break outer; }
      if (r.nextRequest === null) break;
      if (typeof r.nextRequest === 'string') {
        const n = items.findIndex((x) => x.req.name === r.nextRequest);
        idx = n >= 0 ? n : idx + 1;
      } else idx++;
      if (delayMs > 0 && idx < items.length) await new Promise((res) => setTimeout(res, delayMs));
    }
  }
  const summary = { total: results.length, failed: results.filter((r) => r.failed).length, tests: results.reduce((n, r) => n + (r.tests || []).length, 0), testsFailed: results.reduce((n, r) => n + (r.tests || []).filter((t) => !t.pass).length, 0), stopped };
  log.info('run done', summary);
  return { results, summary };
}
