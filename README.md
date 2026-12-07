# MA YouTube Music Cookie Sync

A Firefox extension that keeps the YouTube Music provider in [Music Assistant](https://music-assistant.io) signed in. It reads the YouTube cookies from one dedicated Firefox container and pushes them into Music Assistant through the provider reconfigure flow whenever they change, so yt-dlp stops failing with "Sign in to confirm you're not a bot" every few weeks.

Install it from Firefox Add-ons: <https://addons.mozilla.org/firefox/addon/ma-ytm-cookie-sync/>. It is meant for a personal desktop. Running it on a work-managed machine is a bad idea, because it hands a Google session to a server outside the organisation, and add-on policy there will often block it anyway.

What leaves the browser, and where it goes, is set out in [PRIVACY.md](PRIVACY.md).

## What it does

1. Reads every cookie for `youtube.com` plus the Google account session cookies on `google.com` from the container you choose in the options page.
2. Builds the single `Cookie` header line Music Assistant expects and checks that `__Secure-3PAPISID` is present. Without it you are not signed in inside that container and nothing is sent.
3. Hashes the cookie string. If the hash matches the last successful push, nothing is sent.
4. Otherwise opens a websocket to Music Assistant, authenticates with your long-lived token, finds the YouTube Music provider (or uses the one you set), starts `config/providers/reconfigure` for it, submits the form with the existing username, the new cookie and the existing PO token server URL, and reports the result.
5. After a push it asks Music Assistant for a track preview and fetches it. That request goes through yt-dlp with the cookie that was just saved, so it is a real end-to-end check.

Triggers:

- The "Sync now" button in the toolbar popup (always pushes, even when unchanged).
- A cookie change in the chosen container on `youtube.com` or `google.com`, debounced by 60 seconds so a burst of writes becomes one push.
- A daily heartbeat that pushes only when the hash changed.

The token and the last hash live in `browser.storage.local`. The cookie string itself is never stored and neither cookies nor the token are ever logged.

## The shared-session trap

Google rotates account cookies as a security measure. When two clients use the same session, the browser and yt-dlp, the rotation happens in the browser and the copy yt-dlp holds becomes invalid. You see `The provided YouTube account cookies are no longer valid. They have likely been rotated in the browser as a security measure` in the Music Assistant log, then playback fails.

Syncing more often from the same session does not fix this. It keeps the two clients in a loop where every rotation breaks playback until the next sync. The only stable setup is a session that nothing else uses.

So the extension refuses to read from the default cookie store. You have to pick a Firefox container, sign in to YouTube inside it once, and never browse YouTube in that container again. Everyday YouTube use stays in your normal tabs, in a different session, and its rotations do not touch the cookie Music Assistant holds. There is an override tick box for the default store, but do not use it unless you understand the consequences.

### Setting up the dedicated container

1. Open Firefox Settings, search for "containers", and tick "Enable Container Tabs". Installing the Multi-Account Containers add-on works too, but is not required.
2. Under "Manage Containers" (or the add-on's panel) add a container. Call it something obvious such as "YouTube for MA" and give it a distinct colour.
3. Open a new tab in that container: long-press the new tab button (or right-click it) and pick the container. The tab shows a coloured stripe.
4. Go to `https://www.youtube.com` in that tab and sign in with the Google account Music Assistant uses. Approve any two-factor prompts. Play any video for a few seconds so the full cookie set is written.
5. Close the tab. Do not open YouTube in that container again except to re-authenticate if Google signs you out.
6. In the extension options page choose that container.

If you use Firefox Sync, make sure the container is not shared with other devices that might browse YouTube in it.

## Install routes

### Firefox Add-ons (recommended)

Install from <https://addons.mozilla.org/firefox/addon/ma-ytm-cookie-sync/>. Updates arrive automatically. Firefox 128 or newer on desktop is needed; Firefox for Android has no containers, so the add-on is desktop only.

### Temporary load (development, lost on restart)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on" and pick `extension/manifest.json`.
3. The toolbar icon appears. Open its options page and configure it.

The add-on disappears when Firefox closes. Fine for testing changes, not for daily use. If the AMO build is installed too, disable it first: they share an add-on id.

### Firefox Developer Edition, Nightly or ESR (unsigned, permanent)

1. Install Developer Edition, Nightly or ESR. Release Firefox ignores the preference below.
2. In `about:config` set `xpinstall.signatures.required` to `false`.
3. Build with `npm run build` and open the zip from `web-ext-artifacts/` in Firefox, or use `about:addons`, the cog menu, "Install Add-on From File".

## Releasing a new version

Releases go to the public listing on addons.mozilla.org and every version is reviewed by Mozilla before it goes live.

1. Bump `version` in `extension/manifest.json` and `package.json`. AMO never accepts a version number twice, listed or unlisted.
2. Update `release_notes` in `amo-metadata.json`.
3. Create an API key at <https://addons.mozilla.org/developers/addon/api/key/> if you do not have one, then run:

   ```bash
   npm install
   npm test
   npm run lint
   WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... npm run sign
   ```

4. `npm run sign` uploads to the listed channel with the summary, description, categories, licence and reviewer notes from `amo-metadata.json`. The command waits for automatic validation, then the version sits in the review queue. Approval can take anything from minutes to a few days; you get an email either way.
5. The privacy policy is not part of the API upload. If `PRIVACY.md` changes, paste the new text into the Developer Hub under "Edit Product Page", "Privacy Policy".

`npm run sign:unlisted` still exists for a self-distributed `.xpi` (for example a test build), but it needs its own version number, so use it sparingly.

The extension id is `ma-ytm-cookie-sync@jonny190.github.io`. Keep it stable across releases or Firefox treats the build as a different add-on.

## Configuration

Open the extension options (toolbar icon, then "Options", or `about:addons`).

| Field | Meaning |
| --- | --- |
| Server URL | The https URL you open Music Assistant at, for example `https://music.example.com`. There is no built-in default. The websocket URL is derived from it. Saving asks Firefox to allow the extension to talk to that host plus YouTube and Google. Firefox 128 and newer treat host permissions in Manifest V3 as optional, so this prompt matters. |
| Long-lived API token | Paste a token created with `tools/mint_token.py` or in the Music Assistant web UI under your profile. Stored only in the browser profile. |
| Firefox container | The dedicated container. The default store is listed but refused unless the override is ticked. |
| Username override | Normally blank. The Google e-mail comes back from Music Assistant when the flow starts. |
| Provider instance id | Normally blank: the extension asks Music Assistant for its YouTube Music provider. Fill it in only if you have more than one; it looks like `ytmusic--AbCd1234` and appears in the provider settings URL. |
| PO token server URL override | Normally blank so the current value in Music Assistant is kept. |
| Preview video id | Any public YouTube video id, used by the connection test. |

"Test connection" authenticates and streams a preview with whatever cookie Music Assistant currently holds. It does not push. "Sync now" pushes regardless of the hash.

### Creating a token

```bash
pip install -r tools/requirements.txt
export MA_URL=https://music.example.com
python3 tools/mint_token.py --name firefox-cookie-sync
```

You are prompted for your Music Assistant username and password. The new token is printed once. Long-lived tokens expire after one year and do not renew themselves, so put a reminder in your calendar: when the popup starts reporting that Music Assistant rejected the token, mint a new one and paste it into the options page.

## Testing without Firefox

`tools/push_cookie_test.py` runs the same flow from the command line. Put a cookie header line in a file (for example by copying the request `Cookie` header from the Network panel in a tab inside the dedicated container) and run:

```bash
export MA_URL=https://music.example.com
export MA_TOKEN=...   # never on the command line, never in a file you commit
python3 tools/push_cookie_test.py cookies.txt
python3 tools/push_cookie_test.py --no-push   # only check the cookie MA already has
```

Like the extension, the script finds the YouTube Music provider itself; pass `--instance` if you have several.

Unit tests:

```bash
npm install
npm test
npm run lint
```

## Troubleshooting

**Popup says `__Secure-3PAPISID` not found.** You are not signed in inside the chosen container, or you picked the wrong container. Open YouTube in the container, sign in, play a video, then "Sync now".

**Music Assistant rejected the cookie.** The flow returned validation errors and the popup shows them. Usually the cookie is stale (the container session was signed out) or incomplete. Re-authenticate in the container.

**Music Assistant rejected the token.** The long-lived token has expired (one year) or was deleted. Mint a new one.

**Cookie saved but the preview check failed.** The cookie is stored but yt-dlp could not stream. Check the Music Assistant log for the PO token server (`bgutil`) being down, or for `Sign in to confirm you're not a bot` if Google has flagged the account. Wait a few minutes and use "Test connection" again before assuming the cookie is bad.

**No enabled YouTube Music provider found, or several found.** Add the YouTube Music provider in Music Assistant first. If you run more than one, put the right instance id in the options page under Advanced.

**Websocket connection failed.** The reverse proxy is not passing websocket upgrades, the URL is wrong, or you are offline. The URL must be the one that serves `/ws`.

**Nothing happens on cookie change.** Firefox needs the host permissions granted. Check `about:addons`, this extension, Permissions, and make sure YouTube, Google and the Music Assistant host are allowed. Also check the popup's "Next check" line: a pending debounce shows there.

**Music Assistant breaks again a few weeks after a sync.** Something else is using the container's session. Make sure no other tab, device or synced profile opens YouTube in that container.

## Repository layout

- `extension/` the WebExtension (Manifest V3, ES modules, no build step).
- `extension/lib/` pure modules covered by unit tests: cookies, store rules, hash gating, debounce, websocket client, sync orchestration.
- `tools/` Python helpers for pushing a cookie and minting a token.
- `tests/` Vitest suites with a mocked `browser` namespace.
- `docs/` design notes, including the AMO listing text; `guides/` step-by-step user guide.
- `amo-metadata.json` listing details and reviewer notes sent with `npm run sign`; `PRIVACY.md` the privacy policy.

## Licence

MIT, see [LICENSE](LICENSE).

Powered by [Coria](https://coria.ai).
