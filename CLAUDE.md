# Project notes for future sessions

Firefox MV3 extension plus Python tools that push YouTube cookies from a dedicated Firefox container into Music Assistant (MA) so its YouTube Music provider survives Google's cookie rotation.

## Layout

- `extension/` the WebExtension, no build step, ES modules. Pure logic lives in `extension/lib/` and is unit tested.
- `tests/` Vitest suites; `tests/helpers/mock-browser.js` fakes `browser` and `WebSocket`.
- `tools/` Python 3 helpers (`websockets` only): `push_cookie_test.py`, `mint_token.py`, shared `ma_client.py`.
- `amo-metadata.json` holds the AMO listing text and reviewer notes sent by `npm run sign`; `PRIVACY.md` is the privacy policy (pasted into the Developer Hub by hand).
- `docs/architecture.md` explains the module map and the MA protocol; `guides/setup-guide.md` is the user walk-through; README covers install routes and troubleshooting.

## Commands

```bash
npm install
npm test          # must pass before pushing
npm run lint      # web-ext lint on extension/
npm run build     # zip into web-ext-artifacts/
MA_URL=https://<your MA host> MA_TOKEN=... python3 tools/push_cookie_test.py --no-push
WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... npm run sign   # listed AMO release, see README
```

## Facts verified against a live server (September 2026)

- MA 2.11.0b1 behind a reverse proxy that passes websocket upgrades on `/ws`.
- Provider instance ids look like `ytmusic--<random>`. The reconfigure form comes back as `entries` with `key`, `value`, `default_value`; username is pre-filled, cookie value is null, `po_token_server_url` can hold a LAN address, so the extension reuses whatever MA has unless overridden.
- `music/tracks/preview` returns a relative URL; a GET on it returns `audio/aac` with no CORS header, so the MA origin must be a granted host permission.

## Rules

- British English, no em dashes, no emojis in text or docs.
- Never commit, print or log tokens or cookie strings. Tokens come from the `MA_TOKEN` environment variable or the extension options page only.
- Decisions taken: Manifest V3 with an on-demand websocket per sync; pasted long-lived token only (no username/password login in the extension).
- The repo is public and the add-on is listed publicly on AMO (slug `ma-ytm-cookie-sync`, from 0.2.0; 0.1.x were unlisted). Keep personal details out of the repo: no real server hostnames, LAN addresses, provider instance ids or e-mail addresses, in code, tests or docs. Use `music.example.com`, `10.0.0.x`, `listener@example.com` and made-up instance ids.
- The provider instance id is auto-detected through `config/providers` when left blank. That call has not yet been checked against a live server.
- Every release needs a new version in `extension/manifest.json` and `package.json`; AMO rejects a reused number across both channels. Update `release_notes` in `amo-metadata.json` too.
- Keep README, docs and guides in step with code changes.
