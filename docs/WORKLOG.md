# Worklog

Newest first. Record what was done, verification, and the current/next state.

## 2026-12-28 — DST-33: HTTP status and header reference (D21)
- Added **HTTP Status & Header Reference** (`index.html`, `app.js`) providing a searchable offline reference for common HTTP status codes (1xx–5xx) and standard request/response/CORS/security headers with category filtering, one-click copy, and safe `textContent`-based DOM rendering.
- Updated `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md` (D21), and `docs/WORKLOG.md`.
- Verified with `node --check app.js` and `npm run test:unit` (52/52 pass).
## 2026-12-27 — Issue #36: HMAC generator (D21)
- Added **HMAC Generator** under `Generate / Crypto` (`index.html`, `app.js`) supporting HMAC-SHA256, HMAC-SHA384, and HMAC-SHA512 via Web Crypto API with hex/base64 output and per-algorithm copy.
- Kept keys and messages strictly in memory with zero persistence, logging, or network calls.
- Updated `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md` (D21), and `docs/WORKLOG.md`.
- Verified with `node --check app.js`, RFC HMAC-SHA256 vector check, and `npm run test:unit` (52/52 pass).

## 2026-12-26 — Issue #44: Text stats and whitespace tools (D20)
- Added **Text Stats & Whitespace** under `Text / Time` (`index.html`, `app.js`) with live character, word, line, UTF-8 byte, line-ending (LF/CRLF/Mixed), tab, blank-line, and edge-space counters.
- Added whitespace cleanup transforms (trim lines, collapse spaces, remove blank lines, normalize LF/CRLF, tabs ↔ 2 spaces) plus copy and clear controls.
- Updated `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md` (D20), and `docs/WORKLOG.md`.
- Verified with `node --check app.js` and `npm run test:unit` (52/52 pass).
## 2026-12-26 — Issue #35: Password/random string generator (D20)
- Added **Password Generator** under `Generate / Crypto` (`index.html`, `app.js`) using `crypto.getRandomValues` with rejection sampling and Fisher-Yates shuffle guaranteeing at least one character from each enabled set when `length >= sets.length`.
- Added length controls (4–128 synced slider/input), uppercase/lowercase/digits/symbols toggles, exclude ambiguous (`O, 0, I, l, 1, |`), regenerate/copy/clear, and in-memory entropy readout with zero storage, logging, or network calls.
- Updated `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md` (D20), and `docs/WORKLOG.md`.
- Verified with `node --check app.js` and `npm run test:unit`.

## 2026-12-21 — Global Clipboard tool (D19)
- New tool (nav: Network → Global Clipboard): `js/clip.js` (crypto + client), `js/clip-ui.js` (UI), `/clip` routes in `agent/cors-worker.js`. Unit tests 52 (Node 18 and 22) cover crypto, validation, TTL, token gating, encrypted-at-rest and the client+Worker flow with a fake KV; smoke test covers the UI with an in-page fake backend.
- **Not verified:** the real Cloudflare KV binding and deploy (needs the namespace created and bound; see README).

## 2026-12-21 — Proxy token field (D18)
- Added the proxy token input (session-scoped), `x-dsa-token` on proxy sends, constant-time token compare in the Worker. Unit tests: 43; smoke covers the field and storage.

## 2026-12-21 — Pane layout switcher + agent download
- Request / Split / Response buttons in the API client status bar (persisted in `devstudio.api.split`); Local agent settings now have a download link for `agent/dev-studio-agent.mjs`. Smoke test covers both. Verified the downloaded file is byte-identical to the repo copy.

## 2026-12-21 — Default transport = hosted proxy (D17)
- `DEFAULT_TRANSPORT` now uses the Cloudflare Worker proxy; added a unit test for defaults vs saved settings; smoke test pins `direct`. Unit tests: 41.

## 2026-12-21 — Remove secret redaction (D16)
- Removed `[REDACTED]` masking on save/export, the opt-in raw-secrets toggle, the startup scrub, the `secretsRedacted` export flag and the send guard (`findRedacted`). Kept the request-shape normalizer (renamed `normalizeRequestForStorage`). Removed the guard unit test and smoke assertions.
- Existing `[REDACTED]` values already in localStorage are not migrated; re-enter them once.

## 2026-12-21 — UI overhaul + Postman-style API client (single branch)

### Done
- Plan: see D12-D15 in `DECISIONS.md`. Implemented in one branch on request ("go all in one") instead of one issue per phase, so this deviates from the one-issue-per-branch rule in `AGENTS.md`; the branch name is a placeholder to be renamed to the real `DST-<n>`.
- UI: spacing tokens, compact tool headers, tighter app bar; API client rebuilt as a 3-zone workbench (rail, collections/history/env/cookies panel, request builder + resizable response pane, status bar); modal dialogs replace `prompt()`/`confirm()`.
- Import: cURL (URL-bar paste + dialog), Postman v2.x, Postman environments, OpenAPI 3/Swagger 2 JSON; export Postman v2.1.
- Collections: nested folders, drag-and-drop, per-node auth/variables/scripts, runner with data files.
- Scripts: `pm.*` subset in a Worker; imported scripts disabled by default.
- Transports: Direct, local agent, MV3 extension, custom proxy (D12).
- Fixes found on the way: multipart `formdata` was sent urlencoded; send/code-gen logic was duplicated; header/param edits were not synced into the active tab; search icon overlapped placeholder; smoke test had hardcoded Linux paths.
- Tests: 35 unit tests (Node 18 and 22) + extended Playwright smoke suite (layout, splitter, cURL paste, import, folders, scripts, runner, agent + extension transports, responsive).

### Follow-up polish (same branch)
- Block sends that still contain the `[REDACTED]` placeholder; clearer "server down or CORS" message + one-click local-agent switch with detection; unresolved-variable hint; history search; Preview tab; Ctrl/Cmd+Enter / Ctrl/Cmd+S; LICENSE; ESLint config (found and removed dead code); GitHub Actions CI. Unit tests: 37.
- Deliberately skipped: a Content-Security-Policy (the script runtime needs `unsafe-eval`, which would defeat most of its value), IndexedDB migration, Digest/SigV4/PKCE, WebSocket/SSE, PWA, split of `app.js`.

### Not done / unverified
- IndexedDB migration, Digest/SigV4/PKCE auth, YAML OpenAPI, response Preview tab (see ROADMAP).
- The extension and the agent against a real hosted (https) page were **not** exercised in a real browser here; the agent is covered by an automated Node test against a local server, the extension only by a protocol-level fake in the smoke test.

### Next
- Create the GitHub issue, rename the branch, open the PR; try the agent/extension from the GitHub Pages origin in Chrome, Firefox and Safari.

## 2026-12-19 — v0.1 scaffold, core tools, repo + Pages

### Done
- Created project `JaySoft-Dev-Studio` (static HTML/CSS/JS, no build).
- Implemented core utilities:
  - Base64 encode/decode (UTF-8 safe)
  - URL encode/decode + query param parse
  - HTML entity encode/decode
  - JWT decode (header/payload, exp/iat/nbf display, no signature verify)
  - JSON pretty/minify/validate/sort-keys
  - JSON structural diff
  - CSV ↔ JSON
  - UUID v4 / ULID generator
  - SHA-1/256/384/512 hash (Web Crypto)
  - Regex tester (g/i/m, groups/named groups)
  - Epoch ↔ date converter
  - Case/slug converter
  - Lorem ipsum generator
- Added theme toggle (auto/light/dark), tool search/filter, copy/status/toast UX.
- Added docs for AI continuity: `docs/PROJECT_CONTEXT.md`, `FEATURES.md`, `ROADMAP.md`, `DECISIONS.md`, `WORKLOG.md`.
- Initialized git repo, committed, pushed to `github.com/iamjpsonkar/JaySoft-Dev-Studio` (main).
- Enabled GitHub Pages (main / root). Live URL: https://iamjpsonkar.github.io/JaySoft-Dev-Studio/

### Verification
- Local smoke test via Playwright (headless Chromium) against `http://127.0.0.1:4174/` covering: Base64 round-trip, URL encode/decode, JSON sort/minify, JSON diff, JWT decode, UUID generation, SHA-256 hash, regex match, epoch conversion, CSV<->JSON, case converter, tool filter. (Run during dev; see commit history for code.)

### Current status
- v0.1 is deployed on `main` and GitHub Pages enabled.
- Working tree should be clean after docs commit.

### Next
- Commit docs.
- Add a `LICENSE` (MIT) file.
- Consider next roadmap items (YAML↔JSON, text diff, number/base converter, cron helper).
- Add automated smoke test script (Playwright) under a `tests/` or `scripts/` folder.

## 2026-12-19 — compact workbench UI + API client enhancements

### Done
- Reworked `studio.css` into a compact, full-screen developer workbench: narrower sidebar, tighter 4/8px spacing grid, stable 34px controls, connected workspace tabs, restrained hover/press motion, reduced-motion support, tabular numerals, and responsive density.
- Wired previously placeholder API UI: code language selector (cURL / JS fetch / Python), response line filter, and simple tests tab (status/time/body/header/JSON assertions) with pass/fail results.
- Fixed clipboard fallback so a “Copied” toast only appears when the copy command succeeds (commit `08a3a20`).
- Local smoke test via Playwright/headless Chromium at `http://127.0.0.1:4186/`: workspace tabs opened (`JSON Format`, `API Client`), API tab/controls visible, added test row, generated fetch snippet, no page errors.

### Current status
- UI/docs/workspace changes are pending commit; live GitHub Pages still needs push.

### Next
- Commit and push the compact UI + API enhancements.
- Consider adding persisted layout density toggle and automated regression smoke tests.

## 2026-12-19 — Issue backlog and mandatory workflow

### Done
- Created 47 GitHub issues (`#1`–`#47`) covering API regressions, UI/accessibility, quality/platform work, and new local tools.
- Added tracking labels: `ui-ux`, `api-client`, `dev-tool`, `testing`, `privacy-security`, `platform`.
- Added `AGENTS.md` with the mandatory issue workflow: one issue per `DST-<issue-no>` branch cut from `main`, no issue commits/pushes to `main`/`master`, and commit subjects formatted as `ID: DST-<issue-no>; DONE: <percent>%; HOURSE: <hours>; <one-line summary>` followed by a proper paragraph.
- Updated `docs/PROJECT_CONTEXT.md` to point to `AGENTS.md` and the new branch/commit rules.

### Current status
- Issue `#1` completed on branch `DST-1`; response state, byte formatting, response filtering, simple tests, and the side-panel toggle are implemented and smoke-tested.
- `node --check app.js` passes; Playwright smoke test covered mocked send, status/byte pills, filtering, tests reading response state, side toggle, persistence, and page errors.

### Next
- Moved to issue `#2` on branch `DST-2`; see section below.

## 2026-12-19 — Issue #2 request lifecycle

### Done
- Pulled merged PR #48 into `main` and created `DST-2`.
- Added disabled/loading Send state, a Cancel button backed by `AbortController`, and distinct status hints/pills for canceled, timeout, network/CORS, and successful responses.
- Added request-token and active-tab guards so aborted or superseded responses cannot overwrite the current view.
- Cleared response state when switching, closing, duplicating, or creating API request tabs.

### Current status
- Issue `#2` completed on branch `DST-2`; `node --check app.js` and a Playwright smoke test pass.

### Next
- Moved to issue `#3` on branch `DST-3`; see section below.

## 2026-12-20 — Issue #3 response viewer hardening

### Done
- Pulled merged PR #49 into `main` and created `DST-3`.
- Capped rendered response previews with a “Show more” escape hatch and kept raw bytes available for download.
- Added JSON Pretty/Raw toggle and explicit no-body/HEAD/204, binary/unsupported, and CORS-limited header states.
- Kept status, time, size, and content-type metadata consistent across response states.

### Current status
- Issue `#3` completed on branch `DST-3`; `node --check app.js` and a Playwright smoke test pass.

### Next
- Moved to issue `#4` on branch `DST-4`; see section below.

## 2026-12-20 — Issue #4 redact persisted API secrets

### Done
- Pulled merged PR #50 into `main` and created `DST-4`.
- Redacted auth secrets and sensitive headers in saved history, collections, request tabs, and exports by default.
- Added explicit opt-in raw-secret storage and a one-click "Clear API data" action.
- Documented localStorage behavior and removal in README and the API Env panel.

### Current status
- Issue `#4` completed on branch `DST-4`; `node --check app.js` and a Playwright smoke test pass.

### Next
- Moved to issue `#5` (`[Quality] Add one-command automated smoke/regression tests`) on branch `DST-5`; see section below.

## 2026-12-20 — Issue #5 automated smoke/regression tests

### Done
- Pulled merged PR #51 into `main` and created `DST-5`.
- Added `tests/smoke.mjs`: local static server + mocked `fetch` Playwright smoke suite covering Base64, URL, JSON format/validate/sort/diff, JWT decode, UUID/ULID, hash, regex, epoch, CSV↔JSON, case, lorem, and API client mocked send/history/tabs/error/cancel flows.
- Added `package.json` `npm test` command and documented local/CI run notes in README.

### Current status
- Issue `#5` completed on branch `DST-5`; `npm test` / `node tests/smoke.mjs` pass locally.

### Next
- Opened PR for #5 and merged; created Home/landing page issue #53 and implementing on `DST-6`.

## 2026-12-20 — Issue #53 Home/landing page

### Done
- Created issue #53 for a Home/landing page and started `DST-6` from updated `main`.
- Added a Home tool/view with project intro, local-only/privacy note, quick-start actions, and tool cards; made it the default landing view while preserving hash deep-links.

### Current status
- Issue #53 implemented locally on `DST-6`; `node --check app.js` and `npm test` pass.

### Next
- Commit/push DST-6, open PR, review/merge, then continue backlog (next open issue after #53).
