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
- [ ] "Copy as curl" / simple request builder (no actual requests sent unless explicitly added)
- [ ] SQL formatter / minifier
- [ ] XML/HTML formatter
- [ ] Markdown preview
- [ ] QR code generator (local)
- [ ] Password/random string generator
- [ ] Image-to-base64 / base64-to-image preview
- [ ] Line/word/char counter + whitespace tools
- [ ] Persistent per-tool input (opt-in) with clear privacy note

## Quality / platform
- [x] Fix API response state regressions from compact UI work (#1) — response body/headers/status/time now feed filter/tests; side toggle persists
- [x] Add API request lifecycle (#2) — loading/cancel states, AbortController, and stale-response/tab guards
- [x] Harden API response viewer (#3) — preview cap/show-more, Pretty/Raw JSON, no-body/binary/CORS states, consistent metadata
- [x] Redact persisted API secrets by default (#4) — masked history/collections/tabs/exports, opt-in raw storage, clear-data action
- [x] Add automated smoke/regression tests (#5) — one-command local no-network Playwright suite + `npm test`
- [x] Add Home/landing page (#53) — default local-first landing view with quick tool links; hash deep-links preserved
- [ ] Add `LICENSE` file (MIT stated in README)
- [ ] PWA/offline manifest (optional)
- [ ] Accessibility pass (focus order, ARIA labels review, contrast)
- [ ] Split `app.js` into per-tool modules when it grows

## Ideas (untriaged)
- [ ] JSONPath evaluator
- [ ] CIDR/IP/subnet calculator
- [ ] Semver comparator
- [ ] Chmod calculator
- [ ] Escape/unescape (Java/JS/SQL strings)
