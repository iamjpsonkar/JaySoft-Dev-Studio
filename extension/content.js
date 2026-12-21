// Relays window.postMessage <-> extension background for the Dev Studio page. Only accepts messages from the page itself.
(() => {
  document.documentElement.dataset.devstudioBridge = '1';
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'devstudio-page' || typeof msg.id !== 'string') return;
    const reply = (payload) => window.postMessage({ source: 'devstudio-bridge', id: msg.id, ...payload }, location.origin);
    if (msg.type === 'ping') { reply({ ok: true, version: chrome.runtime.getManifest().version }); return; }
    if (msg.type !== 'send') return;
    chrome.runtime.sendMessage({ type: 'send', spec: msg.spec }, (res) => {
      if (chrome.runtime.lastError) reply({ ok: false, error: chrome.runtime.lastError.message });
      else reply(res || { ok: false, error: 'No response from extension' });
    });
  });
})();
