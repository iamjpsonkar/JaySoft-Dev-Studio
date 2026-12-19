# Project Context (AI / Maintainer Entry Point)

> Read this file first. It explains what this project is, how it is structured, and where to find status/plans/decisions.

## What this project is
**JaySoft Dev Studio** is a static, browser-based collection of everyday developer utilities (encode/decode, format/validate, convert, hash, regex, time, text helpers). It runs entirely in the browser — no backend, no data leaves the user's machine.

- Repo: `iamjpsonkar/JaySoft-Dev-Studio`
- Live (GitHub Pages): https://iamjpsonkar.github.io/JaySoft-Dev-Studio/
- Local run: open `index.html` or `python3 -m http.server 4174`
- Stack: plain HTML + CSS + vanilla JS (ES module). No build step, no framework, no npm dependencies.

## Repo structure
```
.
├── index.html        # UI shell: sidebar + tool sections
├── app.js            # All tool logic + UI wiring (single module)
├── studio.css        # Styles (light/dark theme, responsive)
├── icons/            # App icons
├── README.md         # User-facing overview
├── .nojekyll         # Disable Jekyll processing for GitHub Pages
└── docs/
    ├── PROJECT_CONTEXT.md  # This file (start here)
    ├── FEATURES.md         # What is implemented now
    ├── ROADMAP.md          # Planned / future work
    ├── DECISIONS.md        # Past decisions and rationale
    └── WORKLOG.md          # What was done and current status
```

## How to work on this project
1. Read this file, then `docs/FEATURES.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/WORKLOG.md`.
2. Keep changes simple and dependency-free (static site).
3. After adding/changing a tool:
   - update `index.html` (nav item + tool section), `app.js` (logic), `studio.css` only if needed
   - update `docs/FEATURES.md` and `docs/WORKLOG.md`
   - record any meaningful choice in `docs/DECISIONS.md`
   - move completed roadmap items / add new ones in `docs/ROADMAP.md`
4. Verify by serving locally and smoke-testing in a browser.
5. Commit with a clear message; push `main` (GitHub Pages deploys from `main` root).

## Conventions
- No external runtime dependencies/CDNs; everything works offline once loaded.
- Never send user input to any server.
- Prefer small, readable, vanilla JS functions per tool.
- UI pattern: sidebar nav (`data-tool`) -> `<section id="tool-...">`; each tool has inputs, action buttons, output, copy/clear, and status/toast feedback.
- Keep accessibility basics: labels, aria-live for status, keyboard-focusable controls.

## Current status (summary)
- v0.1 initial scaffold + core utilities implemented and deployed to GitHub Pages.
- See `docs/WORKLOG.md` for the latest state and next steps.
