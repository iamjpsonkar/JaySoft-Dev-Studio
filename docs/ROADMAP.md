# Roadmap / Future Work

Prioritized backlog. Move items to `FEATURES.md` when shipped and note in `WORKLOG.md`.

## Next (high value)
- [ ] **YAML ↔ JSON** converter/formatter
- [ ] **Unix/cron helper** — cron expression explainer + next runs
- [ ] **Number/base converter** — dec/hex/bin/oct
- [ ] **Color converter** — hex/rgb/hsl + contrast preview
- [ ] **Text diff** — plain text/line diff (like JSON diff but for text)
- [ ] **JWT verify** (optional) — HMAC/PEM signature verification with clear "local only" warning
- [ ] **HMAC generator** (SHA-256/512) + optional MD5 (via JS lib or WASM) if needed

## Nice to have
- [ ] File upload / drag-drop input and download output as file
- [ ] Shareable state via URL hash (careful: size limits; never include secrets by default)
- [ ] SQL formatter / minifier
- [ ] XML/HTML formatter
- [ ] Markdown preview
- [ ] QR code generator (local)
- [x] Password/random string generator (#35)
- [ ] Image-to-base64 / base64-to-image preview
- [x] Line/word/char counter + whitespace tools (#44)
- [ ] Persistent per-tool input (opt-in) with clear privacy note
- [x] Timestamp/timezone formatter and parser (#37)

## Quality / platform
- [x] Fix API response state regressions from compact UI work (#1) — response body/headers/status/time now feed filter/tests; side toggle persists
- [x] Add API request lifecycle (#2) — loading/cancel states, AbortController, and stale-response/tab guards
- [x] Harden API response viewer (#3) — preview cap/show-more, Pretty/Raw JSON, no-body/binary/CORS states, consistent metadata
- [x] Persisted API data (#4) — clear-data action. Secret redaction was added, then removed (D16)
- [x] Add automated smoke/regression tests (#5) — one-command local no-network Playwright suite + `npm test`
- [x] Add Home/landing page (#53) — default local-first landing view with quick tool links; hash deep-links preserved
- [x] Postman-style API workbench, cURL/Postman/OpenAPI import, folders, runner, `pm.*` scripts, transports (this branch)
- [ ] Move collections/history/responses from `localStorage` to IndexedDB (5 MB cap) with migration
- [ ] API auth: Digest, AWS SigV4, OAuth2 authorization-code + PKCE
- [ ] OpenAPI YAML import (needs a small YAML parser), Postman v1 / Insomnia / HAR import
- [ ] Verify local-agent behaviour on https pages in Chrome/Firefox/Safari (local network access prompts); publish the extension
- [ ] Response timing breakdown, save response as example, syntax highlighting, search-in-response
- [x] LICENSE (MIT), CI workflow (`.github/workflows/ci.yml`: lint + unit + Chromium smoke), ESLint config (`npm run lint` needs eslint 8.57+/9; locally `ESLINT_USE_FLAT_CONFIG=true eslint .` works on 8.48)
- [ ] Run CI smoke tests in Firefox and WebKit too (the suite is Chromium-only today)
- [ ] PWA/offline manifest (optional)
- [ ] Accessibility pass (focus order, ARIA labels review, contrast)
- [ ] Split `app.js` into per-tool modules when it grows

## Ideas (untriaged)
- [ ] JSONPath evaluator
- [ ] CIDR/IP/subnet calculator
- [ ] Semver comparator
- [ ] Chmod calculator
- [ ] Escape/unescape (Java/JS/SQL strings)
