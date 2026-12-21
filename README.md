# JaySoft Dev Studio

A lightweight, browser-based collection of everyday developer utilities, plus a Postman-style API client and a shareable clipboard.

**Live:** https://iamjpsonkar.github.io/JaySoft-Dev-Studio/

Most tools run entirely in your browser. The API client and Global Clipboard can send data to a server you choose (see [Privacy](#privacy--local-storage)).

## Tools

- **Encode / Decode**: Base64 (UTF-8 safe), URL encode/decode + query parser, HTML entities, JWT decoder
- **Format / Data**: JSON pretty/minify/validate/sort, JSON diff, CSV ↔ JSON
- **Generate / Crypto**: UUID v4 / ULID generator, SHA-1/256/384/512 hashes (Web Crypto API)
- **Text / Time**: Regex tester, epoch ↔ date converter, case/slug converter, lorem ipsum generator
- **API Client** (Postman-style workbench): request tabs, collections with folders, environments + globals, history, **import cURL / Postman v2.x / OpenAPI**, pre-request & test scripts (`pm.*`), collection runner, OAuth 2.0 token helper, multipart/GraphQL/binary bodies, code snippets, a Request / Split / Response layout switcher, and a choice of transports to get around CORS (see below)
- **Global Clipboard**: share text under an identifier with an expiry and an optional password (see [below](#global-clipboard-needs-cloudflare-kv))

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

### Layout
The **Request / Split / Response** buttons in the status bar hide either pane so the other gets the whole area. **Response: dock right/bottom** is in the `⋯` menu. Your choice is remembered in this browser.

### Getting past CORS (important when hosted on GitHub Pages)
A web page cannot disable CORS, set headers like `Cookie`/`Origin`, or read `Set-Cookie`. Pick a transport in **Settings → Transport**:

| Transport | What it is | Notes |
|---|---|---|
| **Custom proxy** (default for new browsers) | The project's Cloudflare Worker (`agent/cors-worker.js`), or your own | **Request data, including credentials, passes through the Worker.** Cannot reach `localhost` or internal/VPN hosts. Optional token field (session only). |
| **Local agent** | `agent/dev-studio-agent.mjs` (zero dependencies, Node 18+) | Full parity: no CORS, any header, cookies, redirects, optional TLS skip, reaches internal hosts. Binds to `127.0.0.1`, needs the printed token, only allows listed origins (`--origin <url>` to add yours). Same idea as Postman's desktop agent. |
| **Direct** | Browser `fetch` | Works only for CORS-enabled APIs. |
| **Browser extension** | Load `extension/` unpacked (MV3) | No Node needed. Cannot override Cookie/Origin/User-Agent or read Set-Cookie; always follows redirects. |

**Local agent setup:** in Settings → Transport → Local agent press **Download agent script**, save it on the machine running your browser, then run `node dev-studio-agent.mjs` (or `npm run agent` from a clone). Paste the printed token into the settings. Browsers may show a "local network access" prompt the first time a hosted page talks to `127.0.0.1`; behaviour differs between browsers (Safari in particular), so verify in yours.

### Scripts (`pm.*`)
Pre-request and test scripts run in a throw-away Web Worker with network APIs removed and a timeout. This reduces, but does **not** guarantee, isolation, so only enable scripts you trust. Supported: `pm.environment/globals/collectionVariables/variables`, `pm.request`, `pm.response`, `pm.test`, `pm.expect` (chai-like subset), `pm.sendRequest`, `pm.setNextRequest`, `console.*`. Not supported: `require()`, CryptoJS/lodash/moment, `pm.cookies`, `pm.iterationData`, visualizer.

## Cloudflare Worker (proxy + clipboard)

`agent/cors-worker.js` is a single Cloudflare Worker that provides the CORS proxy and the clipboard API. It is configured by `agent/wrangler.jsonc` and deployed from Git with Cloudflare Workers Builds:

- Project name `dev-studio-proxy`, deploy command `npx wrangler deploy --config agent/wrangler.jsonc`, build command empty.
- Settings (Worker variables, see the top of `cors-worker.js`):
  - `ALLOWED_ORIGIN`: exact origin(s), comma-separated. Required; requests from other origins get 403.
  - `ALLOW_LOCALHOST`: `"true"` also accepts `http://localhost[:port]` and `http://127.0.0.1[:port]`.
  - `PROXY_TOKEN` (set as a **secret** in the dashboard, never in git): when set, the proxy and clip creation/deletion require it in the `x-dsa-token` header. Enter it in Settings → Transport.
- Deploy your own copy rather than relying on the project's Worker if you handle sensitive requests.

## Global Clipboard (needs Cloudflare KV)

Stores text under an identifier on the Worker so it can be opened from another device. Choose an expiry (5 minutes to 7 days) and optionally a password. Limit: 100 KB per clip; identifiers are 3-64 characters (`A-Z a-z 0-9 - _`) and cannot be reused while a clip exists.

- **With a password** the text is encrypted in your browser (PBKDF2-SHA256 + AES-GCM). The Worker stores only ciphertext and a hash of a password-derived token, never the password or the text. A lost password cannot be recovered.
- **Without a password** anyone who knows the identifier can read the clip.
- Reading needs only the identifier (and the password); creating or deleting needs the proxy token when `PROXY_TOKEN` is set.
- There is no per-IP rate limiting. Abuse is limited by the token, the size cap and your KV quota.

One-time setup in Cloudflare:
1. Create a KV namespace (Workers & Pages → KV → Create).
2. Bind it as `CLIPS` by adding `"kv_namespaces": [{ "binding": "CLIPS", "id": "<namespace id>" }]` to `agent/wrangler.jsonc`, so Git deploys keep the binding.

Until the binding exists the tool shows "Clipboard storage is not configured on this Worker".

## Tests

```bash
npm run test:unit    # node --test tests/unit/*.test.mjs  (parsers, importers, pm runtime, agent, transports, clipboard, Worker; Node 18+)
npm run test:smoke   # Playwright browser suite with a mocked fetch (needs Node 20+ for Playwright)
npm test             # both
npm run lint         # ESLint
```

Notes:
- Smoke tests need Node.js 20+ and Playwright (`playwright` package). Point to an existing install with `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs`.
- They use a locally installed Chrome/Chromium if found, otherwise Playwright's bundled browser. Override with `CHROME_PATH=/path/to/chrome`.
- CI (`.github/workflows/ci.yml`): install deps + Chromium, then run `npm test`. No external network access is required.

## Privacy / local storage

- The static site runs in your browser. Utility tools never send your input anywhere.
- API client requests go from your browser to the target URL (subject to CORS), or via the transport you choose: the local agent / extension on your machine, or a proxy Worker (data then passes through it).
- **Default transport:** new browsers start on the project's Worker proxy (`https://dev-studio-proxy.iamjpsonkar.workers.dev/`), so API requests and any credentials in them pass through that Worker. Already-saved transport settings are not changed.
- Global Clipboard sends clips to the same Worker (encrypted in your browser when a password is set).
- API client data is stored only in browser `localStorage` on this device: request tabs, history, collections, environments, globals and the cookie jar. The local-agent and proxy tokens are kept in `sessionStorage` only.
- Saved and exported API data keeps values exactly as typed, **including auth secrets and headers (Authorization/Cookie/API keys/tokens)**. Do not share exports that contain real credentials; prefer `{{variables}}`.
- Use **Clear API data** (Env panel) or clear site data in your browser to remove stored API data.

## GitHub Pages

This is a static site (no build step). Enable GitHub Pages on the repository (Settings → Pages → Deploy from branch → `main` / root) to host it. The Worker is deployed separately (see above).

## License

[MIT](LICENSE) © 2026 Jay Prakash Sonkar (JaySoft)
