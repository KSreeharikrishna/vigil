"""Google sign-in (OAuth 2.0 authorization code flow), shared by the website and mobile app."""

from __future__ import annotations

import secrets
import shutil
from datetime import timedelta
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session

from .. import storage
from ..config import get_settings
from ..db import LoginCode, Space, User, Zone, get_db, utcnow
from ..recognition import recognizer
from ..security import (
    SESSION_COOKIE,
    create_session_token,
    current_user,
    read_state,
    sign_state,
)
from .serializers import user_out

router = APIRouter(prefix="/api", tags=["auth"])

GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
NONCE_COOKIE = "vigil_oauth_nonce"


def callback_url() -> str:
    return get_settings().public_url.rstrip("/") + "/api/auth/google/callback"


def set_session_cookie(resp: Response, token: str) -> None:
    s = get_settings()
    resp.set_cookie(
        SESSION_COOKIE, token, max_age=s.session_days * 86400, httponly=True,
        secure=s.cookie_secure, samesite="lax", path="/",
    )


def upsert_user(db: Session, sub: str, email: str, name: str, picture: str) -> User:
    user = db.query(User).filter(User.google_sub == sub).one_or_none()
    if user is None:
        user = User(google_sub=sub, email=email, name=name or email.split("@")[0], picture=picture)
        db.add(user)
        db.flush()
        home = Space(owner_id=user.id, name="Home")
        db.add(home)
        db.flush()
        db.add(Zone(owner_id=user.id, space_id=home.id, name="Main entrance", color="#6366f1"))
    else:
        user.email, user.name, user.picture = email, name or user.name, picture or user.picture
    db.commit()
    return user


@router.get("/auth/config")
def auth_config():
    s = get_settings()
    return {"google": s.google_enabled, "dev_login": s.dev_login,
            "dev_login_passcode": bool(s.dev_login and s.dev_login_passcode),
            "stripe": s.stripe_enabled, "demo_billing": s.demo_billing}


@router.get("/auth/google/start")
def google_start(app_redirect: str | None = None):
    s = get_settings()
    if not s.google_enabled:
        raise HTTPException(503, "Google sign-in is not configured on this server")
    if app_redirect and not any(app_redirect.startswith(p) for p in s.redirect_prefixes):
        raise HTTPException(400, "Redirect not allowed")
    nonce = secrets.token_urlsafe(16)
    state = sign_state({"nonce": nonce, "app": app_redirect})
    params = {
        "client_id": s.google_client_id,
        "redirect_uri": callback_url(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "prompt": "select_account",
    }
    resp = RedirectResponse(f"{GOOGLE_AUTH}?{urlencode(params)}", status_code=302)
    resp.set_cookie(NONCE_COOKIE, nonce, max_age=600, httponly=True,
                    secure=s.cookie_secure, samesite="lax", path="/api/auth")
    return resp


def _verify_google_id_token(raw: str) -> dict:
    return google_id_token.verify_oauth2_token(
        raw, google_requests.Request(), get_settings().google_client_id
    )


@router.get("/auth/google/callback")
def google_callback(request: Request, db: Session = Depends(get_db), code: str = "",
                    state: str = "", error: str = ""):
    s = get_settings()
    web = s.public_url.rstrip("/")
    if error:
        return RedirectResponse(f"{web}/login?error={error}", status_code=302)
    st = read_state(state)
    cookie_nonce = request.cookies.get(NONCE_COOKIE)
    if not st or not code or not cookie_nonce or st.get("nonce") != cookie_nonce:
        return RedirectResponse(f"{web}/login?error=invalid_state", status_code=302)
    try:
        r = httpx.post(GOOGLE_TOKEN, timeout=15, data={
            "code": code, "client_id": s.google_client_id,
            "client_secret": s.google_client_secret,
            "redirect_uri": callback_url(), "grant_type": "authorization_code",
        })
        r.raise_for_status()
        info = _verify_google_id_token(r.json()["id_token"])
    except Exception:  # noqa: BLE001 - any failure here is a failed sign-in
        return RedirectResponse(f"{web}/login?error=google_failed", status_code=302)
    if info.get("nonce") != cookie_nonce or not info.get("email_verified"):
        return RedirectResponse(f"{web}/login?error=unverified", status_code=302)

    user = upsert_user(db, info["sub"], info["email"], info.get("name", ""), info.get("picture", ""))
    if st.get("app"):
        login_code = secrets.token_urlsafe(32)
        db.add(LoginCode(code=login_code, user_id=user.id,
                         expires_at=utcnow() + timedelta(minutes=2)))
        db.commit()
        sep = "&" if "?" in st["app"] else "?"
        resp = RedirectResponse(f"{st['app']}{sep}code={login_code}", status_code=302)
    else:
        resp = RedirectResponse(f"{web}/app", status_code=302)
        set_session_cookie(resp, create_session_token(user.id))
    resp.delete_cookie(NONCE_COOKIE, path="/api/auth")
    return resp


class ExchangeIn(BaseModel):
    code: str


@router.post("/auth/exchange")
def exchange(body: ExchangeIn, db: Session = Depends(get_db)):
    lc = db.get(LoginCode, body.code)
    if not lc or lc.expires_at < utcnow():
        raise HTTPException(400, "Code expired, please sign in again")
    user_id = lc.user_id
    db.delete(lc)
    db.commit()
    user = db.get(User, user_id)
    return {"token": create_session_token(user_id), "user": user_out(user)}


class DevLoginIn(BaseModel):
    email: EmailStr
    name: str = ""
    passcode: str = ""


@router.post("/auth/dev-login")
def dev_login(body: DevLoginIn, response: Response, db: Session = Depends(get_db)):
    """Local demo sign-in without Google. Only exists when VIGIL_DEV_LOGIN=1."""
    s = get_settings()
    if not s.dev_login:
        raise HTTPException(404)
    if s.dev_login_passcode and not secrets.compare_digest(body.passcode, s.dev_login_passcode):
        raise HTTPException(403, "Wrong demo passcode")
    email = body.email.lower()
    user = upsert_user(db, f"dev:{email}", email, body.name, "")
    token = create_session_token(user.id)
    set_session_cookie(response, token)
    return {"token": token, "user": user_out(user)}


@router.post("/auth/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.delete("/me")
def delete_account(response: Response, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    """Delete the account and every camera, person, face, log and recording it owns."""
    if user.stripe_subscription_id and get_settings().stripe_enabled:
        from .billing import cancel_subscription_now

        cancel_subscription_now(user.stripe_subscription_id)
    owner_id = user.id
    db.delete(user)
    db.commit()
    shutil.rmtree(storage.owner_dir(owner_id), ignore_errors=True)
    recognizer.invalidate(owner_id)
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}
