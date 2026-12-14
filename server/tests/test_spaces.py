from datetime import timedelta

from sqlalchemy import create_engine, text

from conftest import login, room_scene, scene_view


def _room(c, name, space_id):
    r = c.post("/api/zones", json={"name": name, "space_id": space_id})
    assert r.status_code == 201, r.text
    return r.json()


def _camera(c, name, zone_id, movable=False):
    r = c.post("/api/cameras", json={"name": name, "zone_id": zone_id, "movable": movable})
    assert r.status_code == 201, r.text
    return r.json()


def test_new_account_has_a_space_with_a_room(alice):
    spaces = alice.get("/api/spaces").json()
    assert [s["name"] for s in spaces] == ["Home"]
    rooms = alice.get("/api/zones").json()
    assert rooms[0]["space_id"] == spaces[0]["id"] and rooms[0]["space_name"] == "Home"


def test_spaces_rooms_and_cameras(alice, bob):
    office = alice.post("/api/spaces", json={"name": "Office", "address": "1 Main St"}).json()
    lab = _room(alice, "Lab", office["id"])
    cam = _camera(alice, "Lab cam", lab["id"])
    assert cam["space_id"] == office["id"] and cam["space_name"] == "Office"
    assert cam["movable"] is False and cam["placement"] == "placed"

    spaces = {s["name"]: s for s in alice.get("/api/spaces").json()}
    assert spaces["Office"]["rooms"] == 1 and spaces["Office"]["cameras"] == 1
    assert [z["name"] for z in alice.get(f"/api/zones?space_id={office['id']}").json()] == ["Lab"]

    # Another subscriber can't see, use or change any of it.
    assert all(s["name"] != "Office" for s in bob.get("/api/spaces").json())
    assert bob.post("/api/zones", json={"name": "x", "space_id": office["id"]}).status_code == 404
    assert bob.patch(f"/api/spaces/{office['id']}", json={"name": "x"}).status_code == 404
    assert bob.delete(f"/api/spaces/{office['id']}").status_code == 404

    # Moving a room to another space; then deleting the space removes its rooms only.
    home = spaces["Home"]
    assert alice.patch(f"/api/zones/{lab['id']}", json={"space_id": home["id"]}).json()["space_id"] == home["id"]
    alice.patch(f"/api/zones/{lab['id']}", json={"space_id": office["id"]})
    assert alice.delete(f"/api/spaces/{office['id']}").status_code == 200
    assert all(z["id"] != lab["id"] for z in alice.get("/api/zones").json())
    left = [c for c in alice.get("/api/cameras").json() if c["id"] == cam["id"]][0]
    assert left["zone_id"] is None and left["placement"] == "none"
    # The last space can't be deleted.
    assert alice.delete(f"/api/spaces/{home['id']}").status_code == 400


def test_cameras_are_the_only_limit(app, monkeypatch):
    c = login(app, "carol@example.com", plan="starter", cameras=3)
    me = c.get("/api/me").json()
    assert me["camera_quantity"] == 3 and me["monthly_total"] == 6
    assert me["limits"] == {"cameras": 3, "max_cameras": 20, "retention_days": 7}
    # Spaces and people are no longer limited.
    for i in range(5):
        assert c.post("/api/spaces", json={"name": f"S{i}"}).status_code == 201
    for i in range(3):
        assert c.post("/api/cameras", json={"name": f"c{i}"}).status_code == 201
    assert c.post("/api/cameras", json={"name": "c3"}).status_code == 402

    # Pay for more cameras, within the plan's cap; never fewer than are connected.
    assert c.post("/api/billing/cameras", json={"cameras": 2}).status_code == 400
    assert c.post("/api/billing/cameras", json={"cameras": 21}).status_code == 400
    assert c.post("/api/billing/cameras", json={"cameras": 4}).json()["user"]["limits"]["cameras"] == 4
    assert c.post("/api/cameras", json={"name": "c3"}).status_code == 201
    assert c.post("/api/cameras", json={"name": "c4"}).status_code == 402

    plans = {p["id"]: p for p in c.get("/api/billing/plans").json()}
    assert [plans[k]["name"] for k in ("starter", "pro", "business")] == ["Basic", "Pro", "Industrial"]
    assert [plans[k]["price_per_camera"] for k in ("starter", "pro", "business")] == [2, 3, 4]
    assert plans["pro"]["max_cameras"] == 50 and plans["business"]["max_cameras"] is None
    assert "people" not in plans["pro"] and "spaces" not in plans["pro"]

    x = login(app, "x@example.com", plan=None)
    assert x.post("/api/billing/checkout", json={"plan": "pro", "cameras": 51}).status_code == 400
    assert x.post("/api/billing/checkout", json={"plan": "pro", "cameras": 0}).status_code == 422
    d = login(app, "dan@example.com", plan="business", cameras=60)
    assert d.get("/api/me").json()["limits"]["cameras"] == 60
    from app.config import get_settings
    monkeypatch.setenv("VIGIL_INDUSTRIAL_MAX_CAMERAS", "56")
    get_settings.cache_clear()
    assert d.get("/api/me").json()["limits"]["cameras"] == 56


def test_subscriptions_from_before_per_camera_billing_keep_the_plan_cap(app):
    from app.db import SessionLocal, User

    c = login(app, "old@example.com", plan="pro")
    db = SessionLocal()
    db.query(User).filter(User.email == "old@example.com").update({User.camera_quantity: None})
    db.commit()
    db.close()
    me = c.get("/api/me").json()
    assert me["limits"]["cameras"] == 50 and me["monthly_total"] is None


def test_room_labels_include_space_and_visits_filter_by_space(alice):
    from app.db import SessionLocal, Visit

    home = alice.get("/api/spaces").json()[0]
    shop = alice.post("/api/spaces", json={"name": "Shop"}).json()
    entrance = alice.get("/api/zones").json()[0]
    floor = _room(alice, "Floor", shop["id"])
    me = alice.get("/api/me").json()
    db = SessionLocal()
    db.add_all([Visit(owner_id=me["id"], label="A", zone_id=entrance["id"]),
                Visit(owner_id=me["id"], label="B", zone_id=floor["id"])])
    db.commit()
    db.close()
    items = alice.get(f"/api/visits?space_id={shop['id']}").json()["items"]
    assert [v["label"] for v in items] == ["B"] and items[0]["zone_name"] == "Shop › Floor"
    assert [v["label"] for v in alice.get(f"/api/visits?space_id={home['id']}").json()["items"]] == ["A"]


def test_old_database_is_upgraded(tmp_path, monkeypatch):
    """A database from before spaces existed gets the new columns and a space for its rooms."""
    url = f"sqlite:///{tmp_path / 'old.db'}"
    from app import db as dbm

    eng = create_engine(url)
    with eng.begin() as conn:
        conn.execute(text("""CREATE TABLE users (id INTEGER PRIMARY KEY, google_sub VARCHAR(64) UNIQUE,
            email VARCHAR(255), name VARCHAR(255), picture VARCHAR(1024), created_at DATETIME,
            plan VARCHAR(32), subscription_status VARCHAR(32), stripe_customer_id VARCHAR(64),
            stripe_subscription_id VARCHAR(64), current_period_end DATETIME)"""))
        conn.execute(text("""CREATE TABLE zones (id INTEGER PRIMARY KEY, owner_id INTEGER
            REFERENCES users(id) ON DELETE CASCADE, name VARCHAR(120), color VARCHAR(16),
            alert_unknown BOOLEAN, created_at DATETIME)"""))
        conn.execute(text("""CREATE TABLE cameras (id INTEGER PRIMARY KEY, owner_id INTEGER, name VARCHAR(120),
            zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL, token_hash VARCHAR(64),
            pairing_code VARCHAR(16), pairing_expires_at DATETIME, record_mode VARCHAR(16),
            device_info VARCHAR(255), last_seen_at DATETIME, created_at DATETIME)"""))
        conn.execute(text("INSERT INTO users (id, google_sub, email, name, plan, subscription_status) "
                          "VALUES (1, 'x', 'x@example.com', 'x', 'none', 'none')"))
        conn.execute(text("INSERT INTO zones (id, owner_id, name, color, alert_unknown) "
                          "VALUES (1, 1, 'Door', '#6366f1', 1)"))
    eng.dispose()
    u = dbm.User(id=1)

    dbm.init_db(url)
    s = dbm.SessionLocal()
    zone = s.query(dbm.Zone).one()
    assert zone.space_id is not None and s.get(dbm.Space, zone.space_id).name == "My place"
    s.add(dbm.Camera(owner_id=u.id, name="c", zone_id=zone.id))
    s.commit()
    assert s.query(dbm.Camera).one().movable is False
    assert s.get(dbm.User, 1).camera_quantity is None
    s.close()


# --- movable cameras ---------------------------------------------------------------------

class Clock:
    def __init__(self):
        from app.db import utcnow
        self.now = utcnow()

    def step(self, seconds=3):
        self.now += timedelta(seconds=seconds)
        return self.now


def _run(clock, frames_for, ticks, faces=frozenset()):
    """Run the placement check `ticks` times; frames_for(i) gives {key: jpeg} for tick i."""
    from app.db import SessionLocal
    from app.placement import placement

    events = []
    for i in range(ticks):
        db = SessionLocal()
        try:
            events += placement.tick(db, frames_for(i), set(faces), clock.step())
        finally:
            db.close()
    return events


def test_movable_camera_follows_the_room_it_sees(alice, bob):
    me = alice.get("/api/me").json()["id"]
    home = alice.get("/api/spaces").json()[0]
    kitchen = _room(alice, "Kitchen", home["id"])
    bedroom = _room(alice, "Bedroom", home["id"])
    hall = _room(alice, "Hall", home["id"])
    k_cam = _camera(alice, "Kitchen cam", kitchen["id"])
    b_cam = _camera(alice, "Bedroom cam", bedroom["id"])
    phone = _camera(alice, "Phone", kitchen["id"], movable=True)
    scenes = {name: room_scene(seed) for name, seed in
              (("kitchen", 11), ("bedroom", 22), ("garage", 33), ("bob", 22))}

    # Bob has a room that looks exactly like Alice's bedroom; it must never be used for her cameras.
    bob_home = bob.get("/api/spaces").json()[0]
    bob_room = _room(bob, "Bob's bedroom", bob_home["id"])
    bob_cam = _camera(bob, "Bob cam", bob_room["id"])
    bob_id = bob.get("/api/me").json()["id"]

    clock = Clock()
    where = {"phone": "kitchen"}

    def frames(i):
        return {
            (me, k_cam["id"]): scene_view(scenes["kitchen"], 1, light=1 + (i % 2) * 0.02),
            (me, b_cam["id"]): scene_view(scenes["bedroom"], 2, light=1 + (i % 2) * 0.02),
            (bob_id, bob_cam["id"]): scene_view(scenes["bob"], 3),
            (me, phone["id"]): scene_view(scenes[where["phone"]], 4 + (i > 0), zoom=0.8),
        }

    # Fixed cameras teach their rooms; the phone settles in the kitchen.
    assert not [e for e in _run(clock, frames, 4) if e[1]["type"] == "alert"]

    def cam(c_id, client=alice):
        return [c for c in client.get("/api/cameras").json() if c["id"] == c_id][0]

    assert cam(phone["id"])["zone_id"] == kitchen["id"]

    # Carried to the bedroom: once it is still and sure, it is moved there.
    where["phone"] = "bedroom"
    events = _run(clock, frames, 6)
    moved = [e for o, e in events if e["type"] == "alert" and e["alert"]["kind"] == "camera_moved"]
    assert len(moved) == 1 and "Kitchen" in moved[0]["alert"]["message"]
    assert all(o == me for o, e in events if e["type"] == "alert")
    p = cam(phone["id"])
    assert p["zone_id"] == bedroom["id"] and p["placed_by"] == "auto" and p["placement"] == "placed"

    # A fixed camera that is pointed elsewhere is never moved automatically.
    where_fixed = scene_view(scenes["bedroom"], 9)
    _run(clock, lambda i: {(me, k_cam["id"]): where_fixed}, 6)
    assert cam(k_cam["id"])["zone_id"] == kitchen["id"]

    # Somewhere it doesn't know: it keeps its room, says it's unsure and asks once.
    where["phone"] = "garage"
    events = _run(clock, frames, 7)
    lost = [e for o, e in events if e["type"] == "alert" and e["alert"]["kind"] == "camera_lost"]
    assert len(lost) == 1
    p = cam(phone["id"])
    assert p["zone_id"] == bedroom["id"] and p["placement"] == "unsure"

    # The subscriber picks the room: that view is learned and the camera stays put.
    assert alice.patch(f"/api/cameras/{phone['id']}", json={"zone_id": hall["id"]}).status_code == 200
    events = _run(clock, frames, 4)
    assert not [e for o, e in events if e["type"] == "alert"]
    p = cam(phone["id"])
    assert p["zone_id"] == hall["id"] and p["placement"] == "placed" and p["placed_by"] == "user"

    # Back to the kitchen later: recognised again.
    where["phone"] = "kitchen"
    _run(clock, frames, 6)
    assert cam(phone["id"])["zone_id"] == kitchen["id"]

    # Bob's identical-looking room never pulled Alice's camera, and his camera is untouched.
    assert cam(bob_cam["id"], bob)["zone_id"] == bob_room["id"]


def test_faces_in_view_pause_room_detection(alice):
    from app.placement import placement

    me = alice.get("/api/me").json()["id"]
    home = alice.get("/api/spaces").json()[0]
    a = _room(alice, "A", home["id"])
    b = _room(alice, "B", home["id"])
    fixed = _camera(alice, "Fixed", b["id"])
    phone = _camera(alice, "Phone", a["id"], movable=True)
    sa, sb = room_scene(5), room_scene(6)
    clock = Clock()
    _run(clock, lambda i: {(me, phone["id"]): scene_view(sa, 1), (me, fixed["id"]): scene_view(sb, 2)}, 3)
    _run(clock, lambda i: {(me, phone["id"]): scene_view(sb, 3)}, 8, faces={(me, phone["id"])})
    assert [c for c in alice.get("/api/cameras").json() if c["id"] == phone["id"]][0]["zone_id"] == a["id"]
    # Motion reported by the phone shortens the wait once people are out of view.
    placement.motion(me, phone["id"])
    _run(clock, lambda i: {(me, phone["id"]): scene_view(sb, 3)}, 3)
    assert [c for c in alice.get("/api/cameras").json() if c["id"] == phone["id"]][0]["zone_id"] == b["id"]


def test_confirm_room_and_forget_learned_views(alice):
    from app.db import RoomPrint, SessionLocal

    room = alice.get("/api/zones").json()[0]
    c = _camera(alice, "Cam", room["id"])
    assert alice.post(f"/api/cameras/{c['id']}/confirm-room").status_code == 200
    me = alice.get("/api/me").json()["id"]
    clock = Clock()
    _run(clock, lambda i: {(me, c["id"]): scene_view(room_scene(8), 1)}, 3)
    db = SessionLocal()
    assert db.query(RoomPrint).filter(RoomPrint.zone_id == room["id"]).count() == 1
    db.close()
    assert alice.delete(f"/api/zones/{room['id']}/learned").status_code == 200
    db = SessionLocal()
    assert db.query(RoomPrint).filter(RoomPrint.zone_id == room["id"]).count() == 0
    db.close()
