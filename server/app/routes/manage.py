"""Spaces, rooms (zones), cameras and enrolled people for the signed-in subscriber."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session, selectinload

from .. import storage
from ..billing_plans import plans
from ..config import get_settings
from ..db import Camera, FaceEmbedding, Person, RoomPrint, Space, User, Zone, get_db, utcnow
from ..hub import hub
from ..placement import placement
from ..recognition import recognizer, valid_descriptor
from ..security import new_pairing_code, pairing_ttl, subscribed_user
from ..tenancy import owned
from .serializers import camera_out, iso, person_out, space_out, zone_out

router = APIRouter(prefix="/api", tags=["manage"])

MAX_PHOTO_BYTES = 5 * 1024 * 1024


def limit(user: User, key: str) -> float:
    """The plan's limit, or infinity when the plan has none."""
    plan = plans().get(user.plan)
    if plan is None:
        return 0
    return float("inf") if plan[key] is None else plan[key]


# --- spaces (houses, offices, sites) -----------------------------------------------------

class SpaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    address: str = Field(default="", max_length=255)


class SpacePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    address: str | None = Field(default=None, max_length=255)


def _space_counts(db: Session, user: User) -> tuple[dict[int, int], dict[int, int]]:
    rooms = dict(db.query(Zone.space_id, func.count(Zone.id)).filter(Zone.owner_id == user.id)
                 .group_by(Zone.space_id).all())
    cams = dict(db.query(Zone.space_id, func.count(Camera.id)).join(Camera, Camera.zone_id == Zone.id)
                .filter(Zone.owner_id == user.id).group_by(Zone.space_id).all())
    return rooms, cams


@router.get("/spaces")
def list_spaces(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    rooms, cams = _space_counts(db, user)
    spaces = db.query(Space).filter(Space.owner_id == user.id).order_by(Space.created_at, Space.id).all()
    return [space_out(s, rooms.get(s.id, 0), cams.get(s.id, 0)) for s in spaces]


@router.post("/spaces", status_code=201)
def create_space(body: SpaceIn, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    if db.query(Space).filter(Space.owner_id == user.id).count() >= limit(user, "spaces"):
        raise HTTPException(402, "Your plan's limit on spaces is reached. Upgrade to add more.")
    s = Space(owner_id=user.id, name=body.name.strip(), address=body.address.strip())
    db.add(s)
    db.commit()
    return space_out(s)


@router.patch("/spaces/{space_id}")
def update_space(space_id: int, body: SpacePatch, user: User = Depends(subscribed_user),
                 db: Session = Depends(get_db)):
    s = owned(db, Space, space_id, user)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(s, k, v.strip())
    db.commit()
    rooms, cams = _space_counts(db, user)
    return space_out(s, rooms.get(s.id, 0), cams.get(s.id, 0))


@router.delete("/spaces/{space_id}")
def delete_space(space_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    """Deletes the space and its rooms. Its cameras stay, without a room."""
    s = owned(db, Space, space_id, user)
    if db.query(Space).filter(Space.owner_id == user.id).count() <= 1:
        raise HTTPException(400, "You need at least one space")
    db.delete(s)
    db.commit()
    recognizer.invalidate(user.id)
    placement.invalidate(user.id)
    return {"ok": True}


# --- rooms (zones) ---------------------------------------------------------------------

class ZoneIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    space_id: int | None = None
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}$")
    alert_unknown: bool = True


class ZonePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    space_id: int | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    alert_unknown: bool | None = None


def _default_space(db: Session, user: User) -> Space:
    s = db.query(Space).filter(Space.owner_id == user.id).order_by(Space.created_at, Space.id).first()
    if s is None:
        s = Space(owner_id=user.id, name="Home")
        db.add(s)
        db.flush()
    return s


@router.get("/zones")
def list_zones(space_id: int | None = None, user: User = Depends(subscribed_user),
               db: Session = Depends(get_db)):
    q = db.query(Zone).options(selectinload(Zone.space)).filter(Zone.owner_id == user.id)
    if space_id is not None:
        q = q.filter(Zone.space_id == space_id)
    return [zone_out(z) for z in q.order_by(Zone.name).all()]


@router.post("/zones", status_code=201)
def create_zone(body: ZoneIn, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    if db.query(Zone).filter(Zone.owner_id == user.id).count() >= 200:
        raise HTTPException(400, "Room limit reached")
    space = owned(db, Space, body.space_id, user) if body.space_id is not None else _default_space(db, user)
    z = Zone(owner_id=user.id, **body.model_dump(exclude={"space_id"}), space_id=space.id)
    db.add(z)
    db.commit()
    return zone_out(z)


@router.patch("/zones/{zone_id}")
def update_zone(zone_id: int, body: ZonePatch, user: User = Depends(subscribed_user),
                db: Session = Depends(get_db)):
    z = owned(db, Zone, zone_id, user)
    data = body.model_dump(exclude_none=True)
    if "space_id" in data:
        z.space_id = owned(db, Space, data.pop("space_id"), user).id
    for k, v in data.items():
        setattr(z, k, v)
    db.commit()
    return zone_out(z)


@router.delete("/zones/{zone_id}")
def delete_zone(zone_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    z = owned(db, Zone, zone_id, user)
    db.delete(z)
    db.commit()
    recognizer.invalidate(user.id)
    placement.invalidate(user.id)
    return {"ok": True}


@router.delete("/zones/{zone_id}/learned")
def forget_room_views(zone_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    """Forget what this room looks like (e.g. after redecorating); cameras in it relearn it."""
    owned(db, Zone, zone_id, user)
    db.query(RoomPrint).filter(RoomPrint.owner_id == user.id, RoomPrint.zone_id == zone_id).delete()
    db.commit()
    placement.invalidate(user.id)
    return {"ok": True}


# --- cameras -----------------------------------------------------------------------------

class CameraIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    zone_id: int | None = None
    movable: bool = False
    record_mode: str = Field(default="continuous", pattern="^(continuous|off)$")


class CameraPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    zone_id: int | None = None
    clear_zone: bool = False
    movable: bool | None = None
    record_mode: str | None = Field(default=None, pattern="^(continuous|off)$")


def pairing_out(c: Camera) -> dict:
    base = get_settings().public_url.rstrip("/")
    return {"code": c.pairing_code, "url": f"{base}/camera?pair={c.pairing_code}",
            "expires_at": iso(c.pairing_expires_at)}


@router.get("/cameras")
def list_cameras(user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    cams = (db.query(Camera).options(selectinload(Camera.zone).selectinload(Zone.space))
            .filter(Camera.owner_id == user.id).order_by(Camera.created_at).all())
    return [camera_out(c) for c in cams]


@router.post("/cameras", status_code=201)
def create_camera(body: CameraIn, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    if db.query(Camera).filter(Camera.owner_id == user.id).count() >= limit(user, "cameras"):
        raise HTTPException(402, "Your plan's camera limit is reached. Upgrade to add more.")
    if body.zone_id is not None:
        owned(db, Zone, body.zone_id, user)
    c = Camera(owner_id=user.id, name=body.name, zone_id=body.zone_id, record_mode=body.record_mode,
               movable=body.movable, placed_at=utcnow() if body.zone_id else None,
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
    if body.movable is not None:
        c.movable = body.movable
    if body.clear_zone:
        c.zone_id = None
        c.placement = "placed"
    elif body.zone_id is not None:
        # Setting the room by hand also confirms it: the camera's current view is learned.
        c.zone_id = owned(db, Zone, body.zone_id, user).id
        c.placement, c.placed_by, c.placed_at = "placed", "user", utcnow()
        placement.learn_next(user.id, c.id)
    db.commit()
    db.refresh(c)
    return camera_out(c)


@router.post("/cameras/{camera_id}/confirm-room")
def confirm_room(camera_id: int, user: User = Depends(subscribed_user), db: Session = Depends(get_db)):
    """"This camera is in the right room": learn its current view for that room."""
    c = owned(db, Camera, camera_id, user)
    if c.zone_id is None:
        raise HTTPException(400, "Choose a room for this camera first")
    c.placement = "placed"
    db.commit()
    placement.learn_next(user.id, c.id)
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
    placement.forget_camera(user.id, camera_id)
    placement.invalidate(user.id)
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
