#!/usr/bin/env python3
"""Mint a new long-lived Music Assistant API token for the extension.

Logs in with your Music Assistant username and password (prompted, never
stored), then calls auth/token/create. Long-lived tokens expire after one
year and do not renew, so run this again when the extension reports an
authentication failure around the anniversary.

Environment:
  MA_URL   Music Assistant base URL, e.g. https://music.example.com

Usage:
  python3 tools/mint_token.py [--name firefox-cookie-sync]

The token is printed once to stdout. Paste it into the extension options
page (and export it as MA_TOKEN for the other tool), then close the terminal
or clear its scrollback.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import sys

from ma_client import MAClient, MAError, env_or_exit


def extract_token(result) -> str | None:
    if isinstance(result, str):
        return result
    if isinstance(result, dict):
        for key in ("token", "access_token", "value"):
            if isinstance(result.get(key), str):
                return result[key]
    return None


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--name", default="firefox-cookie-sync", help="label shown in the Music Assistant token list")
    args = parser.parse_args()

    base_url = env_or_exit("MA_URL", "Example: export MA_URL=https://music.example.com")
    username = input("Music Assistant username: ").strip()
    password = getpass.getpass("Music Assistant password: ")
    if not username or not password:
        sys.exit("Username and password are both required.")

    try:
        async with MAClient(base_url) as client:
            info = client.server_info or {}
            print(f"Connected to {info.get('name', 'Music Assistant')} {info.get('server_version', '')}.", file=sys.stderr)
            login = await client.call("auth/login", {"username": username, "password": password})
            if not login or not (login.get("authenticated") or login.get("token") or login.get("access_token")):
                raise RuntimeError("Login did not return an authenticated session")
            created = await client.call("auth/token/create", {"name": args.name})
            token = extract_token(created)
            if not token:
                raise RuntimeError(f"Unexpected auth/token/create response shape: {sorted(created) if isinstance(created, dict) else type(created).__name__}")
    except MAError as error:
        print(f"Music Assistant error: {error}", file=sys.stderr)
        return 2
    except Exception as error:  # noqa: BLE001
        print(f"Failed: {error}", file=sys.stderr)
        return 1

    print(f"Created long-lived token '{args.name}'. It expires in one year. Paste it into the extension options:", file=sys.stderr)
    print(token)
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
