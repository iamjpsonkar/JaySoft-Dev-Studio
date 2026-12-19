# Worklog

Newest first. Record what was done, verification, and the current/next state.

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
