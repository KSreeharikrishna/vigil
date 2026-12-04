"""In-memory fan-out of live frames and account events.

Everything is keyed by owner_id first, so a viewer can only ever be attached to its own
account's cameras. This runs in one process; for several workers, swap it for Redis pub/sub.
"""

from __future__ import annotations

import asyncio
import base64
import json
import time
from dataclasses import dataclass, field

from fastapi import WebSocket


@dataclass(eq=False)
class Viewer:
    ws: WebSocket
    as_base64: bool  # React Native clients prefer text frames
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=3))


class Hub:
    def __init__(self) -> None:
        self.latest_frame: dict[tuple[int, int], bytes] = {}
        self.overlays: dict[tuple[int, int], dict] = {}
        self.viewers: dict[tuple[int, int], set[Viewer]] = {}
        self.event_subs: dict[int, set[Viewer]] = {}
        self.online: dict[tuple[int, int], WebSocket] = {}
        self.faces_at: dict[tuple[int, int], float] = {}  # monotonic time faces were last seen

    # --- cameras ---------------------------------------------------------------------
    def camera_online(self, owner_id: int, camera_id: int) -> bool:
        return (owner_id, camera_id) in self.online

    def push_frame(self, owner_id: int, camera_id: int, jpeg: bytes) -> None:
        key = (owner_id, camera_id)
        self.latest_frame[key] = jpeg
        for v in list(self.viewers.get(key, ())):
            msg = (
                json.dumps({"type": "frame", "data": base64.b64encode(jpeg).decode()})
                if v.as_base64
                else jpeg
            )
            _offer(v, msg)

    def push_overlay(self, owner_id: int, camera_id: int, overlay: dict) -> None:
        key = (owner_id, camera_id)
        self.overlays[key] = overlay
        if overlay.get("faces"):
            self.faces_at[key] = time.monotonic()
        text = json.dumps({"type": "overlay", **overlay})
        for v in list(self.viewers.get(key, ())):
            _offer(v, text)

    def prime(self, owner_id: int, camera_id: int, v: Viewer) -> None:
        """Give a new viewer the latest frame straight away instead of a blank screen."""
        frame = self.latest_frame.get((owner_id, camera_id))
        if frame:
            _offer(v, json.dumps({"type": "frame", "data": base64.b64encode(frame).decode()})
                   if v.as_base64 else frame)

    def add_viewer(self, owner_id: int, camera_id: int, v: Viewer) -> None:
        self.viewers.setdefault((owner_id, camera_id), set()).add(v)

    def remove_viewer(self, owner_id: int, camera_id: int, v: Viewer) -> None:
        self.viewers.get((owner_id, camera_id), set()).discard(v)

    def faces_recent(self, seconds: float = 4.0) -> set[tuple[int, int]]:
        cut = time.monotonic() - seconds
        return {k for k, t in self.faces_at.items() if t >= cut}

    # --- account events ----------------------------------------------------------------
    def add_event_sub(self, owner_id: int, v: Viewer) -> None:
        self.event_subs.setdefault(owner_id, set()).add(v)

    def remove_event_sub(self, owner_id: int, v: Viewer) -> None:
        self.event_subs.get(owner_id, set()).discard(v)

    def publish(self, owner_id: int, event: dict) -> None:
        text = json.dumps(event, default=str)
        for v in list(self.event_subs.get(owner_id, ())):
            _offer(v, text)


def _offer(v: Viewer, msg) -> None:
    """Queue a message, dropping the oldest if the client is slow (live video, not a log)."""
    try:
        v.queue.put_nowait(msg)
    except asyncio.QueueFull:
        try:
            v.queue.get_nowait()
        except asyncio.QueueEmpty:
            pass
        try:
            v.queue.put_nowait(msg)
        except asyncio.QueueFull:
            pass


async def pump(v: Viewer) -> None:
    while True:
        msg = await v.queue.get()
        if isinstance(msg, bytes):
            await v.ws.send_bytes(msg)
        else:
            await v.ws.send_text(msg)


hub = Hub()
