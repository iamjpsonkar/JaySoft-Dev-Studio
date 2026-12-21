# Project Context (AI / Maintainer Entry Point)

> Read this file first. It explains what this project is, how it is structured, and where to find status/plans/decisions.

## What this project is
**JaySoft Dev Studio** is a static, browser-based collection of everyday developer utilities (encode/decode, format/validate, convert, hash, regex, time, text helpers). It runs entirely in the browser — no backend, no data leaves the user's machine.

- Repo: `iamjpsonkar/JaySoft-Dev-Studio`
- Live (GitHub Pages): https://iamjpsonkar.github.io/JaySoft-Dev-Studio/
- Local run: open `index.html` or `python3 -m http.server 4174`
- Stack: plain HTML + CSS + vanilla JS (native ES modules). No build step, no framework, no runtime npm dependencies.

## Repo structure
```
.
├── AGENTS.md         # Mandatory issue branch/commit workflow (read first)
├── index.html        # UI shell: sidebar + tool sections
├── app.js            # Tool logic + API client wiring (entry module, imports js/*)
├── js/               # Pure/testable modules: curl, postman, openapi, import, build-request, exec, runner,
│                     #   pm (script runtime), script-runner (Worker), transport, cookies, log; api-ui (dialogs/tree)
├── agent/            # Local agent (Node) + Cloudflare Worker CORS proxy template
├── extension/        # MV3 browser extension bridge (optional CORS transport)
├── tests/            # unit/*.test.mjs (node --test) + smoke.mjs (Playwright)
├── studio.css        # Styles (light/dark theme, responsive)
├── icons/            # App icons
├── README.md         # User-facing overview
├── .nojekyll         # Disable Jekyll processing for GitHub Pages
└── docs/
    ├── PROJECT_CONTEXT.md  # This file
    ├── FEATURES.md         # What is implemented now
    ├── ROADMAP.md          # Planned / future work
    ├── DECISIONS.md        # Past decisions and rationale
    └── WORKLOG.md          # What was done and current status
```

## How to work on this project
1. Read `AGENTS.md` first. It contains the **mandatory** branch, commit, and push workflow for every issue.
2. Read this file, then `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/WORKLOG.md`.
3. Work one GitHub issue at a time on its own `DST-<issue-no>` branch cut from up-to-date `main`.
4. Never commit or push issue work directly to `main` / `master`; push only to `DST-<issue-no>`.
5. Every commit subject must be:
   `ID: DST-<issue-no>; DONE: <percent>%; HOURSE: <hours>; <one-line summary>`
   followed by a blank line and a proper explanatory paragraph.
6. Keep changes simple and dependency-free (static site).
7. After adding/changing a tool:
   - update `index.html` (nav item + tool section), `app.js` (logic), `studio.css` only if needed
   - update `docs/FEATURES.md` and `docs/WORKLOG.md`
   - record any meaningful choice in `docs/DECISIONS.md`
   - move completed roadmap items / add new ones in `docs/ROADMAP.md`
8. Verify with `npm run test:unit` and `npm run test:smoke` (and by serving locally: `python3 -m http.server 4174`).
9. Open a pull request from `DST-<issue-no>` back to `main` after verification.

## Conventions
- No external runtime dependencies/CDNs; everything works offline once loaded.
- Never send user input to any server.
- Prefer small, readable, vanilla JS functions per tool.
- UI pattern: sidebar nav (`data-tool`) -> `<section id="tool-...">`; each tool has inputs, action buttons, output, copy/clear, and status/toast feedback.
- Keep accessibility basics: labels, aria-live for status, keyboard-focusable controls.

## Current status (summary)
- v0.1 initial scaffold + core utilities implemented and deployed to GitHub Pages.
- See `docs/WORKLOG.md` for the latest state and next steps.
