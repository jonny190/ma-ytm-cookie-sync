# Privacy policy

MA YouTube Music Cookie Sync copies your YouTube sign-in cookies from one Firefox container into a Music Assistant server that you run and choose. This page explains exactly what that involves.

## What the add-on reads

- Cookies for `youtube.com` and the Google account session cookies on `google.com`, and only from the Firefox container you pick in the options page. It refuses to read your normal (default) cookie store unless you deliberately tick an override.
- The list of your Firefox containers, so you can pick one.

It does not read your browsing history, page contents, other sites' cookies or anything else.

## Where the data goes

The cookies are sent to one place only: the Music Assistant server whose address you type into the options page. They travel over the websocket connection to that server and are handed to its YouTube Music provider, which uses them to stream music for you.

Nothing is sent to the add-on's developer, to Coria, or to any analytics, advertising or tracking service. The add-on contains no telemetry.

The add-on also asks your Music Assistant server for a short track preview after each sync and downloads it to check playback works. That request goes to your server, which fetches it from YouTube.

## What is stored on your computer

In Firefox's extension storage, inside your own profile:

- The Music Assistant address and the long-lived access token you paste in.
- Your option choices (container, overrides, preview video id).
- A SHA-256 hash of the last cookie set that was sent, used to skip pushes when nothing has changed, plus timestamps and the result of the last sync.

The cookie values themselves are never stored by the add-on and are never written to logs. Removing the add-on deletes all of the above.

## Your Music Assistant server

Once the cookies reach your Music Assistant server they are held and used under that server's control, not the add-on's. Whoever runs that server can use the Google session the cookies represent. Only point the add-on at a server you run or fully trust.

## Changes

Any change to this policy is published with the add-on's source at <https://github.com/jonny190/ma-ytm-cookie-sync> and on the add-on's listing page.

## Contact

Questions or concerns: open an issue at <https://github.com/jonny190/ma-ytm-cookie-sync/issues>.
