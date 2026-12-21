// Leveled, redacting logger. Quiet by default (warn+); set localStorage `devstudio.debug` = "1" for debug output.
const SENSITIVE = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|session|credential)/i;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function threshold() {
  try { return globalThis.localStorage?.getItem('devstudio.debug') === '1' ? LEVELS.debug : LEVELS.warn; } catch { return LEVELS.warn; }
}

/** Deep-copy `value` with sensitive keys masked and long strings truncated; safe to pass to console. */
export function redact(value, depth = 0) {
  if (value == null) return value;
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}…(${value.length} chars)` : value;
  if (typeof value !== 'object') return value;
  if (depth > 4) return '[depth]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.test(k) && v ? '[REDACTED]' : redact(v, depth + 1);
  return out;
}

export function createLogger(scope) {
  const emit = (level) => (msg, ctx) => {
    if (LEVELS[level] < threshold()) return;
    const fn = console[level] || console.log;
    ctx === undefined ? fn(`[devstudio:${scope}] ${msg}`) : fn(`[devstudio:${scope}] ${msg}`, redact(ctx));
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}
