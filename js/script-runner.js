// Runs user scripts in a throw-away Web Worker (no DOM / storage access, killed on timeout).
// Best-effort isolation, NOT a security boundary: the worker's network APIs are shadowed and the only way out is the
// host-mediated pm.sendRequest, but a determined script may still find other escape routes. Imported scripts stay disabled until enabled.
import { pmRuntimeFactory } from './pm.js';
import { createLogger } from './log.js';
const log = createLogger('script');

const WORKER_SRC = `
const run = (${pmRuntimeFactory.toString()})();
const post = self.postMessage.bind(self);
const waiting = new Map(); let seq = 0;
for (const k of ['fetch','XMLHttpRequest','WebSocket','EventSource','importScripts','indexedDB','caches','BroadcastChannel','SharedWorker','Worker','localStorage','sessionStorage']) {
  try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch (e) {}
}
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'sendResult') { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); m.error ? w.reject(new Error(m.error)) : w.resolve(m.res); } return; }
  if (m.type !== 'run') return;
  const host = { sendRequest: (req) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); post({ type: 'send', id, req }); }) };
  const result = await run(m.code, m.ctx, host);
  post({ type: 'done', result });
};`;

/**
 * Run one script. ctx = { vars:{environment,globals,collection,local}, request?, response?, info? }
 * opts = { sendRequest(spec)->{code,status,headers,body,responseTime}, timeoutMs }
 */
export function runScript(code, ctx, opts = {}) {
  const timeoutMs = opts.timeoutMs || 10000;
  if (!code || !code.trim()) return Promise.resolve({ tests: [], logs: [], vars: ctx.vars, request: ctx.request, nextRequest: undefined, error: null });
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return Promise.resolve({ tests: [], logs: [], vars: ctx.vars, request: ctx.request, error: 'Scripts need Web Worker support' });
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    const w = new Worker(url);
    const started = performance.now();
    const finish = (result) => { clearTimeout(timer); w.terminate(); URL.revokeObjectURL(url); log.debug('script finished', { ms: Math.round(performance.now() - started), tests: result.tests?.length || 0, error: !!result.error }); resolve(result); };
    const timer = setTimeout(() => finish({ tests: [], logs: [], vars: ctx.vars, request: ctx.request, error: `Script timed out after ${timeoutMs} ms` }), timeoutMs);
    w.onerror = (ev) => finish({ tests: [], logs: [], vars: ctx.vars, request: ctx.request, error: `Worker error: ${ev.message || 'unknown'}` });
    w.onmessage = async (ev) => {
      const m = ev.data;
      if (m.type === 'done') finish(m.result);
      else if (m.type === 'send') {
        try { const res = await opts.sendRequest(m.req); w.postMessage({ type: 'sendResult', id: m.id, res }); } catch (err) { w.postMessage({ type: 'sendResult', id: m.id, error: err?.message || String(err) }); }
      }
    };
    log.debug('script start', { phase: ctx.info?.eventName, bytes: code.length });
    w.postMessage({ type: 'run', code, ctx });
  });
}
