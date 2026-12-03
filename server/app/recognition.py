"""Face matching, presence tracking (entry/exit times) and zone rules.

The camera agent runs face detection and computes a 128-d descriptor per face in the
browser (face-api). The server owns the decisions: who it is, whether they may be in
this zone, when they entered and left, and whether to raise an alert.

`process()` and `sweep()` are synchronous and touch the database; call them from a worker
thread. They return events, which the caller publishes on the event loop.
"""

from __future__ import annotations

import math
import threading
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy.orm import Session, selectinload

from . import storage
from .config import get_settings
from .db import Alert, Camera, Person, Visit, Zone, utcnow

DESCRIPTOR_LEN = 128


@dataclass
class GalleryEntry:
    person_id: int
    name: str
    allowed_zone_ids: frozenset[int]
    vector: list[float]


@dataclass
class Track:
    key: str
    person_id: int | None
    label: str
    camera_id: int
    first_seen: datetime
    last_seen: datetime
    hits: int = 0
    vector: list[float] | None = None  # running mean, for unknown faces
    visit_id: int | None = None
    authorized: bool = True
    best_distance: float | None = None


@dataclass
class ZonePresence:
    tracks: dict[str, Track] = field(default_factory=dict)
    unknown_counter: int = 0


def distance(a: list[float], b: list[float]) -> float:
    return math.sqrt(sum((x - y) * (x - y) for x, y in zip(a, b)))


def valid_descriptor(d) -> bool:
    return (
        isinstance(d, list)
        and len(d) == DESCRIPTOR_LEN
        and all(isinstance(x, (int, float)) and math.isfinite(x) and abs(x) < 10 for x in d)
    )


class Recognizer:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._gallery: dict[int, list[GalleryEntry]] = {}
        # (owner_id, zone_key) -> presence. zone_key is the zone id, or -camera_id
        # for a camera that has no zone yet.
        self._presence: dict[tuple[int, int], ZonePresence] = {}
        self._offline_since: dict[tuple[int, int], datetime] = {}

    # --- gallery ---------------------------------------------------------------------
    def invalidate(self, owner_id: int) -> None:
        with self._lock:
            self._gallery.pop(owner_id, None)

    def _load_gallery(self, db: Session, owner_id: int) -> list[GalleryEntry]:
        if owner_id in self._gallery:
            return self._gallery[owner_id]
        people = (
            db.query(Person)
            .options(selectinload(Person.embeddings), selectinload(Person.zones))
            .filter(Person.owner_id == owner_id)
            .all()
        )
        entries = [
            GalleryEntry(p.id, p.name, frozenset(z.id for z in p.zones), e.vector)
            for p in people
            for e in p.embeddings
        ]
        self._gallery[owner_id] = entries
        return entries

    def match(self, db: Session, owner_id: int, descriptor: list[float]):
        best: tuple[float, GalleryEntry | None] = (math.inf, None)
        for entry in self._load_gallery(db, owner_id):
            d = distance(descriptor, entry.vector)
            if d < best[0]:
                best = (d, entry)
        dist, entry = best
        if entry is not None and dist <= get_settings().match_threshold:
            return entry, dist
        return None, (dist if entry is not None else None)

    # --- per-frame processing ----------------------------------------------------------
    def process(
        self,
        db: Session,
        camera: Camera,
        faces: list[dict],
        frame_jpeg: bytes | None,
        now: datetime | None = None,
    ) -> tuple[dict, list[dict]]:
        now = now or utcnow()
        s = get_settings()
        owner_id = camera.owner_id
        zone: Zone | None = db.get(Zone, camera.zone_id) if camera.zone_id else None
        zone_key = zone.id if zone else -camera.id
        zone_name = zone.name if zone else camera.name
        events: list[dict] = []
        overlay_faces: list[dict] = []
        snapshot_rel: str | None = None

        def snapshot() -> str | None:
            nonlocal snapshot_rel
            if snapshot_rel is None and frame_jpeg:
                snapshot_rel = storage.save_bytes(owner_id, "snapshots", frame_jpeg, "jpg")
            return snapshot_rel

        with self._lock:
            presence = self._presence.setdefault((owner_id, zone_key), ZonePresence())
            seen_people: dict[int, tuple[float, dict]] = {}

            for face in faces[:20]:
                desc = face.get("descriptor")
                box = face.get("box")
                if not valid_descriptor(desc):
                    continue
                entry, dist = self.match(db, owner_id, desc)
                if entry:
                    prev = seen_people.get(entry.person_id)
                    if prev and prev[0] <= dist:
                        continue  # same person twice in one frame: keep the closer match
                    authorized = zone is None or zone.id in entry.allowed_zone_ids
                    seen_people[entry.person_id] = (
                        dist,
                        {"box": box, "label": entry.name, "person_id": entry.person_id,
                         "status": "ok" if authorized else "violation", "distance": round(dist, 3)},
                    )
                    continue

                # Unknown face: follow it with its own descriptor so one stranger is one visit.
                track = None
                best = math.inf
                for t in presence.tracks.values():
                    if t.person_id is None and t.vector is not None:
                        d = distance(desc, t.vector)
                        if d < best:
                            best, track = d, t
                if track is None or best > s.match_threshold + 0.05:
                    presence.unknown_counter += 1
                    key = f"u{presence.unknown_counter}"
                    track = Track(key, None, "Unknown", camera.id, now, now, vector=list(desc))
                    presence.tracks[key] = track
                else:
                    n = min(track.hits, 9)
                    track.vector = [(v * n + x) / (n + 1) for v, x in zip(track.vector, desc)]
                track.hits += 1
                track.last_seen = now
                track.camera_id = camera.id
                track.authorized = False
                overlay_faces.append({"box": box, "label": "Unknown", "person_id": None,
                                      "status": "unknown"})
                if track.visit_id is None and track.hits >= s.unknown_confirm_hits:
                    visit = Visit(owner_id=owner_id, person_id=None, label="Unknown visitor",
                                  zone_id=zone.id if zone else None, camera_id=camera.id,
                                  authorized=False, entered_at=track.first_seen, last_seen_at=now,
                                  snapshot_path=snapshot())
                    db.add(visit)
                    db.flush()
                    track.visit_id = visit.id
                    events.append(_visit_event("visit_started", visit, zone_name))
                    if zone is None or zone.alert_unknown:
                        alert = Alert(owner_id=owner_id, kind="intruder",
                                      message=f"Unknown person in {zone_name}",
                                      zone_id=visit.zone_id, camera_id=camera.id,
                                      visit_id=visit.id, snapshot_path=visit.snapshot_path)
                        db.add(alert)
                        db.flush()
                        events.append(_alert_event(alert))

            for person_id, (dist, ov) in seen_people.items():
                overlay_faces.append(ov)
                key = f"p{person_id}"
                track = presence.tracks.get(key)
                if track is None:
                    track = Track(key, person_id, ov["label"], camera.id, now, now)
                    presence.tracks[key] = track
                track.hits += 1
                track.last_seen = now
                track.camera_id = camera.id
                track.authorized = ov["status"] == "ok"
                track.best_distance = min(dist, track.best_distance or dist)
                if track.visit_id is None:
                    visit = Visit(owner_id=owner_id, person_id=person_id, label=ov["label"],
                                  zone_id=zone.id if zone else None, camera_id=camera.id,
                                  authorized=track.authorized, entered_at=now, last_seen_at=now,
                                  snapshot_path=snapshot(), best_distance=dist)
                    db.add(visit)
                    db.flush()
                    track.visit_id = visit.id
                    events.append(_visit_event("visit_started", visit, zone_name))
                    if not track.authorized:
                        alert = Alert(owner_id=owner_id, kind="zone_violation",
                                      message=f"{ov['label']} is not allowed in {zone_name}",
                                      person_id=person_id, zone_id=visit.zone_id,
                                      camera_id=camera.id, visit_id=visit.id,
                                      snapshot_path=visit.snapshot_path)
                        db.add(alert)
                        db.flush()
                        events.append(_alert_event(alert))

            db.commit()

        overlay = {"camera_id": camera.id, "ts": now.isoformat() + "Z", "faces": overlay_faces}
        return overlay, events

    # --- periodic sweep ----------------------------------------------------------------
    def sweep(self, db: Session, now: datetime | None = None) -> list[tuple[int, dict]]:
        """Close visits of people no longer seen, prune unconfirmed unknowns, flag cameras."""
        now = now or utcnow()
        s = get_settings()
        exit_cut = now - timedelta(seconds=s.exit_after_seconds)
        events: list[tuple[int, dict]] = []
        with self._lock:
            for (owner_id, _zone_key), presence in list(self._presence.items()):
                for key, t in list(presence.tracks.items()):
                    if t.visit_id is not None:
                        visit = db.get(Visit, t.visit_id)
                        if visit is None:
                            del presence.tracks[key]
                            continue
                        visit.last_seen_at = t.last_seen
                        if t.last_seen < exit_cut:
                            visit.exited_at = t.last_seen
                            events.append((owner_id, _visit_event("visit_ended", visit, None)))
                            del presence.tracks[key]
                    elif t.last_seen < now - timedelta(seconds=10):
                        del presence.tracks[key]  # unknown glimpse that never confirmed
            for (owner_id, camera_id), since in list(self._offline_since.items()):
                if since < now - timedelta(seconds=s.camera_offline_seconds):
                    del self._offline_since[(owner_id, camera_id)]
                    cam = db.get(Camera, camera_id)
                    if cam is None or cam.owner_id != owner_id:
                        continue
                    alert = Alert(owner_id=owner_id, kind="camera_offline",
                                  message=f"Camera “{cam.name}” went offline",
                                  camera_id=cam.id, zone_id=cam.zone_id)
                    db.add(alert)
                    db.flush()
                    events.append((owner_id, _alert_event(alert)))
            db.commit()
        return events

    def camera_connected(self, owner_id: int, camera_id: int) -> None:
        with self._lock:
            self._offline_since.pop((owner_id, camera_id), None)

    def camera_disconnected(self, owner_id: int, camera_id: int) -> None:
        with self._lock:
            self._offline_since[(owner_id, camera_id)] = utcnow()

    def forget_camera(self, owner_id: int, camera_id: int) -> None:
        with self._lock:
            self._offline_since.pop((owner_id, camera_id), None)

    def present(self, owner_id: int) -> list[dict]:
        """Who is on site right now, for the dashboard."""
        out = []
        with self._lock:
            for (oid, zone_key), presence in self._presence.items():
                if oid != owner_id:
                    continue
                for t in presence.tracks.values():
                    if t.visit_id is not None:
                        out.append({"visit_id": t.visit_id, "person_id": t.person_id,
                                    "label": t.label if t.person_id else "Unknown visitor",
                                    "zone_id": zone_key if zone_key > 0 else None,
                                    "camera_id": t.camera_id, "authorized": t.authorized,
                                    "since": t.first_seen.isoformat() + "Z",
                                    "last_seen": t.last_seen.isoformat() + "Z"})
        return out

    def reset(self) -> None:
        with self._lock:
            self._gallery.clear()
            self._presence.clear()
            self._offline_since.clear()


def close_orphan_visits(db: Session) -> None:
    """On start-up, visits left open by a previous process end at their last sighting."""
    for v in db.query(Visit).filter(Visit.exited_at.is_(None)).all():
        v.exited_at = v.last_seen_at
    db.commit()


def _visit_event(kind: str, v: Visit, zone_name: str | None) -> dict:
    return {"type": kind, "visit": {"id": v.id, "person_id": v.person_id, "label": v.label,
            "zone_id": v.zone_id, "camera_id": v.camera_id, "authorized": v.authorized,
            "entered_at": _iso(v.entered_at), "exited_at": _iso(v.exited_at),
            "zone_name": zone_name}}


def _alert_event(a: Alert) -> dict:
    return {"type": "alert", "alert": {"id": a.id, "kind": a.kind, "message": a.message,
            "camera_id": a.camera_id, "zone_id": a.zone_id, "person_id": a.person_id,
            "created_at": _iso(a.created_at)}}


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() + "Z" if d else None


recognizer = Recognizer()
