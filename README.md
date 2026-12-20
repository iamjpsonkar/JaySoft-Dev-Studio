# JaySoft Dev Studio

A lightweight, browser-based collection of everyday developer utilities. Runs entirely locally in your browser (no data leaves your machine).

## Tools

- **Encode / Decode**: Base64 (UTF-8 safe), URL encode/decode + query parser, HTML entities, JWT decoder
- **Format / Data**: JSON pretty/minify/validate/sort, JSON diff, CSV ↔ JSON
- **Generate / Crypto**: UUID v4 / ULID generator, SHA-1/256/384/512 hashes (Web Crypto API)
- **Text / Time**: Regex tester, epoch ↔ date converter, case/slug converter, lorem ipsum generator

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 4174
# then open http://127.0.0.1:4174/
```

## Tests

Run the local no-network smoke/regression suite (Playwright + bundled static server):

```bash
node tests/smoke.mjs
```

Notes:
- Requires Node.js and Playwright (`playwright` package). You can point to an existing install with `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs`.
- Uses a local headless Chromium. Override with `CHROME_PATH=/path/to/chrome-headless-shell` if needed.
- CI: install deps + Chromium, then run the same command (`node tests/smoke.mjs`). No external network access is required by the tests.

## Privacy / local storage

- The app is static and runs in your browser; requests you send from the API client go directly from your browser to the target URL (subject to CORS).
- API client data is stored only in browser `localStorage` on this device: request tabs, history, collections, and environments.
- By default, saved/exported API data redacts auth secrets and sensitive headers (Authorization/Cookie/API keys/tokens/password-like fields).
- To store/export raw secrets, enable **Store/export raw secrets (opt-in)** in the API client's Env panel.
- Use **Clear API data** in the same panel (or clear site data in your browser) to remove stored API data.

## GitHub Pages

This is a static site (no build step). Enable GitHub Pages on the repository (Settings → Pages → Deploy from branch → `main` / root) to host it.

## License

MIT
