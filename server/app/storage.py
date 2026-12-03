"""Per-subscriber media storage: data/media/<owner_id>/<kind>/<date>/<random>.<ext>."""

from __future__ import annotations

import secrets
from pathlib import Path

from .config import get_settings
from .db import utcnow


def media_root() -> Path:
    root = get_settings().data_dir / "media"
    root.mkdir(parents=True, exist_ok=True)
    return root


def owner_dir(owner_id: int) -> Path:
    return media_root() / str(int(owner_id))


def save_bytes(owner_id: int, kind: str, data: bytes, ext: str) -> str:
    """Store data for one owner and return the path relative to that owner's folder."""
    day = utcnow().strftime("%Y-%m-%d")
    rel = f"{kind}/{day}/{secrets.token_hex(12)}.{ext}"
    path = owner_dir(owner_id) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return rel


def resolve(owner_id: int, rel: str) -> Path | None:
    """Resolve a stored file, refusing anything that escapes the owner's folder."""
    base = owner_dir(owner_id).resolve()
    path = (base / rel).resolve()
    if base not in path.parents or not path.is_file():
        return None
    return path


def delete(owner_id: int, rel: str | None) -> None:
    if not rel:
        return
    path = resolve(owner_id, rel)
    if path:
        path.unlink(missing_ok=True)
