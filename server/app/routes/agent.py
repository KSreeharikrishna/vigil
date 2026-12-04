"""Camera agent (phone / laptop / PC webcam) pairing, live streaming, recognition and uploads,
plus the viewer websockets used by the website and mobile app."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile, WebSocket
from fastapi.websockets import WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import storage
from ..db import Camera, Recording, SessionLocal, User, get_db, utcnow
from ..hub import Viewer, hub, pump
from ..placement import placement
from ..recognition import recognizer
from ..security import camera_from_token, hash_token, new_camera_token, websocket_user
from .serializers import camera_out

log = logging.getLogger("vigil.agent")
router = APIRouter(tags=["agent"])

MAX_FRAME = 700 * 1024
MAX_SEGMENT = 80 * 1024 * 1024
MIN_FRAME_INTERVAL = 1 / 15


class PairIn(BaseModel):
    code: str = Field(min_length=6, max_length=16)
    device_info: str = Field(default="", max_length=255)


@router.post("/api/agent/pair")
def pair(body: PairIn, db: Session = Depends(get_db)):
    code = body.code.strip().upper().replace("-", "").replace(" ", "")
    cam = db.query(Camera).filter(Camera.pairing_code == code).one_or_none()
    if cam is None or not cam.pairing_expires_at or cam.pairing_expires_at < utcnow():
        raise HTTPException(400, "This pairing code is invalid or has expired")
    token = new_camera_token()
    cam.token_hash = hash_token(token)  # replaces (revokes) any previously paired device
    cam.pairing_code = None
    cam.pairing_expires_at = None
    cam.device_info = body.device_info
    db.commit()
    return {"token": token, "camera": camera_out(cam)}


def _agent_camera(db: Session, token: str | None) -> Camera:
    cam = camera_from_token(db, token)
    if cam is None:
        raise HTTPException(401, "Camera not paired")
    owner = db.get(User, cam.owner_id)
    if not owner or not owner.is_subscribed:
        raise HTTPException(402, "Subscription inactive")
    return cam


@router.get("/api/agent/me")
def agent_me(x_camera_token: str | None = Header(None), db: Session = Depends(get_db)):
    return camera_out(_agent_camera(db, x_camera_token))


def _parse_ts(v: str) -> datetime:
    try:
        d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "Bad timestamp") from None
    return d.astimezone(timezone.utc).replace(tzinfo=None) if d.tzinfo else d


@router.post("/api/agent/recordings", status_code=201)
async def upload_recording(
    started_at: str = Form(...), ended_at: str = Form(...), file: UploadFile = File(...),
    x_camera_token: str | None = Header(None), db: Session = Depends(get_db),
):
    cam = _agent_camera(db, x_camera_token)
    if cam.record_mode == "off":
        raise HTTPException(409, "Recording is turned off for this camera")
    data = await file.read(MAX_SEGMENT + 1)
    if len(data) > MAX_SEGMENT:
        raise HTTPException(413, "Segment too large")
    if len(data) < 1000:
        raise HTTPException(400, "Empty segment")
    is_mp4 = data[4:8] == b"ftyp"
    is_webm = data[:4] == b"\x1a\x45\xdf\xa3"
    if not (is_mp4 or is_webm):
        raise HTTPException(400, "Segment must be WebM or MP4")
    ext, mime = ("mp4", "video/mp4") if is_mp4 else ("webm", "video/webm")
    rel = storage.save_bytes(cam.owner_id, "recordings", data, ext)
    start, end = _parse_ts(started_at), _parse_ts(ended_at)
    rec = Recording(owner_id=cam.owner_id, camera_id=cam.id, started_at=start,
                    ended_at=max(end, start), path=rel, mime=mime, size=len(data))
    db.add(rec)
    db.commit()
    return {"id": rec.id}


def _with_db(fn, *args):
    db = SessionLocal()
    try:
        return fn(db, *args)
    finally:
        db.close()


def _auth_agent(db: Session, token: str):
    cam = camera_from_token(db, token)
    if cam is None:
        return None, "not_paired"
    owner = db.get(User, cam.owner_id)
    if not owner or not owner.is_subscribed:
        return None, "subscription_inactive"
    cam.last_seen_at = utcnow()
    db.commit()
    return camera_out(cam) | {"owner_id": cam.owner_id}, None


def _recognize(db: Session, camera_id: int, token: str, faces: list, frame: bytes | None):
    cam = db.get(Camera, camera_id)
    if cam is None or cam.token_hash != hash_token(token):
        return None, None  # camera deleted or re-paired to another device
    cam.last_seen_at = utcnow()
    return recognizer.process(db, cam, faces, frame)


@router.websocket("/ws/agent")
async def agent_ws(ws: WebSocket):
    await ws.accept()
    try:
        hello = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=10))
    except Exception:  # noqa: BLE001
        await ws.close(4400)
        return
    token = str(hello.get("token", ""))
    info, err = await asyncio.to_thread(_with_db, _auth_agent, token)
    if err:
        await ws.send_text(json.dumps({"type": "error", "error": err}))
        await ws.close(4401 if err == "not_paired" else 4402)
        return
    owner_id, camera_id = info["owner_id"], info["id"]
    key = (owner_id, camera_id)
    previous = hub.online.get(key)
    if previous is not None:
        try:
            await previous.close(4409)  # another device took over this camera
        except Exception:  # noqa: BLE001
            pass
    hub.online[key] = ws
    recognizer.camera_connected(owner_id, camera_id)
    hub.publish(owner_id, {"type": "camera_status", "camera_id": camera_id, "online": True})
    await ws.send_text(json.dumps({"type": "config", "camera": info}))
    last_frame = 0.0
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes") is not None:
                data = msg["bytes"]
                now = time.monotonic()
                if len(data) <= MAX_FRAME and data[:3] == b"\xff\xd8\xff" and now - last_frame >= MIN_FRAME_INTERVAL:
                    last_frame = now
                    hub.push_frame(owner_id, camera_id, data)
                continue
            try:
                payload = json.loads(msg.get("text") or "{}")
            except json.JSONDecodeError:
                continue
            if payload.get("type") == "faces":
                faces = payload.get("faces") or []
                if not isinstance(faces, list):
                    continue
                frame = hub.latest_frame.get(key) if faces else None
                overlay, events = await asyncio.to_thread(
                    _with_db, _recognize, camera_id, token, faces, frame)
                if overlay is None:
                    await ws.close(4401)
                    break
                frame_size = payload.get("frame")
                if isinstance(frame_size, list) and len(frame_size) == 2:
                    overlay["frame"] = [int(frame_size[0]), int(frame_size[1])]
                hub.push_overlay(owner_id, camera_id, overlay)
                for ev in events:
                    hub.publish(owner_id, ev)
                await ws.send_text(json.dumps({"type": "result", **overlay}))
            elif payload.get("type") == "motion":
                placement.motion(owner_id, camera_id)
            elif payload.get("type") == "ping":
                await ws.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        pass
    except RuntimeError:
        pass
    finally:
        if hub.online.get(key) is ws:
            del hub.online[key]
            hub.latest_frame.pop(key, None)
            hub.faces_at.pop(key, None)
            recognizer.camera_disconnected(owner_id, camera_id)
            hub.publish(owner_id, {"type": "camera_status", "camera_id": camera_id, "online": False})


def _viewer_auth(db: Session, ws: WebSocket, camera_id: int | None):
    user = websocket_user(ws, db)
    if user is None:
        return None, 4401
    if not user.is_subscribed:
        return None, 4402
    if camera_id is not None:
        cam = db.get(Camera, camera_id)
        if cam is None or cam.owner_id != user.id:
            return None, 4404
    return user.id, None


@router.websocket("/ws/live/{camera_id}")
async def live_ws(ws: WebSocket, camera_id: int):
    owner_id, err = await asyncio.to_thread(_with_db, _viewer_auth, ws, camera_id)
    await ws.accept()
    if err:
        await ws.close(err)
        return
    viewer = Viewer(ws, as_base64=ws.query_params.get("format") == "b64")
    await ws.send_text(json.dumps({"type": "status", "online": hub.camera_online(owner_id, camera_id)}))
    hub.prime(owner_id, camera_id, viewer)
    hub.add_viewer(owner_id, camera_id, viewer)
    await _serve_viewer(ws, viewer)
    hub.remove_viewer(owner_id, camera_id, viewer)


@router.websocket("/ws/events")
async def events_ws(ws: WebSocket):
    owner_id, err = await asyncio.to_thread(_with_db, _viewer_auth, ws, None)
    await ws.accept()
    if err:
        await ws.close(err)
        return
    viewer = Viewer(ws, as_base64=True)
    viewer.queue = asyncio.Queue(maxsize=200)
    hub.add_event_sub(owner_id, viewer)
    await _serve_viewer(ws, viewer)
    hub.remove_event_sub(owner_id, viewer)


async def _serve_viewer(ws: WebSocket, viewer: Viewer) -> None:
    sender = asyncio.create_task(pump(viewer))
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        sender.cancel()
