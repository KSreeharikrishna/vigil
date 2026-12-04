"""Entry/exit log, alerts, recordings, overview and signed media for the signed-in subscriber."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from .. import storage
from ..db import Alert, Camera, Person, Recording, User, Visit, Zone, get_db, utcnow
from ..hub import hub
from ..recognition import recognizer
from ..security import check_media_sig, subscribed_user
from ..security import media_url
from ..tenancy import camera_names, owned, person_photos, zone_names
from .serializers import alert_out, iso, recording_out, visit_out

router = APIRouter(prefix="/api", tags=["activity"])


def _parse_dt(v: str | None) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, f"Bad date: {v}") from None
    if d.tzinfo:
        d = d.astimezone(timezone.utc).replace(tzinfo=None)
    return d


def _visits_query(db: Session, user: User, start, end, person_id, zone_id, camera_id, status,
                  space_id=None):
    q = db.query(Visit).filter(Visit.owner_id == user.id)
    if space_id is not None:
        rooms = [z.id for z in db.query(Zone.id).filter(Zone.owner_id == user.id, Zone.space_id == space_id)]
        q = q.filter(Visit.zone_id.in_(rooms))
    if start:
        q = q.filter(Visit.entered_at >= _parse_dt(start))
    if end:
        q = q.filter(Visit.entered_at < _parse_dt(end))
    if person_id is not None:
        q = q.filter(Visit.person_id == person_id)
    if zone_id is not None:
        q = q.filter(Visit.zone_id == zone_id)
    if camera_id is not None:
        q = q.filter(Visit.camera_id == camera_id)
    if status == "unknown":
        q = q.filter(Visit.person_id.is_(None))
    elif status == "violation":
        q = q.filter(Visit.person_id.is_not(None), Visit.authorized.is_(False))
    elif status == "authorized":
        q = q.filter(Visit.authorized.is_(True))
    elif status == "inside":
        q = q.filter(Visit.exited_at.is_(None))
    return q.order_by(Visit.entered_at.desc())


@router.get("/visits")
def list_visits(
    start: str | None = None, end: str | None = None, person_id: int | None = None,
    zone_id: int | None = None, camera_id: int | None = None, space_id: int | None = None,
    status: str | None = Query(None, pattern="^(unknown|violation|authorized|inside)$"),
    limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
    user: User = Depends(subscribed_user), db: Session = Depends(get_db),
):
    q = _visits_query(db, user, start, end, person_id, zone_id, camera_id, status, space_id)
    total = q.count()
    zones, cams, photos = zone_names(db, user), camera_names(db, user), person_photos(db, user)
    items = [visit_out(v, zones, cams, photos) for v in q.offset(offset).limit(limit).all()]
    return {"total": total, "items": items}


@router.get("/visits.csv")
def export_visits(
    start: str | None = None, end: str | None = None, person_id: int | None = None,
    zone_id: int | None = None, camera_id: int | None = None, space_id: int | None = None,
    status: str | None = Query(None, pattern="^(unknown|violation|authorized|inside)$"),
    user: User = Depends(subscribed_user), db: Session = Depends(get_db),
):
    q = _visits_query(db, user, start, end, person_id, zone_id, camera_id, status, space_id).limit(50000)
    zones, cams = zone_names(db, user), camera_names(db, user)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["person", "room", "camera", "authorized", "entered_utc", "exited_utc", "minutes"])
    for v in q:
        mins = round(((v.exited_at or v.last_seen_at) - v.entered_at).total_seconds() / 60, 1)
        w.writerow([v.label, zones.get(v.zone_id, ""), cams.get(v.camera_id, ""),
                    "yes" if v.authorized else "no", iso(v.entered_at), iso(v.exited_at) or "", mins])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=vigil-activity.csv"})


@router.get("/alerts")
def list_alerts(unacknowledged: bool = False, limit: int = Query(100, ge=1, le=500),
                offset: int = Query(0, ge=0), user: User = Depends(subscribed_user),
                db: Session = Depends(get_db)):
    q = db.query(Alert).filter(Alert.owner_id == user.id)
    if unacknowledged:
        q = q.filter(Alert.acknowledged_at.is_(None))
    total = q.count()
    unread = db.query(Alert).filter(Alert.owner_id == user.id, Alert.acknowledged_at.is_(None)).count()
    zones, cams = zone_names(db, user), camera_names(db, user)
    rows = q.order_by(Alert.created_at.desc()).offset(offset).limit(limit).all()
    return {"total": total, "unacknowledged": unread, "items": [alert_out(a, zones, cams) for a in rows]}


@router.post("/alerts/{alert_id}/ack")
def ack_alert(alert_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    a = owned(db, Alert, alert_id, user)
    a.acknowledged_at = a.acknowledged_at or utcnow()
    db.commit()
    return alert_out(a)


@router.post("/alerts/ack-all")
def ack_all(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    n = (db.query(Alert).filter(Alert.owner_id == user.id, Alert.acknowledged_at.is_(None))
         .update({Alert.acknowledged_at: utcnow()}))
    db.commit()
    return {"acknowledged": n}


@router.get("/recordings")
def list_recordings(camera_id: int | None = None, day: str | None = None,
                    start: str | None = None, end: str | None = None, limit: int = Query(200, ge=1, le=1000), user: User = Depends(subscribed_user),
                    db: Session = Depends(get_db)):
    q = db.query(Recording).filter(Recording.owner_id == user.id)
    if camera_id is not None:
        q = q.filter(Recording.camera_id == camera_id)
    if day:
        try:
            d0 = datetime.fromisoformat(day)
        except ValueError:
            raise HTTPException(400, "day must be YYYY-MM-DD") from None
        q = q.filter(Recording.started_at >= d0, Recording.started_at < d0 + timedelta(days=1))
    if start:
        q = q.filter(Recording.started_at >= _parse_dt(start))
    if end:
        q = q.filter(Recording.started_at < _parse_dt(end))
    cams = camera_names(db, user)
    return [recording_out(r, cams) for r in q.order_by(Recording.started_at.desc()).limit(limit)]


@router.delete("/recordings/{rec_id}")
def delete_recording(rec_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    r = owned(db, Recording, rec_id, user)
    storage.delete(user.id, r.path)
    db.delete(r)
    db.commit()
    return {"ok": True}


@router.get("/overview")
def overview(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    since = utcnow() - timedelta(hours=24)
    cams = db.query(Camera).filter(Camera.owner_id == user.id).all()
    zones, cam_names = zone_names(db, user), {c.id: c.name for c in cams}
    visits_24h = db.query(Visit).filter(Visit.owner_id == user.id, Visit.entered_at >= since)
    present = recognizer.present(user.id)
    photos = person_photos(db, user)
    for p in present:
        p["photo_url"] = media_url(user.id, photos.get(p["person_id"])) if p["person_id"] else None
        p["zone_name"] = zones.get(p["zone_id"])
        p["camera_name"] = cam_names.get(p["camera_id"])
    recent = (db.query(Alert).filter(Alert.owner_id == user.id)
              .order_by(Alert.created_at.desc()).limit(8).all())
    return {
        "cameras": {"total": len(cams), "online": sum(hub.camera_online(user.id, c.id) for c in cams)},
        "people": db.query(Person).filter(Person.owner_id == user.id).count(),
        "visits_24h": visits_24h.count(),
        "unknown_24h": visits_24h.filter(Visit.person_id.is_(None)).count(),
        "alerts_unacknowledged": db.query(Alert).filter(
            Alert.owner_id == user.id, Alert.acknowledged_at.is_(None)).count(),
        "present": present,
        "recent_alerts": [alert_out(a, zones, cam_names) for a in recent],
    }


# Signed media: no session needed, the signature is bound to the owner and the path.
media_router = APIRouter(tags=["media"])


@media_router.get("/api/media/{owner_id}/{rel_path:path}")
def media(owner_id: int, rel_path: str, exp: int = 0, sig: str = ""):
    if not check_media_sig(owner_id, rel_path, exp, sig):
        raise HTTPException(403, "Link expired")
    path = storage.resolve(owner_id, rel_path)
    if not path:
        raise HTTPException(404)
    media_type = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp",
                  "webm": "video/webm", "mp4": "video/mp4"}.get(path.suffix[1:], "application/octet-stream")
    return FileResponse(path, media_type=media_type, headers={"Cache-Control": "private, max-age=300"})
