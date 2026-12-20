# Features (Current)

Status legend: `[x]` implemented, `[ ]` planned (see ROADMAP)

## Platform
- [x] Static single-page app, no build step, no runtime dependencies
- [x] Works locally (open file via local server) and on GitHub Pages
- [x] Light / Dark / Auto theme toggle (persisted in `localStorage`)
- [x] Sidebar tool navigation + tool search/filter
- [x] Copy-to-clipboard actions and status/toast feedback
- [x] Runs fully client-side; no network calls for tool operations

## Tools

### Encode / Decode
- [x] **Base64** — UTF-8 safe encode/decode, swap, copy, clear
- [x] **URL Encode/Decode** — encode component, encode full URI, decode, parse query params to JSON, swap/copy/clear
- [x] **HTML Entities** — encode/decode HTML special chars, swap/copy/clear
- [x] **JWT Decode** — decode header & payload (base64url), show `exp/iat/nbf` timestamps and expiry status; signature NOT verified (by design)

### Format / Data
- [x] **JSON Format/Validate** — pretty print, minify, validate (type/size summary), sort keys recursively, copy/clear
- [x] **JSON Diff** — structural diff of two JSON values (add/remove/change/type mismatch) with path + values
- [x] **CSV ↔ JSON** — CSV to JSON (header row option) and JSON array to CSV; handles quoted fields

### Generate / Crypto
- [x] **UUID / ULID** — generate N (1-200) UUID v4 or ULID-like sortable IDs, copy/clear
- [x] **Hash** — SHA-1 / SHA-256 / SHA-384 / SHA-512 via Web Crypto API, per-value copy

### Text / Time
- [x] **Regex Tester** — JS RegExp with `g/i/m` flags, match list with index/groups/named groups
- [x] **Epoch / Time** — now, epoch↔date conversion, shows local/UTC/seconds/ms/relative
- [x] **Case / Slug** — lowercase/UPPER/Title/camel/Pascal/snake/SCREAMING_SNAKE/kebab/dot/slug + per-row copy
- [x] **Lorem Ipsum** — generate N paragraphs, copy/clear

## Known limitations / non-goals (current)
- JWT signature verification not implemented (no secret/key input; decode-only).
- No YAML/XML/TOML formatting yet.
- No file upload/download (paste/copy workflow only).
- No shareable-permalink state.
- Hash supports SHA family only (no MD5/HMAC yet).
- Regex uses JavaScript engine semantics (not PCRE).

## UI / Workspace
- [x] Home/landing page with local-only privacy note and quick links to popular tools (default entry; deep links still work)
- [x] Open tools as persistent, closable workspace tabs (localStorage)
- [x] Customizable workbench: hide/resize sidebar, reorder/collapse nav groups, hide/resize split panes
- [x] Compact, full-screen layout with dense controls, subtle transitions, and connected tab surfaces
- [x] API client with request tabs, history, collections, environments, import/export, code snippets (cURL/fetch/Python), response filtering, and simple response tests (filter/tests read latest in-memory response; side-panel toggle persists)
- [x] API request lifecycle: disabled/loading Send, Cancel via AbortController, distinct canceled/timeout/network/success states, and stale-response guards across tab switches
- [x] API response viewer hardening: capped preview with Show more/download, JSON Pretty/Raw toggle, explicit no-body/HEAD/204/binary/CORS-header states, and consistent status/time/size/type metadata
- [x] API privacy/storage controls: redact sensitive auth/headers in saved history/collections/tabs/exports by default, opt-in raw-secrets storage, and one-click local API data clear

