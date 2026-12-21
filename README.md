# JaySoft Dev Studio

A lightweight, browser-based collection of everyday developer utilities. Runs entirely locally in your browser (no data leaves your machine).

## Tools

- **Encode / Decode**: Base64 (UTF-8 safe), URL encode/decode + query parser, HTML entities, JWT decoder
- **Format / Data**: JSON pretty/minify/validate/sort, JSON diff, CSV ↔ JSON
- **Generate / Crypto**: UUID v4 / ULID generator, SHA-1/256/384/512 hashes (Web Crypto API)
- **Text / Time**: Regex tester, epoch ↔ date converter, case/slug converter, lorem ipsum generator
- **API Client** (Postman-style workbench): request tabs, collections with folders, environments + globals, history, **import cURL / Postman v2.x / OpenAPI**, pre-request & test scripts (`pm.*`), collection runner, OAuth 2.0 token helper, multipart/GraphQL/binary bodies, code snippets, and a choice of transports to get around CORS (see below)

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 4174
# then open http://127.0.0.1:4174/
```

## API client

### Import
- **cURL:** paste a `curl …` command straight into the URL bar, or use **Import** (rail button / `Ctrl/Cmd+I`). Supports quoting, `$'…'`, line continuations, Windows `cmd` style, `-X -H -d/--data-* -F -u -b -A -e -G -I --json --url` and more. Anything it cannot honour is reported as a warning rather than dropped silently.
- **Postman** collection / environment (v2.x) and **OpenAPI 3 / Swagger 2 (JSON)**. Postman scripts are imported **disabled** until you review and enable them.
- Export: Postman v2.1 collection/environment, plus the Dev Studio JSON backup.

### Getting past CORS (important when hosted on GitHub Pages)
A web page cannot disable CORS, set headers like `Cookie`/`Origin`, or read `Set-Cookie`. Pick a transport in **Settings → Transport**:

| Transport | What it is | Notes |
|---|---|---|
| **Direct** (default) | Browser `fetch` | Works only for CORS-enabled APIs. |
| **Local agent** | `node agent/dev-studio-agent.mjs` (zero dependencies, Node 18+) | Full parity: no CORS, any header, cookies, redirects, optional TLS skip. Binds to `127.0.0.1`, needs the printed token, only allows listed origins (`--origin <url>` to add yours). Same idea as Postman's desktop agent. |
| **Browser extension** | Load `extension/` unpacked (MV3) | No Node needed. Cannot override Cookie/Origin/User-Agent or read Set-Cookie; always follows redirects. |
| **Custom proxy** | Your own Cloudflare Worker (`agent/cors-worker.js`) | **Request data passes through it.** Only use one you control. |

Browsers may show a "local network access" prompt the first time a hosted page talks to `127.0.0.1`. Behaviour differs between browsers (Safari in particular); verify in yours.

### Scripts (`pm.*`)
Pre-request and test scripts run in a throw-away Web Worker with network APIs removed and a timeout. This reduces, but does **not** guarantee, isolation, so only enable scripts you trust. Supported: `pm.environment/globals/collectionVariables/variables`, `pm.request`, `pm.response`, `pm.test`, `pm.expect` (chai-like subset), `pm.sendRequest`, `pm.setNextRequest`, `console.*`. Not supported: `require()`, CryptoJS/lodash/moment, `pm.cookies`, `pm.iterationData`, visualizer.

## Tests

```bash
npm run test:unit    # node --test tests/unit/*.test.mjs  (parsers, importers, pm runtime, agent, transports; Node 18+)
npm run test:smoke   # Playwright browser suite with a mocked fetch (needs Node 20+ for Playwright)
npm test             # both
```

Notes:
- Smoke tests need Node.js 20+ and Playwright (`playwright` package). Point to an existing install with `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs`.
- They use a locally installed Chrome/Chromium if found, otherwise Playwright's bundled browser. Override with `CHROME_PATH=/path/to/chrome`.
- CI: install deps + Chromium, then run `npm test`. No external network access is required.

## Privacy / local storage

- The app is static and runs in your browser. API client requests go from your browser to the target URL (subject to CORS), or via the transport you choose: the local agent / extension on your machine, or **your own** proxy (data then passes through it).
- **Default transport:** new browsers start on the project's Cloudflare Worker proxy (`https://dev-studio-proxy.iamjpsonkar.workers.dev/`), so API requests and any credentials in them pass through that Worker. If the Worker sets `PROXY_TOKEN`, enter it in the transport settings (kept for the browser session only). It cannot reach localhost or internal hosts; switch the transport to **Local agent** (`npm run agent`) or Direct for those. Already-saved transport settings are not changed.
- API client data is stored only in browser `localStorage` on this device: request tabs, history, collections, environments, globals and the cookie jar. The local-agent token is kept in `sessionStorage` only.
- Saved and exported API data keeps values exactly as typed, **including auth secrets and headers (Authorization/Cookie/API keys/tokens)**. Do not share exports that contain real credentials; prefer `{{variables}}` and clear data with **Clear API data** on shared browsers.
- Use **Clear API data** in the same panel (or clear site data in your browser) to remove stored API data.

## GitHub Pages

This is a static site (no build step). Enable GitHub Pages on the repository (Settings → Pages → Deploy from branch → `main` / root) to host it.

## License

MIT

## Global Clipboard (optional, needs Cloudflare KV)
The **Global Clipboard** tool stores text under an identifier on the project's Cloudflare Worker so it can be opened from another device. Pick an expiry (5 minutes to 7 days) and optionally a password, which encrypts the text in your browser. Without a password anyone who knows the identifier can read the clip. Limits: 100 KB per clip.

Set up (one time, in Cloudflare):
1. Create a KV namespace (Workers & Pages → KV → Create), then bind it to the Worker with the variable name `CLIPS` (add `kv_namespaces: [{ "binding": "CLIPS", "id": "<namespace id>" }]` to `agent/wrangler.jsonc` so Git deploys keep it).
2. To restrict who can create or delete clips, set the `PROXY_TOKEN` secret and enter the same token in API Client → Settings → Transport.

Until the binding exists the tool shows "Clipboard storage is not configured on this Worker".
