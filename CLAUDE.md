# Notes for Claude Code

- This repository and its GitHub Actions logs are public. Never commit or print company data, emails, tokens or the passphrase. Do not read `.passphrase` or ask the user to paste a secret; send them to `npm run connect` in their own terminal.
- `site/` is the published site: plain JavaScript modules, no build step and no dependencies. The content security policy forbids inline scripts, inline styles and `style=` attributes.
- `site/brief.js` and `site/crypto.js` are shared by the browser and the Node scripts.
- The CEO page's rules are in `site/ceo.js`, shared with the sync. Its drawing code is in `site/ceo-page.js`. An unknown number is `null`, never 0.
- A new encrypted data file must be added to `BOXES` in `scripts/lib/files.js`, or rotating the passphrase makes it unreadable.
- Build HTML only with the `h` template in `site/html.js`, which escapes values. Pass outside links through `ext()`.
- `scripts/lib/sources.js` holds one function per service. Throw `SourceError` for messages the user should see. A new source also needs an entry in `SOURCES` in `site/brief.js` and its secrets in `.github/workflows/sync.yml`.
- HackerOne and Bugcrowd were removed at the owner's request. Do not add them back unless asked. If they return: official API only, read requests only, public programs only, no scraping, and never save, print or send a private program to Claude.
- Ranking rules are in `scripts/lib/score.js`.
- Run `npm test` before pushing. Look at changes with `npm run demo`.
