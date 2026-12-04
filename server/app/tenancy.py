"""Tenant isolation helpers. Every lookup of a tenant-owned row goes through `owned()`."""

from __future__ import annotations

from typing import TypeVar

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .db import Camera, Person, Space, User, Zone

T = TypeVar("T")


def owned(db: Session, model: type[T], obj_id: int | None, user: User) -> T:
    """Fetch a row by id only if it belongs to the user. Other accounts' rows are a 404,
    so ids from another subscriber cannot even be confirmed to exist."""
    obj = db.get(model, obj_id) if obj_id is not None else None
    if obj is None or getattr(obj, "owner_id", None) != user.id:
        raise HTTPException(404, "Not found")
    return obj


def zone_names(db: Session, user: User) -> dict[int, str]:
    """Room labels. With more than one space, rooms read "Space › Room"."""
    spaces = {s.id: s.name for s in db.query(Space).filter(Space.owner_id == user.id)}
    zones = db.query(Zone).filter(Zone.owner_id == user.id).all()
    if len(spaces) > 1:
        return {z.id: f"{spaces[z.space_id]} › {z.name}" if z.space_id in spaces else z.name
                for z in zones}
    return {z.id: z.name for z in zones}


def space_of_zones(db: Session, user: User) -> dict[int, int | None]:
    return {z.id: z.space_id for z in db.query(Zone).filter(Zone.owner_id == user.id)}


def camera_names(db: Session, user: User) -> dict[int, str]:
    return {c.id: c.name for c in db.query(Camera).filter(Camera.owner_id == user.id)}


def person_photos(db: Session, user: User) -> dict[int, str | None]:
    return {p.id: p.photo_path for p in db.query(Person).filter(Person.owner_id == user.id)}
