// Global Clipboard tool UI. Crypto and network calls live in clip.js; this file only wires the form.
import { createLogger } from './log.js';
import { loadTransportSettings, DEFAULT_PROXY_URL } from './transport.js';
import { CLIP_LIMITS, TTL_OPTIONS, putClip, getClip, deleteClip, isValidId, randomId, byteLength } from './clip.js';
const log = createLogger('clip-ui');

const fmtWhen = (ms) => new Date(ms).toLocaleString();
function fmtLeft(ms) {
  const s = Math.max(0, Math.round((ms - Date.now()) / 1000));
  if (s < 90) return `${s}s`; if (s < 5400) return `${Math.round(s / 60)} min`; if (s < 172800) return `${Math.round(s / 3600)} h`; return `${Math.round(s / 86400)} days`;
}

export function initClipUi({ $, $$, toast, copyText }) {
  if (!$('tool-clip')) return;
  const base = () => loadTransportSettings().proxyUrl || DEFAULT_PROXY_URL;
  const token = () => loadTransportSettings().proxyToken || '';
  const status = (msg, kind = '') => { const el = $('clipStatus'); el.textContent = msg; el.className = 'note' + (kind ? ` ${kind}` : ''); el.hidden = !msg; };
  const busy = (btn, on, label) => { btn.disabled = on; if (label) btn.textContent = on ? label.busy : label.idle; };
  // Friendly text for the failures a user can fix themselves.
  const explain = (e) => {
    if (e.status === 401 && !/password/i.test(e.message)) return 'The clipboard service needs the proxy token. Enter it in API Client → Settings → Transport, then try again.';
    return e.message || String(e);
  };

  $('clipTtl').innerHTML = TTL_OPTIONS.map(([v, l]) => `<option value="${v}"${v === 3600 ? ' selected' : ''}>${l}</option>`).join('');
  const refreshService = () => { try { $('clipService').textContent = `Stored via ${new URL(base()).host}. Saving needs the proxy token from API Client → Settings when that service requires one.`; } catch { $('clipService').textContent = 'Set a valid proxy URL in API Client → Settings.'; } };
  refreshService();
  $('clipSavePw').addEventListener('input', () => { $('clipPwHint').textContent = $('clipSavePw').value ? 'Encrypted in your browser before upload; the service never sees the text or the password. A lost password cannot be recovered.' : 'No password: anyone who knows the identifier can read this clip.'; });
  $$('[data-clip-show]').forEach((cb) => cb.addEventListener('change', () => { $(cb.dataset.clipShow).type = cb.checked ? 'text' : 'password'; }));
  const updateCount = () => { const n = byteLength($('clipText').value); $('clipCount').textContent = `${(n / 1024).toFixed(n < 10240 ? 2 : 1)} / ${CLIP_LIMITS.maxBytes / 1024} KB`; $('clipCount').classList.toggle('danger', n > CLIP_LIMITS.maxBytes); };
  $('clipText').addEventListener('input', updateCount); updateCount();

  $$('[data-clip-mode]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-clip-mode]').forEach((x) => x.classList.toggle('active', x === b));
    $('clipSave').hidden = b.dataset.clipMode !== 'save'; $('clipOpen').hidden = b.dataset.clipMode !== 'open'; status('');
  }));
  $('clipRandom').addEventListener('click', () => { $('clipSaveId').value = randomId(10); });

  $('clipSaveBtn').addEventListener('click', async () => {
    const id = $('clipSaveId').value.trim(); const text = $('clipText').value; const pw = $('clipSavePw').value;
    if (!id) { $('clipSaveId').value = randomId(10); return status('A random identifier was generated: check it, then press Save again.', 'warn'); }
    const btn = $('clipSaveBtn'); busy(btn, true, { busy: pw ? 'Encrypting & saving…' : 'Saving…', idle: 'Save clip' });
    try {
      const r = await putClip(base(), { id, text, ttlSeconds: parseInt($('clipTtl').value, 10), password: pw, token: token() });
      $('clipOpenId').value = id;
      status(`Saved “${id}”. Expires ${fmtWhen(r.expiresAt)}.${r.protected ? ' Share the password separately.' : ' No password: anyone with the identifier can read it.'}`, 'ok');
      log.info('clip saved', { protected: r.protected });
      toast('Clip saved');
    } catch (e) { log.warn('clip save failed', { status: e.status }); status(explain(e), 'warn'); }
    finally { busy(btn, false, { busy: '', idle: 'Save clip' }); }
  });
  $('clipCopyId').addEventListener('click', () => copyText($('clipSaveId').value.trim()));
  $('clipClearText').addEventListener('click', () => { $('clipText').value = ''; updateCount(); status(''); });

  $('clipOpenBtn').addEventListener('click', async () => {
    const id = $('clipOpenId').value.trim();
    if (!isValidId(id)) return status('Enter the identifier (3-64 characters: letters, digits, - and _).', 'warn');
    const btn = $('clipOpenBtn'); busy(btn, true, { busy: 'Opening…', idle: 'Open clip' });
    $('clipOut').value = ''; $('clipOpenMeta').textContent = '';
    try {
      const r = await getClip(base(), id, $('clipOpenPw').value);
      $('clipOut').value = r.text; $('clipOpenMeta').textContent = `Expires ${fmtWhen(r.expiresAt)} (in ${fmtLeft(r.expiresAt)})${r.protected ? ' · decrypted in your browser' : ''}`;
      status('');
      log.info('clip opened', { protected: r.protected });
    } catch (e) {
      log.warn('clip open failed', { status: e.status, code: e.code });
      status(explain(e), 'warn'); if (e.code === 'PASSWORD_REQUIRED' || /password/i.test(e.message)) $('clipOpenPw').focus();
    } finally { busy(btn, false, { busy: '', idle: 'Open clip' }); }
  });
  $('clipCopyOut').addEventListener('click', () => copyText($('clipOut').value));

  let armed = 0;
  $('clipDeleteBtn').addEventListener('click', async () => {
    const btn = $('clipDeleteBtn');
    if (!armed) { btn.textContent = 'Click again to delete'; armed = setTimeout(() => { armed = 0; btn.textContent = 'Delete clip'; }, 4000); return; }
    clearTimeout(armed); armed = 0; btn.textContent = 'Delete clip';
    const id = $('clipOpenId').value.trim();
    if (!isValidId(id)) return status('Enter the identifier of the clip to delete.', 'warn');
    try { await deleteClip(base(), id, { password: $('clipOpenPw').value, token: token() }); $('clipOut').value = ''; $('clipOpenMeta').textContent = ''; status(`Deleted “${id}”.`, 'ok'); log.info('clip deleted'); toast('Clip deleted'); }
    catch (e) { log.warn('clip delete failed', { status: e.status, code: e.code }); status(explain(e), 'warn'); }
  });
}
