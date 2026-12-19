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

## GitHub Pages

This is a static site (no build step). Enable GitHub Pages on the repository (Settings → Pages → Deploy from branch → `main` / root) to host it.

## License

MIT
