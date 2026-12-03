"""Zones, cameras and enrolled people for the signed-in subscriber."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, selectinload

from .. import storage
from ..billing_plans import PLANS
from ..config import get_settings
from ..db import Camera, FaceEmbedding, Person, User, Zone, get_db, utcnow
from ..hub import hub
from ..recognition import recognizer, valid_descriptor
from ..security import new_pairing_code, pairing_ttl, subscribed_user
from ..tenancy import owned
from .serializers import camera_out, iso, person_out, zone_out

router = APIRouter(prefix="/api", tags=["manage"])

MAX_PHOTO_BYTES = 5 * 1024 * 1024


def limit(user: User, key: str) -> int:
    return PLANS[user.plan][key] if user.plan in PLANS else 0


# --- zones -------------------------------------------------------------------------------

class ZoneIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}$")
    alert_unknown: bool = True


class ZonePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    alert_unknown: bool | None = None


@router.get("/zones")
def list_zones(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    zones = db.query(Zone).filter(Zone.owner_id == user.id).order_by(Zone.name).all()
    return [zone_out(z) for z in zones]


@router.post("/zones", status_code=201)
def create_zone(body: ZoneIn, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    if db.query(Zone).filter(Zone.owner_id == user.id).count() >= 50:
        raise HTTPException(400, "Zone limit reached")
    z = Zone(owner_id=user.id, **body.model_dump())
    db.add(z)
    db.commit()
    return zone_out(z)


@router.patch("/zones/{zone_id}")
def update_zone(zone_id: int, body: ZonePatch, user: User = Depends(subscribed_user),
                db: Session = Depends(get_db)):
    z = owned(db, Zone, zone_id, user)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(z, k, v)
    db.commit()
    return zone_out(z)


@router.delete("/zones/{zone_id}")
def delete_zone(zone_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    z = owned(db, Zone, zone_id, user)
    db.delete(z)
    db.commit()
    recognizer.invalidate(user.id)
    return {"ok": True}


# --- cameras -----------------------------------------------------------------------------

class CameraIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    zone_id: int | None = None
    record_mode: str = Field(default="continuous", pattern="^(continuous|off)$")


class CameraPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    zone_id: int | None = None
    clear_zone: bool = False
    record_mode: str | None = Field(default=None, pattern="^(continuous|off)$")


def pairing_out(c: Camera) -> dict:
    base = get_settings().public_url.rstrip("/")
    return {"code": c.pairing_code, "url": f"{base}/camera?pair={c.pairing_code}",
            "expires_at": iso(c.pairing_expires_at)}


@router.get("/cameras")
def list_cameras(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    cams = (db.query(Camera).options(selectinload(Camera.zone))
            .filter(Camera.owner_id == user.id).order_by(Camera.created_at).all())
    return [camera_out(c) for c in cams]


@router.post("/cameras", status_code=201)
def create_camera(body: CameraIn, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    if db.query(Camera).filter(Camera.owner_id == user.id).count() >= limit(user, "cameras"):
        raise HTTPException(402, "Your plan's camera limit is reached. Upgrade to add more.")
    if body.zone_id is not None:
        owned(db, Zone, body.zone_id, user)
    c = Camera(owner_id=user.id, name=body.name, zone_id=body.zone_id, record_mode=body.record_mode,
               pairing_code=new_pairing_code(), pairing_expires_at=utcnow() + pairing_ttl())
    db.add(c)
    db.commit()
    return {**camera_out(c), "pairing": pairing_out(c)}


@router.patch("/cameras/{camera_id}")
def update_camera(camera_id: int, body: CameraPatch, user: User = Depends(subscribed_user),
                  db: Session = Depends(get_db)):
    c = owned(db, Camera, camera_id, user)
    if body.name is not None:
        c.name = body.name
    if body.record_mode is not None:
        c.record_mode = body.record_mode
    if body.clear_zone:
        c.zone_id = None
    elif body.zone_id is not None:
        c.zone_id = owned(db, Zone, body.zone_id, user).id
    db.commit()
    db.refresh(c)
    return camera_out(c)


@router.post("/cameras/{camera_id}/pair")
def repair_camera(camera_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    """New pairing code. The device currently paired keeps working until the code is used."""
    c = owned(db, Camera, camera_id, user)
    c.pairing_code = new_pairing_code()
    c.pairing_expires_at = utcnow() + pairing_ttl()
    db.commit()
    return pairing_out(c)


@router.delete("/cameras/{camera_id}")
def delete_camera(camera_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    c = owned(db, Camera, camera_id, user)
    db.delete(c)
    db.commit()
    # A connected agent notices on its next message that its camera is gone and is closed.
    recognizer.forget_camera(user.id, camera_id)
    return {"ok": True}


@router.get("/cameras/{camera_id}/snapshot")
def camera_snapshot(camera_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    owned(db, Camera, camera_id, user)
    frame = hub.latest_frame.get((user.id, camera_id))
    if not frame:
        raise HTTPException(404, "No frame yet")
    return Response(frame, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


# --- people ------------------------------------------------------------------------------

def _parse_descriptors(raw: str) -> list[list[float]]:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise HTTPException(400, "Invalid face data") from None
    if not isinstance(data, list) or not data or len(data) > 10:
        raise HTTPException(400, "Send between 1 and 10 face descriptors")
    if not all(valid_descriptor(d) for d in data):
        raise HTTPException(400, "Invalid face descriptor")
    return data


def _parse_zone_ids(db: Session, user: User, raw: str | list[int]) -> list[Zone]:
    ids = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(ids, list):
        raise HTTPException(400, "zone_ids must be a list")
    return [owned(db, Zone, int(i), user) for i in ids]


async def _read_photo(photo: UploadFile | None) -> bytes | None:
    if photo is None:
        return None
    data = await photo.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo too large (max 5 MB)")
    if not (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n" or data[8:12] == b"WEBP"):
        raise HTTPException(400, "Photo must be JPEG, PNG or WebP")
    return data


def _ext(data: bytes) -> str:
    return "png" if data[:4] == b"\x89PNG" else "webp" if data[8:12] == b"WEBP" else "jpg"


def _load_person(db: Session, person_id: int, user: User) -> Person:
    owned(db, Person, person_id, user)
    return (db.query(Person).options(selectinload(Person.zones), selectinload(Person.embeddings))
            .filter(Person.id == person_id).one())


@router.get("/people")
def list_people(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    people = (db.query(Person).options(selectinload(Person.zones), selectinload(Person.embeddings))
              .filter(Person.owner_id == user.id).order_by(Person.name).all())
    return [person_out(p) for p in people]


@router.post("/people", status_code=201)
async def create_person(
    name: str = Form(..., min_length=1, max_length=120),
    role: str = Form("", max_length=120),
    consent: bool = Form(False),
    zone_ids: str = Form("[]"),
    descriptors: str = Form(...),
    photo: UploadFile | None = File(None),
    user: User = Depends(subscribed_user),
    db: Session = Depends(get_db),
):
    if not consent:
        raise HTTPException(400, "Confirm the person has agreed to face enrolment")
    if db.query(Person).filter(Person.owner_id == user.id).count() >= limit(user, "people"):
        raise HTTPException(402, "Your plan's people limit is reached. Upgrade to add more.")
    vecs = _parse_descriptors(descriptors)
    zones = _parse_zone_ids(db, user, zone_ids)
    data = await _read_photo(photo)
    p = Person(owner_id=user.id, name=name.strip(), role=role.strip(), consent=True, zones=zones)
    if data:
        p.photo_path = storage.save_bytes(user.id, "people", data, _ext(data))
    p.embeddings = [FaceEmbedding(owner_id=user.id, vector_json=json.dumps(v)) for v in vecs]
    db.add(p)
    db.commit()
    recognizer.invalidate(user.id)
    return person_out(_load_person(db, p.id, user))


class PersonPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: str | None = Field(default=None, max_length=120)
    zone_ids: list[int] | None = None


@router.patch("/people/{person_id}")
def update_person(person_id: int, body: PersonPatch, user: User = Depends(subscribed_user),
                  db: Session = Depends(get_db)):
    p = _load_person(db, person_id, user)
    if body.name is not None:
        p.name = body.name.strip()
    if body.role is not None:
        p.role = body.role.strip()
    if body.zone_ids is not None:
        p.zones = _parse_zone_ids(db, user, body.zone_ids)
    db.commit()
    recognizer.invalidate(user.id)
    return person_out(p)


@router.post("/people/{person_id}/faces")
async def add_faces(person_id: int, descriptors: str = Form(...), photo: UploadFile | None = File(None),
                    user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    p = _load_person(db, person_id, user)
    vecs = _parse_descriptors(descriptors)
    if len(p.embeddings) + len(vecs) > 20:
        raise HTTPException(400, "Up to 20 face samples per person")
    for v in vecs:
        p.embeddings.append(FaceEmbedding(owner_id=user.id, vector_json=json.dumps(v)))
    data = await _read_photo(photo)
    if data and not p.photo_path:
        p.photo_path = storage.save_bytes(user.id, "people", data, _ext(data))
    db.commit()
    recognizer.invalidate(user.id)
    return person_out(p)


@router.delete("/people/{person_id}")
def delete_person(person_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    p = owned(db, Person, person_id, user)
    storage.delete(user.id, p.photo_path)
    db.delete(p)
    db.commit()
    recognizer.invalidate(user.id)
    return {"ok": True}
