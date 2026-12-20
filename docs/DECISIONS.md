# Decisions Log

Record meaningful decisions so future changes stay consistent. Newest first.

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

### D11: API secrets are redacted in persisted data by default
- **Decision:** Redact auth secrets and sensitive headers when saving history/collections/request tabs/exports unless the user explicitly opts into raw-secret storage; provide a local clear-data action.
- **Why:** localStorage persists on shared browsers and exports are easy to share accidentally; secrets should not be stored by default.
- **Consequence:** Restoring a redacted request may require re-entering secrets; raw storage is explicit and browser-local only.
