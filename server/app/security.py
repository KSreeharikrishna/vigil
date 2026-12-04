"""Session tokens, signed media URLs, camera device tokens and the current-user dependency."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from datetime import timedelta

import jwt
from fastapi import Depends, HTTPException, Request, WebSocket
from sqlalchemy.orm import Session

from .config import get_settings
from .db import Camera, User, get_db, utcnow

SESSION_COOKIE = "vigil_session"
ALGO = "HS256"


def create_session_token(user_id: int) -> str:
    s = get_settings()
    now = int(time.time())
    payload = {"sub": str(user_id), "iat": now, "exp": now + s.session_days * 86400, "typ": "session"}
    return jwt.encode(payload, s.secret_key, algorithm=ALGO)


def decode_session_token(token: str) -> int | None:
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=[ALGO])
    except jwt.PyJWTError:
        return None
    if data.get("typ") != "session":
        return None
    try:
        return int(data["sub"])
    except (KeyError, ValueError):
        return None


def sign_state(data: dict, minutes: int = 10) -> str:
    payload = dict(data, exp=int(time.time()) + minutes * 60, typ="oauth_state")
    return jwt.encode(payload, get_settings().secret_key, algorithm=ALGO)


def read_state(token: str) -> dict | None:
    try:
        data = jwt.decode(token, get_settings().secret_key, algorithms=[ALGO])
    except jwt.PyJWTError:
        return None
    return data if data.get("typ") == "oauth_state" else None


def _token_from(request_headers, cookies, query) -> str | None:
    auth = request_headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    if cookies.get(SESSION_COOKIE):
        return cookies[SESSION_COOKIE]
    return query.get("token")


def _user_from_token(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    uid = decode_session_token(token)
    return db.get(User, uid) if uid else None


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    # Query-string tokens are only accepted on websockets and signed media, not here.
    user = _user_from_token(db, _token_from(request.headers, request.cookies, {}))
    if not user:
        raise HTTPException(401, "Not signed in")
    return user


def subscribed_user(user: User = Depends(current_user)) -> User:
    if not user.is_subscribed:
        raise HTTPException(402, "An active subscription is required")
    return user


def websocket_user(ws: WebSocket, db: Session) -> User | None:
    return _user_from_token(db, _token_from(ws.headers, ws.cookies, ws.query_params))


# --- Camera device tokens -------------------------------------------------------------

def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_camera_token() -> str:
    return "cam_" + secrets.token_urlsafe(32)


def new_pairing_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(8))


def camera_from_token(db: Session, token: str | None) -> Camera | None:
    if not token:
        return None
    return db.query(Camera).filter(Camera.token_hash == hash_token(token)).one_or_none()


# --- Signed media URLs ------------------------------------------------------------------
# Media lives under data/media/<owner_id>/... and is only served with a short-lived
# signature bound to that owner and path, so <img>/<video> tags work on web and mobile
# without exposing files across accounts.

def _media_sig(owner_id: int, rel_path: str, exp: int) -> str:
    msg = f"{owner_id}:{rel_path}:{exp}".encode()
    return hmac.new(get_settings().secret_key.encode(), msg, hashlib.sha256).hexdigest()[:32]


def media_url(owner_id: int, rel_path: str | None, ttl: int = 3600) -> str | None:
    if not rel_path:
        return None
    exp = int(time.time()) + ttl
    exp -= exp % 300  # round so URLs stay cacheable for a few minutes
    exp += 300
    return f"/api/media/{owner_id}/{rel_path}?exp={exp}&sig={_media_sig(owner_id, rel_path, exp)}"


def check_media_sig(owner_id: int, rel_path: str, exp: int, sig: str) -> bool:
    if exp < time.time():
        return False
    return hmac.compare_digest(_media_sig(owner_id, rel_path, exp), sig)


def pairing_ttl() -> timedelta:
    return timedelta(minutes=15)


__all__ = [
    "SESSION_COOKIE",
    "create_session_token",
    "current_user",
    "subscribed_user",
    "websocket_user",
    "camera_from_token",
    "media_url",
    "check_media_sig",
    "utcnow",
]
