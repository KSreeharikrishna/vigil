from __future__ import annotations

from datetime import datetime

from ..billing_plans import camera_limit, monthly_total, plans
from ..db import Alert, Camera, Person, Recording, Space, User, Visit, Zone
from ..hub import hub
from ..security import media_url


def iso(d: datetime | None) -> str | None:
    return d.isoformat() + "Z" if d else None


def user_out(u: User) -> dict:
    plan = plans().get(u.plan)
    return {
        "id": u.id, "email": u.email, "name": u.name, "picture": u.picture,
        "plan": u.plan, "plan_name": plan["name"] if plan else None,
        "subscription_status": u.subscription_status, "subscribed": u.is_subscribed,
        "current_period_end": iso(u.current_period_end),
        "camera_quantity": u.camera_quantity,
        "monthly_total": monthly_total(u.plan, u.camera_quantity) if u.camera_quantity else None,
        "limits": {"cameras": camera_limit(u.plan, u.camera_quantity),
                   "max_cameras": plan["max_cameras"],
                   "retention_days": plan["retention_days"]} if plan else None,
    }


def space_out(s: Space, rooms: int = 0, cameras: int = 0) -> dict:
    return {"id": s.id, "name": s.name, "address": s.address, "rooms": rooms, "cameras": cameras,
            "created_at": iso(s.created_at)}


def zone_out(z: Zone) -> dict:
    return {"id": z.id, "name": z.name, "color": z.color, "alert_unknown": z.alert_unknown,
            "space_id": z.space_id, "space_name": z.space.name if z.space else None}


def camera_out(c: Camera) -> dict:
    return {
        "id": c.id, "name": c.name, "zone_id": c.zone_id,
        "zone_name": c.zone.name if c.zone else None,
        "space_id": c.zone.space_id if c.zone else None,
        "space_name": c.zone.space.name if c.zone and c.zone.space else None,
        "movable": c.movable, "placement": c.placement if c.zone_id else "none",
        "placed_by": c.placed_by, "placed_at": iso(c.placed_at),
        "record_mode": c.record_mode, "device_info": c.device_info,
        "paired": c.token_hash is not None, "online": hub.camera_online(c.owner_id, c.id),
        "last_seen_at": iso(c.last_seen_at), "created_at": iso(c.created_at),
    }


def person_out(p: Person) -> dict:
    return {
        "id": p.id, "name": p.name, "role": p.role, "consent": p.consent,
        "photo_url": media_url(p.owner_id, p.photo_path),
        "zone_ids": sorted(z.id for z in p.zones), "faces": len(p.embeddings),
        "created_at": iso(p.created_at),
    }


def visit_out(v: Visit, zones: dict[int, str] | None = None, cams: dict[int, str] | None = None,
              photos: dict[int, str | None] | None = None) -> dict:
    return {
        "person_photo_url": media_url(v.owner_id, (photos or {}).get(v.person_id)) if v.person_id else None,
        "id": v.id, "person_id": v.person_id, "label": v.label, "zone_id": v.zone_id,
        "zone_name": (zones or {}).get(v.zone_id), "camera_id": v.camera_id,
        "camera_name": (cams or {}).get(v.camera_id), "authorized": v.authorized,
        "entered_at": iso(v.entered_at), "exited_at": iso(v.exited_at),
        "last_seen_at": iso(v.last_seen_at),
        "snapshot_url": media_url(v.owner_id, v.snapshot_path),
    }


def alert_out(a: Alert, zones: dict[int, str] | None = None, cams: dict[int, str] | None = None) -> dict:
    return {
        "id": a.id, "kind": a.kind, "message": a.message, "person_id": a.person_id,
        "zone_id": a.zone_id, "zone_name": (zones or {}).get(a.zone_id),
        "camera_id": a.camera_id, "camera_name": (cams or {}).get(a.camera_id),
        "visit_id": a.visit_id, "snapshot_url": media_url(a.owner_id, a.snapshot_path),
        "created_at": iso(a.created_at), "acknowledged_at": iso(a.acknowledged_at),
    }


def recording_out(r: Recording, cams: dict[int, str] | None = None) -> dict:
    return {
        "id": r.id, "camera_id": r.camera_id, "camera_name": (cams or {}).get(r.camera_id),
        "started_at": iso(r.started_at), "ended_at": iso(r.ended_at),
        "duration": max(0, int((r.ended_at - r.started_at).total_seconds())),
        "mime": r.mime, "size": r.size, "url": media_url(r.owner_id, r.path, ttl=4 * 3600),
    }
