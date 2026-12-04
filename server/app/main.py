"""Vigil API server. Run with: uvicorn app.main:create_app --factory"""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse

from . import storage
from .billing_plans import PLANS
from .config import get_settings
from .db import Camera, Recording, SessionLocal, User, init_db, utcnow
from .hub import hub
from .placement import placement
from .recognition import close_orphan_visits, recognizer
from .routes import activity, agent, auth, billing, manage
from .routes.serializers import camera_out

log = logging.getLogger("vigil")


def _retention() -> int:
    """Delete recordings older than each subscriber's plan allows."""
    db = SessionLocal()
    removed = 0
    try:
        for user in db.query(User).all():
            days = PLANS.get(user.plan, {}).get("retention_days", 1)
            cut = utcnow() - timedelta(days=days)
            for r in db.query(Recording).filter(Recording.owner_id == user.id,
                                                Recording.started_at < cut).limit(2000):
                storage.delete(user.id, r.path)
                db.delete(r)
                removed += 1
        db.commit()
    finally:
        db.close()
    return removed


async def _background() -> None:
    tick = 0
    while True:
        await asyncio.sleep(3)
        tick += 1
        try:
            for owner_id, ev in await asyncio.to_thread(_sweep):
                hub.publish(owner_id, ev)
            for owner_id, ev in await asyncio.to_thread(_place, dict(hub.latest_frame), hub.faces_recent()):
                hub.publish(owner_id, ev)
                if ev.get("type") == "camera_placement":
                    await _tell_agent(owner_id, ev)
            if tick % 1200 == 1:  # about hourly
                await asyncio.to_thread(_retention)
        except Exception:  # noqa: BLE001
            log.exception("background task failed")


def _sweep() -> list[tuple[int, dict]]:
    db = SessionLocal()
    try:
        return recognizer.sweep(db)
    finally:
        db.close()


def _place(frames, faces_recent) -> list[tuple[int, dict]]:
    db = SessionLocal()
    try:
        return placement.tick(db, frames, faces_recent)
    finally:
        db.close()


async def _tell_agent(owner_id: int, ev: dict) -> None:
    """Let the camera's own screen show its new room."""
    ws = hub.online.get((owner_id, ev["camera_id"]))
    if ws is None:
        return
    db = SessionLocal()
    try:
        cam = db.get(Camera, ev["camera_id"])
        info = camera_out(cam) if cam else None
    finally:
        db.close()
    if info:
        with suppress(Exception):
            await ws.send_text(json.dumps({"type": "config", "camera": info}))


def create_app() -> FastAPI:
    s = get_settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    init_db(s.database_url)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        db = SessionLocal()
        try:
            close_orphan_visits(db)
        finally:
            db.close()
        task = asyncio.create_task(_background())
        yield
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task

    app = FastAPI(title="Vigil", version="0.1.0", lifespan=lifespan,
                  docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        # camera is needed by the agent page; everything else stays off
        resp.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
        return resp

    origins = [o.strip() for o in s.cors_origins.split(",") if o.strip()]
    if origins:
        from fastapi.middleware.cors import CORSMiddleware

        app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=False,
                           allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])

    for r in (auth.router, billing.router, manage.router, activity.router,
              activity.media_router, agent.router):
        app.include_router(r)

    @app.get("/api/health")
    def health():
        return {"ok": True}

    # Android app for direct download (put the APK at <data_dir>/downloads/vigil.apk)
    apk = s.data_dir / "downloads" / "vigil.apk"

    @app.get("/api/app/info")
    def app_info():
        exists = apk.is_file()
        st = apk.stat() if exists else None
        return {"android_apk": exists, "apk_size": st.st_size if st else None,
                "apk_updated": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat() if st else None}

    @app.get("/download/vigil.apk", include_in_schema=False)
    def download_apk():
        if not apk.is_file():
            return JSONResponse({"detail": "The Android app hasn't been uploaded to this server yet"}, status_code=404)
        return FileResponse(apk, media_type="application/vnd.android.package-archive", filename="vigil.apk")

    # Serve the built web app (npm run build in web/) with SPA fallback.
    dist = s.web_dist
    if dist.is_dir():
        index = dist / "index.html"

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith(("api/", "ws/", "download/")):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            target = (dist / path).resolve()
            if path and dist.resolve() in target.parents and target.is_file():
                return FileResponse(target)
            return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
