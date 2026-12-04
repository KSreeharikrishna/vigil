"""Which room each camera is in, and moving movable cameras to the room they now see.

Every few seconds the server takes the latest frame from each online camera and makes a
scene fingerprint of it (app/scene.py).

* A camera that has a room teaches the system what that room looks like: its fingerprints
  are stored as references for the room (a few per camera, refreshed as light changes).
* A movable camera is compared with the references of every room the subscriber has. When
  its view has clearly and steadily matched a different room for a while, it is moved
  there and the subscriber gets a "camera moved" notice. When its view matches no known room,
  it keeps its room and the subscriber is asked to pick the right one; once they do, the new
  place is learned.

Frames with faces in them are skipped, so people walking past do not count as a move.
`tick()` is synchronous and touches the database: call it from a worker thread.
"""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np
from sqlalchemy.orm import Session

from .db import Alert, Camera, RoomPrint, Space, Zone, utcnow
from .scene import fingerprint, similarity

STABLE = 0.86          # consecutive samples this alike: the camera is standing still
MATCH = 0.62           # a room's best reference must be at least this alike
MARGIN = 0.06          # ... and this much better than the next room
HOME_OK = 0.72         # still looks like its own room: settled, may learn
LOST = 0.55            # looks nothing like its own room
CONFIRM = 4            # samples in a row (about 12 s) before moving or flagging a camera
CONFIRM_AFTER_MOTION = 2
LEARN_EVERY = timedelta(minutes=10)
NOVEL = 0.95           # only store a new reference if no stored one is this alike
PER_CAMERA = 6
PER_ROOM = 30
SAMPLE_EVERY = timedelta(seconds=3)


@dataclass
class CamState:
    last: list[float] | None = None
    last_sample: datetime | None = None
    candidate: int | None = None   # room id the view keeps matching
    count: int = 0
    lost: int = 0
    flagged_lost: bool = False
    learn_now: bool = False
    last_learn: datetime | None = None
    motion_at: datetime | None = None


class Placement:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._state: dict[tuple[int, int], CamState] = {}
        self._prints: dict[int, dict[int, list[tuple[int | None, np.ndarray]]]] = {}

    # --- hooks from the API -----------------------------------------------------------
    def learn_next(self, owner_id: int, camera_id: int) -> None:
        """The subscriber put this camera in a room (or confirmed it): learn the view."""
        with self._lock:
            st = self._state.setdefault((owner_id, camera_id), CamState())
            st.learn_now = True
            st.candidate, st.count, st.lost, st.flagged_lost = None, 0, 0, False

    def motion(self, owner_id: int, camera_id: int) -> None:
        """The device reported being picked up or carried (phone accelerometer)."""
        with self._lock:
            self._state.setdefault((owner_id, camera_id), CamState()).motion_at = utcnow()

    def invalidate(self, owner_id: int) -> None:
        with self._lock:
            self._prints.pop(owner_id, None)

    def forget_camera(self, owner_id: int, camera_id: int) -> None:
        with self._lock:
            self._state.pop((owner_id, camera_id), None)

    def reset(self) -> None:
        with self._lock:
            self._state.clear()
            self._prints.clear()

    # --- references ---------------------------------------------------------------------
    def _room_prints(self, db: Session, owner_id: int) -> dict[int, list[tuple[int | None, np.ndarray]]]:
        if owner_id not in self._prints:
            rooms: dict[int, list[tuple[int | None, list[float]]]] = {}
            for p in db.query(RoomPrint).filter(RoomPrint.owner_id == owner_id):
                rooms.setdefault(p.zone_id, []).append((p.camera_id, np.asarray(p.vector, dtype=np.float32)))
            self._prints[owner_id] = rooms
        return self._prints[owner_id]

    def scores(self, db: Session, owner_id: int, fp: list[float]) -> list[tuple[float, int]]:
        """(score, room id) for every room with references, best first."""
        rooms = self._room_prints(db, owner_id)
        fp = np.asarray(fp, dtype=np.float32)
        out = [(max(similarity(fp, v) for _, v in refs), zid) for zid, refs in rooms.items() if refs]
        return sorted(out, reverse=True)

    def _learn(self, db: Session, cam: Camera, fp: list[float], now: datetime) -> bool:
        rooms = self._room_prints(db, cam.owner_id)
        refs = rooms.get(cam.zone_id, [])
        if any(similarity(fp, v) >= NOVEL for _, v in refs):
            return False
        db.add(RoomPrint(owner_id=cam.owner_id, zone_id=cam.zone_id, camera_id=cam.id,
                         vector_json=json.dumps(fp), created_at=now))
        db.flush()
        # Keep the newest few per camera and per room.
        mine = (db.query(RoomPrint).filter(RoomPrint.zone_id == cam.zone_id,
                                           RoomPrint.camera_id == cam.id)
                .order_by(RoomPrint.created_at.desc(), RoomPrint.id.desc()).all())
        for old in mine[PER_CAMERA:]:
            db.delete(old)
        room = (db.query(RoomPrint).filter(RoomPrint.zone_id == cam.zone_id)
                .order_by(RoomPrint.created_at.desc(), RoomPrint.id.desc()).all())
        for old in room[PER_ROOM:]:
            db.delete(old)
        db.flush()
        self._prints.pop(cam.owner_id, None)
        return True

    # --- the periodic check -------------------------------------------------------------
    def tick(self, db: Session, frames: dict[tuple[int, int], bytes],
             faces_recent: set[tuple[int, int]], now: datetime | None = None) -> list[tuple[int, dict]]:
        """Sample every online camera. Returns (owner_id, event) pairs to publish."""
        now = now or utcnow()
        events: list[tuple[int, dict]] = []
        with self._lock:
            for key, jpeg in list(frames.items()):
                st = self._state.setdefault(key, CamState())
                if st.last_sample and now - st.last_sample < SAMPLE_EVERY - timedelta(milliseconds=300):
                    continue
                st.last_sample = now
                if key in faces_recent:
                    continue
                fp = fingerprint(jpeg)
                if fp is None:
                    continue
                stable = st.last is not None and similarity(fp, st.last) >= STABLE
                st.last = fp
                if not stable:
                    st.count = st.lost = 0  # moving, or people in view: wait until still
                    continue
                cam = db.get(Camera, key[1])
                if cam is None or cam.owner_id != key[0]:
                    self._state.pop(key, None)
                    continue
                events.extend(self._decide(db, cam, st, fp, now))
            db.commit()
        return events

    def _decide(self, db: Session, cam: Camera, st: CamState, fp: list[float],
                now: datetime) -> list[tuple[int, dict]]:
        if cam.zone_id is not None and st.learn_now:
            st.learn_now = False
            self._learn(db, cam, fp, now)
            st.last_learn = now
            cam.placement = "placed"
            return []

        scores = self.scores(db, cam.owner_id, fp)
        by_room = {zid: sc for sc, zid in scores}
        home = by_room.get(cam.zone_id) if cam.zone_id is not None else None

        if cam.zone_id is not None and home is None:
            # Nothing known about this room yet: this camera's view becomes its reference.
            self._learn(db, cam, fp, now)
            st.last_learn = now
            return []

        if home is not None and home >= HOME_OK and (not scores or scores[0][1] == cam.zone_id
                                                     or home >= scores[0][0] - MARGIN):
            st.candidate, st.count, st.lost = None, 0, 0
            if cam.placement != "placed":
                cam.placement = "placed"
                st.flagged_lost = False
                return [(cam.owner_id, _camera_event(cam))]
            if st.last_learn is None or now - st.last_learn >= LEARN_EVERY:
                st.last_learn = now
                self._learn(db, cam, fp, now)
            return []

        if not cam.movable:
            return []  # fixed cameras never move on their own

        need = CONFIRM_AFTER_MOTION if st.motion_at and now - st.motion_at < timedelta(minutes=2) else CONFIRM
        best, room = scores[0] if scores else (0.0, None)
        second = scores[1][0] if len(scores) > 1 else 0.0
        if room is not None and room != cam.zone_id and best >= MATCH and best - second >= MARGIN \
                and best > (home or 0.0) + MARGIN:
            st.lost = 0
            if st.candidate == room:
                st.count += 1
            else:
                st.candidate, st.count = room, 1
            if st.count >= need:
                return self._move(db, cam, st, room, best, now)
            return []

        st.candidate, st.count = None, 0
        if home is None or home < LOST:
            st.lost += 1
            if st.lost >= need and not st.flagged_lost:
                st.flagged_lost = True
                cam.placement = "unsure"
                where = _room_label(db, cam.zone_id)
                msg = (f"Camera “{cam.name}” seems to have moved, but its view doesn't match any "
                       f"room yet. Choose its room so Vigil learns the new place."
                       if where is None else
                       f"Camera “{cam.name}” no longer looks like {where} and doesn't match "
                       f"another room. Choose its room so Vigil learns the new place.")
                alert = Alert(owner_id=cam.owner_id, kind="camera_lost", message=msg,
                              camera_id=cam.id, zone_id=cam.zone_id)
                db.add(alert)
                db.flush()
                return [(cam.owner_id, _alert(alert)), (cam.owner_id, _camera_event(cam))]
        return []

    def _move(self, db: Session, cam: Camera, st: CamState, room: int, score: float,
              now: datetime) -> list[tuple[int, dict]]:
        old = _room_label(db, cam.zone_id)
        cam.zone_id = room
        cam.placement = "placed"
        cam.placed_by = "auto"
        cam.placed_at = now
        st.candidate, st.count, st.lost, st.flagged_lost = None, 0, 0, False
        st.motion_at = None
        st.last_learn = now
        new = _room_label(db, room) or "another room"
        msg = (f"Camera “{cam.name}” moved from {old} to {new}" if old
               else f"Camera “{cam.name}” is now in {new}")
        alert = Alert(owner_id=cam.owner_id, kind="camera_moved", message=msg,
                      camera_id=cam.id, zone_id=room)
        db.add(alert)
        db.flush()
        return [(cam.owner_id, _alert(alert)),
                (cam.owner_id, _camera_event(cam) | {"moved": True, "score": round(score, 3)})]


def _room_label(db: Session, zone_id: int | None) -> str | None:
    z = db.get(Zone, zone_id) if zone_id else None
    if z is None:
        return None
    space = db.get(Space, z.space_id) if z.space_id else None
    return f"{space.name} › {z.name}" if space else z.name


def _camera_event(cam: Camera) -> dict:
    return {"type": "camera_placement", "camera_id": cam.id, "zone_id": cam.zone_id,
            "placement": cam.placement, "placed_by": cam.placed_by}


def _alert(a: Alert) -> dict:
    return {"type": "alert", "alert": {"id": a.id, "kind": a.kind, "message": a.message,
            "camera_id": a.camera_id, "zone_id": a.zone_id, "person_id": a.person_id,
            "created_at": a.created_at.isoformat() + "Z" if a.created_at else None}}


placement = Placement()
