# Decisions Log

Record meaningful decisions so future changes stay consistent. Newest first.

## 2026-12-28 — HTTP status and header reference (DST-33)

### D21: Static local reference data + `textContent`-based DOM rendering
- **Decision:** Store common HTTP status codes (1xx–5xx) and standard request/response/CORS/security headers locally as static data in `app.js`, with zero external network requests, and render filtered results safely using `textContent`.
- **Why:** Keeps the tool completely offline, fast, and aligned with the app's privacy/no-build-step architecture while avoiding XSS risks from HTML string interpolation.
- **Consequence:** Reference updates require editing the static dataset in `app.js`; search, category filtering, and one-click copy all run strictly client-side.
## 2026-12-27 — HMAC generator (DST-36)

### D21: Web Crypto SubtleCrypto HMAC with in-memory keys
- **Decision:** Compute HMAC-SHA256, HMAC-SHA384, and HMAC-SHA512 using `crypto.subtle.importKey` and `crypto.subtle.sign` with hex/base64 output and zero `localStorage`, logging, or network calls.
- **Why:** Native Web Crypto keeps the app zero-dependency and ensures secret keys never leave browser memory.
- **Consequence:** Secret key input uses `type="password"` with `autocomplete="off"` and resets on reload by design.

## 2026-12-26 — Text stats and whitespace tools (DST-44)

### D20: Local single-pane text inspection & transforms
- **Decision:** Compute character, word, line, UTF-8 byte (`TextEncoder`), and line-ending/whitespace stats live on input in a single editable pane with in-place transform buttons.
- **Why:** Keeps quick text cleanup zero-friction and completely local with no storage or network calls.
- **Consequence:** Transforms update the editor directly and immediately refresh stats; users can copy or clear in one click.
## 2026-12-26 — Password generator (DST-35)

### D20: CSPRNG rejection sampling + zero storage/logging/network
- **Decision:** Generate passwords using `crypto.getRandomValues` with rejection sampling (`Uint32Array`) and Fisher-Yates shuffling; never persist password outputs or generator settings in `localStorage`, never log values, and make no network calls.
- **Why:** Eliminates modulo bias and honors strict privacy expectations for sensitive generated credentials.
- **Consequence:** Options reset on full reload by design; copy action uses the existing `copyText` helper only.

## 2026-12-21 — Postman-style API client

### D12: CORS is handled by pluggable transports, not by the page
- **Decision:** `js/transport.js` exposes one `send(resolvedRequest)` contract with four backends: Direct (fetch), Local agent (`agent/dev-studio-agent.mjs`), Browser extension (`extension/`), Custom proxy (`agent/cors-worker.js`). The agent and proxy share one `/send` JSON envelope; the extension relays the same envelope via `postMessage`.
- **Why:** The app is hosted on GitHub Pages; a web page cannot bypass CORS, set forbidden headers or read `Set-Cookie`. Postman solves this with a desktop agent, so a local agent keeps the "data never leaves your machine" promise.
- **Consequence:** Direct stays the default. The agent binds to `127.0.0.1`, requires a token (kept in `sessionStorage`), validates `Host` and an origin allow-list. No default public proxy is shipped; a custom proxy is opt-in and documented as a data-leaves-the-browser path. Browser behaviour for https pages calling `127.0.0.1` (local-network-access prompts, Safari) is **unverified**; check per browser.

### D13: One request model + one resolver; importers are pure modules
- **Decision:** Stored requests stay a flat object (backward compatible with saved data). `js/build-request.js` is the single place that resolves variables/auth/body; Send, Code, Runner and `pm.sendRequest` all use it via `js/exec.js`. cURL/Postman/OpenAPI importers (`js/curl.js`, `js/postman.js`, `js/openapi.js`) are DOM-free and unit-tested in Node.
- **Why:** The old code had two diverging copies of the build logic and untestable parsing inside the UI.
- **Consequence:** Collections became a tree (folders have `type: 'folder'`); legacy flat collections are normalized lazily (ids added). Saved data still lives in `localStorage` (IndexedDB migration is deferred, see ROADMAP).

### D14: Scripts run in a throw-away Worker; imported scripts are disabled
- **Decision:** `pm.*` scripts execute in a Blob Worker with network/storage globals shadowed, a timeout and host-mediated `pm.sendRequest`. Scripts from Postman imports are stored with `enabled: false`.
- **Why:** Imported collections are untrusted code. A Worker has no DOM/storage access, but isolation is best-effort, not a security boundary.
- **Consequence:** Docs state the limits explicitly. The `pm` runtime is one self-contained function (`js/pm.js`) so it can be inlined into the Worker and unit-tested in Node.

### D15: Native ES modules, still no build step
- **Decision:** New logic lives in `js/*.js` imported by `app.js` (D1's "split when it grows"). Pages serves them as-is.
- **Consequence:** Opening `index.html` via `file://` does not work (module scripts); use a local server. This was already true for `type="module"` but is now more visible.

### D3 update
- D3's "no storage beyond theme" and "no network calls" were superseded by D8-D11 (API client). Current rule: tool utilities make no network calls; the API client only talks to URLs the user sends to, via the chosen transport.

## 2026-12-19 — Initial project scaffold

### D1: Static site, no framework/build
- **Decision:** Plain HTML/CSS/vanilla JS (ES module), no React/Vite/npm runtime deps.
- **Why:** Matches the "runs in browser / GitHub Pages / no data leaves machine" goal; minimal maintenance; easy to host and audit.
- **Consequence:** Keep logic simple; split into modules only when `app.js` grows.

### D2: GitHub Pages deployment from `main` root
- **Decision:** Host via GitHub Pages, deploy from branch `main` path `/`. Added `.nojekyll`.
- **Why:** No build step; simplest static hosting; public URL for sharing.
- **Consequence:** `index.html` must remain at repo root; avoid Jekyll-processed paths issues.

### D3: Client-side only / privacy
- **Decision:** No network calls for tool operations; no analytics; no data storage beyond local theme/tool preference in `localStorage`.
- **Why:** Developer utilities often handle sensitive data (tokens, payloads). Local-only is the trust model.
- **Consequence:** Features that need network (e.g. real API client) are out of scope unless explicitly opt-in and clearly labeled.

### D4: JWT decode-only (no signature verification)
- **Decision:** Decode header/payload and show expiry; do not verify signatures.
- **Why:** Verification requires secret/key handling and algorithm support; easy to misuse. Decode-only covers the common debugging need.
- **Consequence:** UI states "Signature is not verified". Verification can be added later as an explicit opt-in tool.

### D5: Hash = SHA family via Web Crypto
- **Decision:** Use `crypto.subtle.digest` for SHA-1/256/384/512.
- **Why:** Native, fast, no dependency.
- **Consequence:** MD5/non-WebCrypto hashes would need a small JS implementation or library; defer until requested.

### D6: Tool UI pattern
- **Decision:** One sidebar nav item per tool; one `<section class="tool" id="tool-...">` per tool; shared helpers (`$`, `setStatus`, `toast`, `copyText`, `safe`).
- **Why:** Consistent, easy to add tools without touching unrelated ones.
- **Consequence:** New tools follow the same pattern; keep IDs/naming consistent (`<tool>In/Out/Meta`).

### D7: Repo/docs structure for AI continuity
- **Decision:** Maintain `docs/PROJECT_CONTEXT.md`, `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/WORKLOG.md`.
- **Why:** User requested durable context so any AI can understand what exists, what was decided, and what's next.
- **Consequence:** Update docs as part of each meaningful change.

### D8: API response state is in-memory and unfiltered
- **Decision:** Keep latest response body, headers, status, and timing in module-scoped variables; filtering reads those variables without mutating them.
- **Why:** Rendered/filtered text is not a reliable source of truth, and missing state caused runtime errors after the compact UI rewrite.
- **Consequence:** State lasts for the current page session only; clear/new sends replace it, and stale responses are guarded by D9.

### D9: API requests use token + tab guards
- **Decision:** Each send increments a request token and records the active tab; cancellation/timeout/tab changes invalidate the token, and late responses must match both token and tab before updating state.
- **Why:** `AbortController` does not guarantee an already-resolving fetch stops immediately, and switching request tabs can otherwise let an old response overwrite a newer view.
- **Consequence:** Canceled, timeout, network/CORS, and success states have distinct status hints and pills; response state is cleared when switching, closing, duplicating, or creating tabs.

### D10: Response body is rendered as a capped preview
- **Decision:** Read response as `ArrayBuffer`, detect JSON/text/binary/no-body states, keep raw bytes for download, and render a capped text preview with Pretty/Raw only for JSON.
- **Why:** Large or binary bodies can freeze the UI, and browser fetch can hide headers or omit bodies for HEAD/204/CORS-limited responses.
- **Consequence:** The viewer shows explicit state notes and consistent metadata pills; very large bodies require “Show more” or download instead of full eager rendering.

### D11: API secrets are redacted in persisted data by default (superseded by D16)
- **Decision:** Redact auth secrets and sensitive headers when saving history/collections/request tabs/exports unless the user explicitly opts into raw-secret storage; provide a local clear-data action.
- **Why:** localStorage persists on shared browsers and exports are easy to share accidentally; secrets should not be stored by default.
- **Consequence:** Restoring a redacted request may require re-entering secrets; raw storage is explicit and browser-local only.

### D16: Secret redaction is removed; persisted data keeps values as typed
- **Decision:** Remove the `[REDACTED]` masking of auth secrets and sensitive headers in history, collections, request tabs and exports, the opt-in "Store/export raw secrets" toggle, and the send-time guard that blocked requests containing the placeholder. Supersedes D11. The clear-data action stays.
- **Why:** Requested by the owner: masked values made saved requests unusable until secrets were re-entered.
- **Consequence:** Credentials are stored in plain text in this browser's localStorage and are included in exports and Postman/Dev Studio data files, so exports must be treated as secret. Values already saved as `[REDACTED]` before this change are now sent literally and must be re-entered once. Debug-log redaction (`js/log.js`) is unrelated and unchanged.

### D17: Default transport is the hosted proxy
- **Decision:** `DEFAULT_TRANSPORT` is now `mode: 'proxy'` with `proxyUrl` set to the project's Cloudflare Worker (`agent/cors-worker.js`, deployed from `agent/wrangler.jsonc`), instead of `direct`.
- **Why:** Requested by the owner so the hosted app works without CORS errors out of the box.
- **Consequence:** For anyone with no saved transport settings, request data (including auth headers) passes through the owner's Worker and counts against its Cloudflare quota; the Worker only accepts the configured origins. It cannot reach internal/private hosts, so those need the local agent. Saved settings still override the default. The smoke test pins `direct` because it mocks `fetch`.

### D18: Optional proxy token, session-scoped
- **Decision:** The Custom proxy transport has an optional token field sent as `x-dsa-token`; the Worker enforces it only when its `PROXY_TOKEN` secret is set. Like the agent token it lives in `sessionStorage`, never `localStorage`. The Worker compares tokens in constant time.
- **Why:** The Origin check alone does not stop non-browser clients from using the hosted proxy; a token does.
- **Consequence:** Once `PROXY_TOKEN` is set on the Worker, the default hosted proxy only works for people who enter the token, and it must be re-entered each browser session. The token is a shared secret visible to anyone using the page, so it limits casual abuse rather than acting as per-user auth.

### D19: Global Clipboard on the existing Worker with Cloudflare KV
- **Decision:** `agent/cors-worker.js` also serves `/clip/:id` (PUT create, GET read, GET `/meta`, DELETE) backed by a KV namespace bound as `CLIPS`; without the binding it returns 503. Expiry uses KV `expirationTtl` (60 s-7 days). Max 100 KB. Identifiers are `[A-Za-z0-9_-]{3,64}` and cannot be overwritten (409). Creating and deleting require `PROXY_TOKEN` when it is set; reading needs only the identifier (plus the password for protected clips).
- **Password model:** one PBKDF2-SHA256 run (600,000 iterations) in the browser yields an AES-GCM key and a separate auth token. The Worker stores only ciphertext and SHA-256 of the auth token, so it never sees the password or text, and it refuses to return ciphertext without a matching auth header. Unprotected clips are stored as plain text and are readable by anyone who knows the identifier.
- **Why:** The app is static, so a global clipboard needs server storage; the Worker already exists, avoids a second Cloudflare project, and KV has built-in expiry.
- **Consequence:** Needs a KV namespace (see README). KV is eventually consistent, so a new clip may take time to appear in other regions (unverified). A lost password cannot be recovered. Short or guessable identifiers on unprotected clips are effectively public. There is no per-IP rate limiting: abuse is limited by the proxy token, the size cap and your KV quota.
