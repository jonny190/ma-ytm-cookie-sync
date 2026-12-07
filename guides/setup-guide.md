# Setup guide

This walks through a first install on a personal desktop running Firefox.

## 1. Create the dedicated container

1. Firefox Settings, search "containers", tick "Enable Container Tabs", then "Manage Containers".
2. Add a container named "YouTube for MA". Pick a colour you do not use elsewhere.
3. Long-press (or right-click) the new tab button, choose "YouTube for MA".
4. In that tab go to `https://www.youtube.com`, sign in with the account Music Assistant uses, play a video for a few seconds, then close the tab.

Do not browse YouTube in this container again. Your normal tabs stay in your normal session.

## 2. Get a Music Assistant token

Either open Music Assistant, click your profile, create a long-lived token named `firefox-cookie-sync`, or run:

```bash
pip install -r tools/requirements.txt
export MA_URL=https://music.example.com
python3 tools/mint_token.py
```

Copy the token. It is valid for one year.

## 3. Install the extension

Open <https://addons.mozilla.org/firefox/addon/ma-ytm-cookie-sync/> and click "Add to Firefox". If you are working on the code instead, the README covers loading it temporarily.

## 4. Configure

1. Click the toolbar icon, then "Options".
2. Server URL: the address you open Music Assistant at, for example `https://music.example.com`.
3. Paste the token.
4. Choose "YouTube for MA" as the container.
5. Click "Save". Firefox asks to allow access to the Music Assistant host, YouTube and Google. Allow it.
6. Click "Test connection". You should see the server name, your username, the YouTube Music provider it found and "Preview check passed". If it says it found several providers, open "Advanced" and enter the instance id of the one to update.
7. Click "Sync now". The status should read "Cookie pushed for you@gmail.com" (your Google account) followed by a preview result.

## 5. Day to day

Nothing. The popup shows the last push, the last attempt and the next scheduled check. If playback in Music Assistant ever fails again, open the popup: a red status tells you what went wrong, most often that the container session was signed out and needs a fresh login.

## Once a year

The token expires. When the popup says Music Assistant rejected the token, repeat step 2 and paste the new token into the options page.
