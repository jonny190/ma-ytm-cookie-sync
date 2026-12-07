#!/usr/bin/env python3
"""Push a cookie string into Music Assistant without Firefox, then verify.

Environment:
  MA_URL    Music Assistant base URL, e.g. https://music.example.com
  MA_TOKEN  long-lived API token (never printed, never stored by this script)

Usage:
  python3 tools/push_cookie_test.py cookies.txt [--instance ytmusic--AbCd1234]
                                    [--username you@example.com]
                                    [--po-token-url http://127.0.0.1:4416]
                                    [--preview-id dQw4w9WgXcQ] [--no-push]

The cookie file holds a single HTTP Cookie header line (name=value; ...).
With --no-push only the connection and preview check run, which tells you
whether the cookie MA currently holds still works. Without --instance the
script uses the only enabled YouTube Music provider Music Assistant reports.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import urllib.request

from ma_client import MAClient, MAError, env_or_exit, http_base

REQUIRED_COOKIE = "__Secure-3PAPISID"


def entry_value(step: dict, key: str):
    for entry in step.get("entries", []):
        if entry.get("key") == key:
            if entry.get("value") not in (None, ""):
                return entry["value"]
            return entry.get("default_value")
    return None


async def push(client: MAClient, instance_id: str, cookie: str, username: str | None, po_token_url: str | None) -> str:
    step = await client.call("config/providers/reconfigure", {"instance_id": instance_id})
    if not step or not step.get("flow_id"):
        raise RuntimeError("Music Assistant did not return a setup flow")
    if step.get("type") != "form":
        raise RuntimeError(f"Unexpected first step type {step.get('type')!r}")
    flow_id = step["flow_id"]
    user = entry_value(step, "username") or username
    if not user:
        await client.call("config/flows/abort", {"flow_id": flow_id})
        raise RuntimeError("No username in the flow and none given with --username")
    po = po_token_url or entry_value(step, "po_token_server_url")
    values = {"username": user, "cookie": cookie}
    if po:
        values["po_token_server_url"] = po
    print(f"Submitting cookie for {user} (PO token server {po or 'unchanged'})...")
    result = await client.call("config/flows/submit", {"flow_id": flow_id, "values": values}, timeout=120)
    if result and result.get("type") == "form":
        errors = result.get("errors") or {}
        await client.call("config/flows/abort", {"flow_id": flow_id})
        text = "; ".join(f"{k}: {v}" for k, v in errors.items()) or "form returned again without saving"
        raise RuntimeError(f"Music Assistant rejected the cookie: {text}")
    print(f"Flow finished with step type {result.get('type') if result else 'unknown'!r}.")
    return user


async def verify(client: MAClient, base_url: str, instance_id: str, item_id: str) -> None:
    relative = await client.call(
        "music/tracks/preview",
        {"provider_instance_id_or_domain": instance_id, "item_id": item_id},
        timeout=120,
    )
    if not isinstance(relative, str) or not relative.startswith("/"):
        raise RuntimeError(f"Unexpected preview response: {relative!r}")
    url = http_base(base_url) + relative
    print("Fetching preview audio through yt-dlp...")
    with urllib.request.urlopen(url, timeout=120) as response:
        data = response.read()
        ctype = response.headers.get("content-type", "")
        status = response.status
    if status != 200 or not data:
        raise RuntimeError(f"Preview returned HTTP {status} with {len(data)} bytes")
    print(f"Preview OK: HTTP {status}, {ctype}, {len(data)} bytes.")


async def resolve_instance(client: MAClient, instance: str | None) -> str:
    if instance:
        return instance
    configs = await client.call("config/providers", {"provider_domain": "ytmusic"}) or []
    ids = [c["instance_id"] for c in configs if c.get("domain") == "ytmusic" and c.get("enabled", True) and c.get("instance_id")]
    if len(ids) == 1:
        print(f"Using YouTube Music provider {ids[0]}.")
        return ids[0]
    if not ids:
        raise RuntimeError("No enabled YouTube Music provider found; add one in Music Assistant or pass --instance.")
    raise RuntimeError(f"Several YouTube Music providers found ({', '.join(ids)}); pass --instance to pick one.")


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cookie_file", nargs="?", help="file containing the Cookie header line")
    parser.add_argument("--instance", default=None, help="provider instance id; detected when omitted")
    parser.add_argument("--username", default=None)
    parser.add_argument("--po-token-url", default=None)
    parser.add_argument("--preview-id", default="dQw4w9WgXcQ")
    parser.add_argument("--no-push", action="store_true", help="skip the push, only run the preview check")
    args = parser.parse_args()

    base_url = env_or_exit("MA_URL", "Example: export MA_URL=https://music.example.com")
    token = env_or_exit("MA_TOKEN", "Export the long-lived token, never paste it on the command line.")

    cookie = None
    if not args.no_push:
        if not args.cookie_file:
            parser.error("cookie_file is required unless --no-push is given")
        with open(args.cookie_file, encoding="utf-8") as fh:
            cookie = fh.read().strip().replace("\n", " ")
        names = [part.strip().split("=", 1)[0] for part in cookie.split(";") if part.strip()]
        if REQUIRED_COOKIE not in names:
            sys.exit(f"The cookie file does not contain {REQUIRED_COOKIE}; you are not signed in inside that container.")
        print(f"Cookie file has {len(names)} cookies including {REQUIRED_COOKIE}.")

    try:
        async with MAClient(base_url) as client:
            info = client.server_info or {}
            print(f"Connected to {info.get('name', 'Music Assistant')} {info.get('server_version', '')}.")
            auth = await client.auth(token)
            print(f"Authenticated as {auth.get('user', {}).get('username', 'unknown')}.")
            instance = await resolve_instance(client, args.instance)
            if cookie is not None:
                await push(client, instance, cookie, args.username, args.po_token_url)
            await verify(client, base_url, instance, args.preview_id)
    except MAError as error:
        print(f"Music Assistant error: {error}", file=sys.stderr)
        return 2
    except Exception as error:  # noqa: BLE001
        print(f"Failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
