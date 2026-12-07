# Architecture notes

## Why Manifest V3 with an on-demand socket

Firefox runs MV3 background scripts as event pages that can be suspended when idle. A persistent websocket would be killed with the page, so the extension never keeps one open. Every sync opens a socket, does its work (auth, reconfigure, submit, preview) and closes it. Reconnection is therefore a retry of the initial handshake with linear backoff rather than a keep-alive loop.

Timers follow the same rule. The 60 second debounce and the daily heartbeat both use `browser.alarms`, which survive suspension. Re-creating an alarm with a fixed name replaces the pending one, which is exactly trailing-edge debounce.

## Module map

| Module | Responsibility | Browser access |
| --- | --- | --- |
| `lib/cookies.js` | Select youtube.com and Google session cookies, build the header line, check `__Secure-3PAPISID` | none (the `readCookieString` helper receives `browser.cookies`) |
| `lib/store.js` | Container-only rule, default store refused unless overridden, option list for the picker | none |
| `lib/hash.js` | SHA-256 of the cookie string, sync decision | WebCrypto |
| `lib/debounce.js` | Alarm names, debounce and heartbeat scheduling, cookie change filter | receives `browser.alarms` |
| `lib/ma-client.js` | Websocket client, message-id matcher, URL helpers, retrying connect | `WebSocket` (injectable) |
| `lib/sync.js` | One full sync, the reconfigure flow, the preview check, settings and state persistence | receives `browser` |
| `background.js` | Wires listeners: alarms, cookie changes, popup and options messages | real `browser` |
| `options.js`, `popup.js` | UI only, talk to the background over `runtime.sendMessage` | real `browser` |

Everything in `lib/` takes its dependencies as arguments so the tests can pass a mocked `browser` and a scripted fake `WebSocket`.

## Music Assistant protocol

- Connect, receive one server info message (`server_version`, `base_url`).
- Send `{message_id, command, args}`. Replies carry the same `message_id` and either `result` or `error_code` and `details`. `event` messages arrive at any time and are ignored by the matcher.
- `auth` with the long-lived token must come first.
- When no instance id is configured, `config/providers` with `provider_domain: "ytmusic"` lists the provider configs. Each has `domain`, `instance_id` and `enabled`. The extension uses the only enabled one and stops with a clear message when there are none or several, rather than guessing. This command was added for the public release and has only been exercised against the test double so far; confirm it against a live server on the next release check.
- `config/providers/reconfigure` returns a form step. Its `entries` array has `username` (pre-filled with the current account), `cookie` (secure, never echoed back) and `po_token_server_url` (pre-filled with the current value). The extension reuses both pre-filled values so the user only supplies the cookie.
- `config/flows/submit` returns a non-form step on success (`finish`) or the same form with `errors` on failure, in which case the extension aborts the flow and surfaces the errors.
- `music/tracks/preview` returns a relative URL. Fetching it proves yt-dlp can stream with the stored cookie. The response has no CORS header, so the extension needs the Music Assistant origin as a granted host permission, requested from the options page when saving.

## Secrets

- The token lives only in `browser.storage.local` under `settings.token`. It is sent over the websocket during `auth` and nowhere else.
- The cookie string is read, hashed and sent. Only the hash is persisted.
- Log lines contain command names and outcomes only.
- The tools read `MA_TOKEN` from the environment and the cookie from a file whose common names are ignored by git.

## Permission prompts and user gestures

`browser.permissions.request` only works while a user gesture is live, and Firefox treats the gesture as spent after the first `await` in the handler. The options page therefore calls `permissions.request` synchronously as the first thing in the Save and Test connection click handlers and awaits the returned promise afterwards. There is no separate `permissions.contains` check before it: Firefox resolves the request with `true` and no prompt when the origins are already granted, and adding the check would reintroduce the "may only be called from a user input handler" error.

## Publishing

The add-on is listed publicly on addons.mozilla.org under the slug `ma-ytm-cookie-sync`. `npm run sign` uploads to the listed channel and sends `amo-metadata.json` with each version, so the summary, description, categories, licence, release notes and reviewer notes live in the repo. The privacy policy is the one listing field the API does not take; it is kept in `PRIVACY.md` and pasted into the Developer Hub by hand. Earlier versions (0.1.0 and 0.1.1) were signed unlisted and are not on the public page.

Reviewers see the source exactly as shipped: there is no bundler, minifier or transpiler, so no separate source upload is needed.
