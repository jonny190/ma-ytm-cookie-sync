"""Tiny Music Assistant websocket client shared by the CLI tools.

Only dependency: the ``websockets`` package (pip install websockets).
Replies are matched by ``message_id``; interleaved ``event`` messages are
ignored. Nothing here prints tokens or cookies.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import uuid
from typing import Any
from urllib.parse import urlsplit, urlunsplit

try:
    import websockets
except ImportError:  # pragma: no cover
    sys.exit("The 'websockets' package is required: pip install websockets")


class MAError(RuntimeError):
    def __init__(self, error_code: str, details: str | None):
        super().__init__(f"{error_code}: {details}" if details else str(error_code))
        self.error_code = error_code
        self.details = details


def websocket_url(base_url: str) -> str:
    parts = urlsplit(base_url.strip())
    scheme = {"https": "wss", "http": "ws", "wss": "wss", "ws": "ws"}.get(parts.scheme)
    if not scheme:
        raise ValueError(f"Unsupported URL scheme: {parts.scheme}")
    path = parts.path.rstrip("/")
    if not path.endswith("/ws"):
        path += "/ws"
    return urlunsplit((scheme, parts.netloc, path, "", ""))


def http_base(base_url: str) -> str:
    parts = urlsplit(base_url.strip())
    scheme = {"https": "https", "http": "http", "wss": "https", "ws": "http"}.get(parts.scheme, "https")
    path = parts.path.rstrip("/")
    if path.endswith("/ws"):
        path = path[: -len("/ws")]
    return urlunsplit((scheme, parts.netloc, path, "", "")).rstrip("/")


class MAClient:
    def __init__(self, base_url: str, timeout: float = 30.0):
        self.ws_url = websocket_url(base_url)
        self.timeout = timeout
        self.socket = None
        self.server_info: dict[str, Any] | None = None

    async def __aenter__(self) -> "MAClient":
        self.socket = await websockets.connect(self.ws_url, max_size=None, open_timeout=self.timeout)
        raw = await asyncio.wait_for(self.socket.recv(), self.timeout)
        self.server_info = json.loads(raw)
        return self

    async def __aexit__(self, *exc) -> None:
        if self.socket:
            await self.socket.close()

    async def call(self, command: str, args: dict[str, Any] | None = None, timeout: float | None = None) -> Any:
        message_id = uuid.uuid4().hex
        await self.socket.send(json.dumps({"message_id": message_id, "command": command, "args": args or {}}))
        deadline = timeout or self.timeout
        while True:
            raw = await asyncio.wait_for(self.socket.recv(), deadline)
            message = json.loads(raw)
            if message.get("message_id") != message_id:
                continue
            if message.get("error_code"):
                raise MAError(message["error_code"], message.get("details"))
            return message.get("result")

    async def auth(self, token: str) -> dict[str, Any]:
        result = await self.call("auth", {"token": token})
        if not result or not result.get("authenticated"):
            raise RuntimeError("Music Assistant rejected the token")
        return result


def env_or_exit(name: str, hint: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        sys.exit(f"{name} is not set. {hint}")
    return value
