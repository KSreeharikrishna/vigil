import hashlib
import hmac
import json
import time
from datetime import timedelta

from fastapi.testclient import TestClient

from conftest import JPEG, face, login


def make_zone(c, name, **kw):
    r = c.post("/api/zones", json={"name": name, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def make_camera(c, name, zone_id=None):
    r = c.post("/api/cameras", json={"name": name, "zone_id": zone_id})
    assert r.status_code == 201, r.text
    cam = r.json()
    r = c.post("/api/agent/pair", json={"code": cam["pairing"]["code"], "device_info": "test"})
    assert r.status_code == 200, r.text
    return cam, r.json()["token"]


def enroll(c, name, seed, zone_ids=(), photo=JPEG):
    r = c.post("/api/people", data={
        "name": name, "consent": "true", "zone_ids": json.dumps(list(zone_ids)),
        "descriptors": json.dumps([face(seed), face(seed, 0.02)]),
    }, files={"photo": ("p.jpg", photo, "image/jpeg")})
    assert r.status_code == 201, r.text
    return r.json()


# --- auth & billing ----------------------------------------------------------------------

def test_requires_sign_in(app):
    c = TestClient(app)
    assert c.get("/api/me").status_code == 401
    assert c.get("/api/cameras").status_code == 401
    assert c.get("/api/auth/config").json()["dev_login"] is True


def test_subscription_gates_surveillance(app):
    c = login(app, "nosub@example.com", plan=None)
    me = c.get("/api/me").json()
    assert me["subscribed"] is False
    assert c.get("/api/cameras").status_code == 402
    assert c.post("/api/billing/checkout", json={"plan": "starter"}).json()["user"]["subscribed"]
    assert c.get("/api/cameras").status_code == 200
    make_camera(c, "a")  # plan limits are covered in test_spaces.test_plan_limits
    # Cancelling demo subscription locks it again
    c.post("/api/billing/portal")
    assert c.get("/api/cameras").status_code == 402


def test_bearer_token_for_mobile(app):
    c = TestClient(app)
    tok = c.post("/api/auth/dev-login", json={"email": "m@example.com"}).json()["token"]
    m = TestClient(app)
    assert m.get("/api/me", headers={"Authorization": f"Bearer {tok}"}).json()["email"] == "m@example.com"
    assert m.get(f"/api/me?token={tok}").status_code == 401  # no query tokens on REST


def test_google_start_needs_config_and_allowed_redirect(app, monkeypatch):
    c = TestClient(app, follow_redirects=False)
    assert c.get("/api/auth/google/start").status_code == 503
    from app.config import get_settings

    monkeypatch.setenv("VIGIL_GOOGLE_CLIENT_ID", "cid.apps.googleusercontent.com")
    monkeypatch.setenv("VIGIL_GOOGLE_CLIENT_SECRET", "secret")
    get_settings.cache_clear()
    r = c.get("/api/auth/google/start")
    assert r.status_code == 302 and r.headers["location"].startswith("https://accounts.google.com/")
    assert "vigil_oauth_nonce" in r.headers["set-cookie"]
    assert c.get("/api/auth/google/start?app_redirect=https://evil.example/").status_code == 400
    assert c.get("/api/auth/google/start?app_redirect=vigil://auth").status_code == 302


def test_google_callback_rejects_bad_state(app):
    c = TestClient(app, follow_redirects=False)
    r = c.get("/api/auth/google/callback?code=x&state=forged")
    assert r.status_code == 302 and "error=invalid_state" in r.headers["location"]


def test_google_callback_mobile_code_exchange(app, monkeypatch):
    from app.config import get_settings
    from app.routes import auth as auth_mod

    monkeypatch.setenv("VIGIL_GOOGLE_CLIENT_ID", "cid")
    monkeypatch.setenv("VIGIL_GOOGLE_CLIENT_SECRET", "secret")
    get_settings.cache_clear()

    class FakeResp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"id_token": "tok"}

    c = TestClient(app, follow_redirects=False)
    start = c.get("/api/auth/google/start?app_redirect=vigil://auth")
    from urllib.parse import parse_qs, urlparse

    q = parse_qs(urlparse(start.headers["location"]).query)
    nonce = q["nonce"][0]
    monkeypatch.setattr(auth_mod.httpx, "post", lambda *a, **k: FakeResp())
    monkeypatch.setattr(auth_mod, "_verify_google_id_token", lambda raw: {
        "sub": "g-123", "email": "g@example.com", "email_verified": True, "name": "G", "nonce": nonce})
    r = c.get(f"/api/auth/google/callback?code=abc&state={q['state'][0]}")
    assert r.status_code == 302 and r.headers["location"].startswith("vigil://auth?code=")
    code = r.headers["location"].split("code=")[1]
    tok = c.post("/api/auth/exchange", json={"code": code}).json()["token"]
    assert c.post("/api/auth/exchange", json={"code": code}).status_code == 400  # one-time
    me = TestClient(app).get("/api/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["email"] == "g@example.com"


# --- isolation ----------------------------------------------------------------------------

def test_tenant_isolation(alice, bob):
    zone = make_zone(alice, "Server room")
    cam, _tok = make_camera(alice, "Front door", zone["id"])
    person = enroll(alice, "Carol", 1, [zone["id"]])

    # Bob sees none of it and cannot touch it by id
    for path in ("/api/cameras", "/api/people"):
        assert bob.get(path).json() == []
    assert [z["name"] for z in bob.get("/api/zones").json()] == ["Main entrance"]
    assert bob.patch(f"/api/cameras/{cam['id']}", json={"name": "x"}).status_code == 404
    assert bob.delete(f"/api/people/{person['id']}").status_code == 404
    assert bob.patch(f"/api/zones/{zone['id']}", json={"name": "x"}).status_code == 404
    assert bob.get(f"/api/cameras/{cam['id']}/snapshot").status_code == 404
    # Bob cannot attach Alice's zone to his own camera or person
    assert bob.post("/api/cameras", json={"name": "b", "zone_id": zone["id"]}).status_code == 404
    r = bob.post("/api/people", data={"name": "x", "consent": "true",
                 "zone_ids": json.dumps([zone["id"]]), "descriptors": json.dumps([face(9)])})
    assert r.status_code == 404
    # Bob cannot watch Alice's live camera
    with bob.websocket_connect(f"/ws/live/{cam['id']}") as ws:
        msg = ws.receive()
        assert msg["type"] == "websocket.close" and msg["code"] == 4404


def test_media_links_are_signed(alice, bob):
    p = enroll(alice, "Dan", 2)
    url = p["photo_url"]
    assert bob.get(url).status_code == 200  # possession of a signed link is the grant
    tampered = url.replace("/api/media/", "/api/media/9")
    assert bob.get(tampered).status_code == 403
    assert TestClient(alice.app).get(url.split("?")[0]).status_code == 403
    assert alice.get(url.replace("people/", "../../people/")).status_code in (403, 404)


def test_enrollment_requires_consent_and_valid_faces(alice):
    r = alice.post("/api/people", data={"name": "x", "consent": "false",
                   "descriptors": json.dumps([face(1)])})
    assert r.status_code == 400
    r = alice.post("/api/people", data={"name": "x", "consent": "true",
                   "descriptors": json.dumps([[0.1] * 12])})
    assert r.status_code == 400
    r = alice.post("/api/people", data={"name": "x", "consent": "true",
                   "descriptors": json.dumps([face(1)])},
                   files={"photo": ("p.txt", b"not an image" * 10, "text/plain")})
    assert r.status_code == 400


# --- recognition, presence, alerts --------------------------------------------------------

def agent(client, token):
    ws = client.websocket_connect("/ws/agent")
    conn = ws.__enter__()
    conn.send_text(json.dumps({"token": token}))
    cfg = conn.receive_json()
    assert cfg["type"] == "config", cfg
    return ws, conn


def send_faces(conn, *descs):
    conn.send_bytes(JPEG)
    time.sleep(0.07)
    conn.send_text(json.dumps({"type": "faces", "faces": [
        {"descriptor": d, "box": [10, 10, 50, 50]} for d in descs]}))
    return conn.receive_json()


def test_known_unknown_and_zone_violation(alice):
    office = make_zone(alice, "Office")
    vault = make_zone(alice, "Vault")
    _cam1, tok_office = make_camera(alice, "Office cam", office["id"])
    _cam2, tok_vault = make_camera(alice, "Vault cam", vault["id"])
    enroll(alice, "Erin", 3, [office["id"]])

    ws, conn = agent(alice, tok_office)
    res = send_faces(conn, face(3, 0.03))
    assert res["faces"][0]["label"] == "Erin" and res["faces"][0]["status"] == "ok"
    # Unknown face: first sighting is not yet confirmed, second one is
    res = send_faces(conn, face(50))
    assert res["faces"][0]["status"] == "unknown"
    assert alice.get("/api/alerts").json()["total"] == 0
    send_faces(conn, face(50, 0.02))
    alerts = alice.get("/api/alerts").json()
    assert alerts["total"] == 1 and alerts["items"][0]["kind"] == "intruder"
    assert alerts["items"][0]["snapshot_url"]
    # Same stranger again: still one visit, no second alert
    send_faces(conn, face(50, 0.03))
    assert alice.get("/api/alerts").json()["total"] == 1
    ws.__exit__(None, None, None)

    # Erin walks into the vault, where she is not allowed
    ws, conn = agent(alice, tok_vault)
    res = send_faces(conn, face(3, 0.02))
    assert res["faces"][0]["status"] == "violation"
    ws.__exit__(None, None, None)
    kinds = [a["kind"] for a in alice.get("/api/alerts").json()["items"]]
    assert kinds.count("zone_violation") == 1 and kinds.count("intruder") == 1

    visits = alice.get("/api/visits").json()["items"]
    assert {(v["label"], v["zone_name"], v["authorized"]) for v in visits} == {
        ("Erin", "Office", True), ("Unknown visitor", "Office", False), ("Erin", "Vault", False)}
    assert all(v["exited_at"] is None for v in visits)
    assert alice.get("/api/visits?status=violation").json()["total"] == 1
    assert alice.get("/api/visits?status=unknown").json()["total"] == 1
    csv = alice.get("/api/visits.csv").text
    assert "Erin" in csv and "Vault" in csv

    # Nobody seen for longer than exit_after_seconds: visits get exit timestamps
    from app.db import SessionLocal, utcnow
    from app.recognition import recognizer

    db = SessionLocal()
    events = recognizer.sweep(db, now=utcnow() + timedelta(seconds=60))
    db.close()
    assert sum(1 for _o, e in events if e["type"] == "visit_ended") == 3
    visits = alice.get("/api/visits").json()["items"]
    assert all(v["exited_at"] for v in visits)
    assert any(e["type"] == "alert" and e["alert"]["kind"] == "camera_offline" for _o, e in events)


def test_live_view_and_events_reach_only_owner(alice, bob):
    zone = make_zone(alice, "Lobby")
    cam, tok = make_camera(alice, "Lobby cam", zone["id"])
    with alice.websocket_connect("/ws/events") as ev, \
            alice.websocket_connect(f"/ws/live/{cam['id']}?format=b64") as live, \
            bob.websocket_connect("/ws/events") as bob_ev:
        assert live.receive_json()["type"] == "status"
        ws, conn = agent(alice, tok)
        assert ev.receive_json() == {"type": "camera_status", "camera_id": cam["id"], "online": True}
        send_faces(conn, face(77))
        msg = live.receive_json()
        assert msg["type"] == "frame" and msg["data"]
        send_faces(conn, face(77, 0.01))
        seen = set()
        for _ in range(6):
            m = ev.receive_json()
            seen.add(m["type"])
            if "alert" in seen:
                break
        assert {"visit_started", "alert"} <= seen
        ws.__exit__(None, None, None)
    from app.hub import hub

    assert all(v.queue.empty() for v in hub.event_subs.get(2, set()))


def test_repairing_revokes_old_device(alice):
    cam, tok = make_camera(alice, "Desk")
    code = alice.post(f"/api/cameras/{cam['id']}/pair").json()["code"]
    assert alice.get("/api/agent/me", headers={"X-Camera-Token": tok}).status_code == 200
    new_tok = alice.post("/api/agent/pair", json={"code": code}).json()["token"]
    assert alice.get("/api/agent/me", headers={"X-Camera-Token": tok}).status_code == 401
    assert alice.get("/api/agent/me", headers={"X-Camera-Token": new_tok}).status_code == 200
    assert alice.post("/api/agent/pair", json={"code": code}).status_code == 400  # one-time


def test_recordings_upload_and_list(alice, bob):
    cam, tok = make_camera(alice, "Garage")
    webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 5000
    r = alice.post("/api/agent/recordings", headers={"X-Camera-Token": tok},
                   data={"started_at": "2026-12-03T10:00:00Z", "ended_at": "2026-12-03T10:01:00Z"},
                   files={"file": ("seg.webm", webm, "video/webm")})
    assert r.status_code == 201, r.text
    recs = alice.get("/api/recordings").json()
    assert len(recs) == 1 and recs[0]["duration"] == 60 and recs[0]["camera_name"] == "Garage"
    assert alice.get(recs[0]["url"]).content == webm
    assert bob.get("/api/recordings").json() == []
    assert bob.delete(f"/api/recordings/{recs[0]['id']}").status_code == 404
    bad = alice.post("/api/agent/recordings", headers={"X-Camera-Token": "cam_nope"},
                     data={"started_at": "2026-12-03T10:00:00Z", "ended_at": "2026-12-03T10:01:00Z"},
                     files={"file": ("seg.webm", webm, "video/webm")})
    assert bad.status_code == 401


def test_delete_account_removes_data(alice, bob):
    enroll(alice, "Fay", 5)
    assert alice.delete("/api/me").status_code == 200
    assert alice.get("/api/me").status_code == 401
    assert bob.get("/api/people").json() == []


# --- stripe webhook ----------------------------------------------------------------------

def test_stripe_webhook_updates_subscription(app, monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("VIGIL_STRIPE_SECRET_KEY", "sk_test_dummy")
    monkeypatch.setenv("VIGIL_STRIPE_WEBHOOK_SECRET", "whsec_test")
    monkeypatch.setenv("VIGIL_STRIPE_PRICE_PRO", "price_pro")
    get_settings.cache_clear()
    c = login(app, "stripe@example.com", plan=None)
    from app.db import SessionLocal, User

    db = SessionLocal()
    u = db.query(User).filter(User.email == "stripe@example.com").one()
    u.stripe_customer_id = "cus_1"
    db.commit()
    db.close()

    event = {"id": "evt_1", "type": "customer.subscription.updated", "data": {"object": {
        "id": "sub_1", "customer": "cus_1", "status": "active",
        "items": {"data": [{"price": {"id": "price_pro"}, "quantity": 12,
                             "current_period_end": 1893456000}]}}}}
    payload = json.dumps(event)
    ts = int(time.time())
    sig = hmac.new(b"whsec_test", f"{ts}.{payload}".encode(), hashlib.sha256).hexdigest()
    assert c.post("/api/billing/webhook", content=payload,
                  headers={"stripe-signature": "t=1,v1=bad"}).status_code == 400
    r = c.post("/api/billing/webhook", content=payload,
               headers={"stripe-signature": f"t={ts},v1={sig}", "content-type": "application/json"})
    assert r.status_code == 200, r.text
    me = c.get("/api/me").json()
    assert me["plan"] == "pro" and me["subscribed"] and me["current_period_end"].startswith("2030")
    assert me["camera_quantity"] == 12 and me["limits"]["cameras"] == 12


def test_demo_passcode(app, monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("VIGIL_DEV_LOGIN_PASSCODE", "open-sesame")
    get_settings.cache_clear()
    c = TestClient(app)
    assert c.get("/api/auth/config").json()["dev_login_passcode"] is True
    assert c.post("/api/auth/dev-login", json={"email": "x@example.com"}).status_code == 403
    r = c.post("/api/auth/dev-login", json={"email": "x@example.com", "passcode": "open-sesame"})
    assert r.status_code == 200


def test_apk_download(app, tmp_path):
    c = TestClient(app)
    assert c.get("/api/app/info").json()["android_apk"] is False
    assert c.get("/download/vigil.apk").status_code == 404
    (tmp_path / "downloads").mkdir()
    (tmp_path / "downloads" / "vigil.apk").write_bytes(b"PK" + b"0" * 100)
    info = c.get("/api/app/info").json()
    assert info["android_apk"] and info["apk_size"] == 102
    r = c.get("/download/vigil.apk")
    assert r.status_code == 200 and r.headers["content-type"] == "application/vnd.android.package-archive"


def test_change_cameras_updates_stripe_quantity(app, monkeypatch):
    """Changing the camera count updates the Stripe quantity, moving older subscriptions to the per-camera price."""
    from app.config import get_settings
    from app.db import SessionLocal, User
    from app.routes import billing

    monkeypatch.setenv("VIGIL_STRIPE_SECRET_KEY", "sk_test_dummy")
    monkeypatch.setenv("VIGIL_STRIPE_PRICE_PRO", "price_pro_per_camera")
    get_settings.cache_clear()
    c = login(app, "qty@example.com", plan=None)
    db = SessionLocal()
    u = db.query(User).filter(User.email == "qty@example.com").one()
    u.plan, u.subscription_status, u.stripe_subscription_id = "pro", "active", "sub_9"
    db.commit()
    db.close()
    assert c.get("/api/me").json()["limits"]["cameras"] == 50  # older flat-price subscription

    calls = []

    class Obj(dict):
        def to_dict(self):
            return dict(self)

    class Subs:
        def retrieve(self, sid):
            return Obj(id=sid, status="active", items={"data": [{"id": "si_1", "price": {"id": "price_old_flat"}, "quantity": 1}]})

        def update(self, sid, params):
            calls.append(params)
            item = params["items"][0]
            return Obj(id=sid, status="active", items={"data": [{"id": "si_1", "price": {"id": item["price"]}, "quantity": item["quantity"]}]})

    class Client:
        class v1:
            subscriptions = Subs()

    monkeypatch.setattr(billing, "client", lambda: Client())
    assert c.post("/api/billing/cameras", json={"cameras": 51}).status_code == 400
    me = c.post("/api/billing/cameras", json={"cameras": 7}).json()["user"]
    assert calls[0]["items"] == [{"id": "si_1", "quantity": 7, "price": "price_pro_per_camera"}]
    assert calls[0]["proration_behavior"] == "create_prorations"
    assert me["camera_quantity"] == 7 and me["limits"]["cameras"] == 7 and me["monthly_total"] == 21
