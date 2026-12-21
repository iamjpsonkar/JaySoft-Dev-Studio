// Global clipboard client: optional end-to-end encryption plus calls to the Worker's /clip routes (agent/cors-worker.js).
// With a password the text is AES-GCM encrypted in the browser. One PBKDF2 run yields 64 bytes: the first 32 are the AES key,
// the last 32 are an auth token the Worker only stores as a SHA-256 hash, so the server never sees the password or the text.
import { createLogger } from './log.js';
const log = createLogger('clip');

export const CLIP_LIMITS = { maxBytes: 100 * 1024, minTtl: 60, maxTtl: 7 * 24 * 3600, iterations: 600000 };
export const TTL_OPTIONS = [[300, '5 minutes'], [3600, '1 hour'], [21600, '6 hours'], [86400, '1 day'], [259200, '3 days'], [604800, '7 days']];
const ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => { const s = globalThis.crypto?.subtle; if (!s) throw new Error('Web Crypto is not available (needs https or localhost)'); return s; };
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export const isValidId = (id) => ID_RE.test(String(id || ''));
/** Random identifier from an unambiguous alphabet (no 0/o/1/l). */
export function randomId(len = 10) { return Array.from(rand(len), (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join(''); }
export const byteLength = (text) => enc.encode(String(text)).length;

export function b64u(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export function unb64u(str) { const p = String(str).replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

/** PBKDF2-SHA256 -> { key: AES-GCM CryptoKey, auth: base64url token }. */
export async function deriveKeys(password, salt, iterations) {
  const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 512));
  const key = await subtle().importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, auth: b64u(bits.slice(32)) };
}

export async function encryptText(password, text, iterations = CLIP_LIMITS.iterations) {
  const salt = rand(16); const iv = rand(12);
  const { key, auth } = await deriveKeys(password, salt, iterations);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  return { salt: b64u(salt), iter: iterations, iv: b64u(iv), ct: b64u(ct), auth };
}

/** Throws 'Wrong password' when the AES-GCM tag does not verify. */
export async function decryptText(password, { salt, iter, iv, ct }) {
  const { key } = await deriveKeys(password, unb64u(salt), iter);
  try { return dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, key, unb64u(ct))); }
  catch { throw new Error('Wrong password'); }
}

export async function authToken(password, salt, iter) { return (await deriveKeys(password, unb64u(salt), iter)).auth; }

function clipUrl(base, id, suffix = '') { return new URL(`/clip/${encodeURIComponent(id)}${suffix}`, base).toString(); }

async function call(url, init, what) {
  let res;
  try { res = await fetch(url, init); } catch (e) { log.warn('clip request failed', { what, error: String(e?.message || e) }); throw new Error('Could not reach the clipboard service. Check the proxy URL in API Client → Settings.'); }
  let data = null; try { data = await res.json(); } catch { /* non-json */ }
  if (!res.ok) {
    log.warn('clip request rejected', { what, status: res.status });
    const err = new Error(data?.error || `Clipboard service returned HTTP ${res.status}`); err.status = res.status; throw err;
  }
  return data;
}

/** Save a clip. `password` (optional) turns on browser-side encryption. Resolves { id, protected, expiresAt }. */
export async function putClip(base, { id, text, ttlSeconds, password = '', token = '' }) {
  if (!isValidId(id)) throw new Error('Identifier must be 3-64 characters: letters, digits, - and _');
  if (!text) throw new Error('Nothing to save: the text is empty');
  if (byteLength(text) > CLIP_LIMITS.maxBytes) throw new Error(`Text is too large (max ${CLIP_LIMITS.maxBytes / 1024} KB)`);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < CLIP_LIMITS.minTtl || ttlSeconds > CLIP_LIMITS.maxTtl) throw new Error('Pick an expiry between 1 minute and 7 days');
  log.info('saving clip', { idLen: id.length, ttlSeconds, protected: !!password, bytes: byteLength(text) });
  const payload = password ? { protected: true, ttlSeconds, ...(await encryptText(password, text)) } : { protected: false, ttlSeconds, text };
  return call(clipUrl(base, id), { method: 'PUT', headers: { 'content-type': 'application/json', ...(token ? { 'x-dsa-token': token } : {}) }, body: JSON.stringify(payload) }, 'put');
}

export const getClipMeta = (base, id) => call(clipUrl(base, id, '/meta'), { method: 'GET' }, 'meta');

/** Open a clip. Resolves { text, expiresAt, protected }. Needs `password` only when the clip is protected. */
export async function getClip(base, id, password = '') {
  if (!isValidId(id)) throw new Error('Identifier must be 3-64 characters: letters, digits, - and _');
  const meta = await getClipMeta(base, id);
  log.info('opening clip', { protected: meta.protected });
  if (!meta.protected) { const r = await call(clipUrl(base, id), { method: 'GET' }, 'get'); return { text: r.text, expiresAt: r.expiresAt, protected: false }; }
  if (!password) { const e = new Error('This clip is password-protected: enter the password'); e.code = 'PASSWORD_REQUIRED'; throw e; }
  const auth = await authToken(password, meta.salt, meta.iter);
  const r = await call(clipUrl(base, id), { method: 'GET', headers: { 'x-clip-auth': auth } }, 'get');
  return { text: await decryptText(password, { salt: meta.salt, iter: meta.iter, iv: r.iv, ct: r.ct }), expiresAt: r.expiresAt, protected: true };
}

export async function deleteClip(base, id, { password = '', token = '' } = {}) {
  if (!isValidId(id)) throw new Error('Identifier must be 3-64 characters: letters, digits, - and _');
  const meta = await getClipMeta(base, id);
  const headers = { ...(token ? { 'x-dsa-token': token } : {}) };
  if (meta.protected) { if (!password) { const e = new Error('This clip is password-protected: enter the password to delete it'); e.code = 'PASSWORD_REQUIRED'; throw e; } headers['x-clip-auth'] = await authToken(password, meta.salt, meta.iter); }
  log.info('deleting clip', { protected: meta.protected });
  return call(clipUrl(base, id), { method: 'DELETE', headers }, 'delete');
}
