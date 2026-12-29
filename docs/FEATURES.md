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
- [x] **Password / Random String** — CSPRNG (`crypto.getRandomValues`) with rejection sampling, length (4–128), upper/lower/digits/symbols, ambiguous-character exclusion (`O, 0, I, l, 1, |`), regenerate/copy/clear; zero storage, logging, or network calls
- [x] **HMAC Generator** — local HMAC-SHA256 / SHA-384 / SHA-512 via Web Crypto API with hex/base64 output and per-value copy; keys and messages stay in memory only

### Text / Time
- [x] **Regex Tester** — JS RegExp with `g/i/m` flags, match list with index/groups/named groups
- [x] **Epoch / Time** — now, epoch↔date conversion, shows local/UTC/seconds/ms/relative
- [x] **Case / Slug** — lowercase/UPPER/Title/camel/Pascal/snake/SCREAMING_SNAKE/kebab/dot/slug + per-row copy
- [x] **Lorem Ipsum** — generate N paragraphs, copy/clear
- [x] **Text Stats & Whitespace** — live character/word/line/UTF-8 byte counts, line-ending & whitespace inspection, trim/collapse/remove-blank-lines/LF-CRLF/tabs-spaces transforms, copy/clear
- [x] **HTTP Status & Header Reference** — searchable offline reference for common HTTP status codes (1xx–5xx) and standard request/response/CORS/security headers with category filtering and one-click copy
## Known limitations / non-goals (current)
- JWT signature verification not implemented (no secret/key input; decode-only).
- No YAML/XML/TOML formatting yet.
- No file upload/download for the simple tools (paste/copy workflow only; the API client supports file bodies and response download).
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
- [x] Global Clipboard tool: share text by identifier through the Worker (`/clip`, Cloudflare KV) with expiry (5 min-7 days, KV TTL), optional password (AES-GCM in the browser, server-side verifier), 100 KB limit; creating/deleting needs the proxy token when the Worker sets one (D19)
- [x] API client pane layout: Request / Split / Response switcher in the status bar (hide either pane; remembered), plus "Download agent script" in the Local agent transport settings
- [x] API storage controls: one-click local API data clear. Saved/exported data keeps values as typed (no secret redaction; see D16)
- [x] Compact UI: shared spacing tokens, one-line tool headers, tighter app bar
- [x] **API workbench layout** (Postman-style): icon rail + collections/history/env/cookies panel, request tabs, single request line, resizable response pane (dock bottom/right, persisted), status bar with transport + env, responsive drawer layout
- [x] **cURL import**: paste into the URL bar or Import dialog (quotes, `$'..'`, continuations, Windows cmd, common flags; warnings for anything ignored)
- [x] **Postman v2.x / OpenAPI 3 + Swagger 2 (JSON) import**, Postman collection/environment export
- [x] **Collections with nested folders**: drag-and-drop move, rename/duplicate/delete, search, per-collection/folder auth, variables and scripts (inherit request > folder > collection); modal dialogs instead of `prompt()`
- [x] **Variables**: globals < collection < environment < local scopes, dynamic `{{$guid}}`/`{{$timestamp}}`/`{{$randomInt}}`
- [x] **Auth**: none / inherit / bearer / basic / API key (header or query) / OAuth 2.0 access token + client-credentials & password token helper
- [x] **Bodies**: JSON, text, urlencoded, real multipart (text + file parts), GraphQL, binary file
- [x] **Scripts**: pre-request + test scripts with a `pm.*` subset in a sandboxed Worker; imported scripts disabled by default; console + test results tabs
- [x] **Collection Runner**: collection/folder, iterations, delay, stop-on-failure, CSV/JSON data file, `pm.setNextRequest`, exportable results
- [x] **Transports** to work around CORS: Direct, Local agent (`agent/`), Browser extension (`extension/`), custom proxy (`agent/cors-worker.js`, the default transport; see D17)
- [x] Cookie jar (agent transport), response Cookies / Test results / Console tabs

- [x] Safety/UX: unresolved `{{vars}}` hint under the URL bar; opaque network errors offer a one-click switch to the local agent (with agent detection)
- [x] Response **Preview** tab (HTML in a script-less, network-less sandboxed iframe; common images), history search, `Ctrl/Cmd+Enter` send and `Ctrl/Cmd+S` save
