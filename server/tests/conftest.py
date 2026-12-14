import random

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("VIGIL_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("VIGIL_DATABASE_URL", f"sqlite:///{tmp_path / 'test.db'}")
    monkeypatch.setenv("VIGIL_DEV_LOGIN", "1")
    monkeypatch.setenv("VIGIL_DEMO_BILLING", "1")
    monkeypatch.setenv("VIGIL_SECRET_KEY", "test-secret-key-that-is-long-enough-123")
    monkeypatch.setenv("VIGIL_WEB_DIST", str(tmp_path / "no-dist"))
    monkeypatch.setenv("VIGIL_EXIT_AFTER_SECONDS", "20")
    for k in ("VIGIL_STRIPE_SECRET_KEY", "VIGIL_STRIPE_WEBHOOK_SECRET",
              "VIGIL_GOOGLE_CLIENT_ID", "VIGIL_GOOGLE_CLIENT_SECRET"):
        monkeypatch.setenv(k, "")
    from app.config import get_settings
    from app.hub import hub
    from app.main import create_app
    from app.placement import placement
    from app.recognition import recognizer

    get_settings.cache_clear()
    recognizer.reset()
    placement.reset()
    hub.__init__()
    yield create_app()
    get_settings.cache_clear()


def login(app, email, plan="pro", cameras=20):
    c = TestClient(app)
    r = c.post("/api/auth/dev-login", json={"email": email, "name": email.split("@")[0]})
    assert r.status_code == 200, r.text
    if plan:
        assert c.post("/api/billing/checkout", json={"plan": plan, "cameras": cameras}).status_code == 200
    return c


@pytest.fixture
def alice(app):
    return login(app, "alice@example.com")


@pytest.fixture
def bob(app):
    return login(app, "bob@example.com")


def face(seed: int, noise: float = 0.0) -> list[float]:
    """A deterministic fake 128-d descriptor; different seeds are far apart."""
    rnd = random.Random(seed)
    base = [rnd.uniform(-0.2, 0.2) for _ in range(128)]
    if noise:
        n = random.Random(seed * 1000 + int(noise * 1e6))
        base = [x + n.uniform(-noise, noise) for x in base]
    return base


JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 2000 + b"\xff\xd9"


def room_scene(seed: int):
    """A made-up room: walls, floor and furniture in colours picked from the seed."""
    from PIL import Image, ImageDraw, ImageFilter

    rnd = random.Random(seed)
    def col():
        return tuple(rnd.randint(20, 235) for _ in range(3))
    w, h = 960, 720
    img = Image.new("RGB", (w, h), col())
    d = ImageDraw.Draw(img)
    d.rectangle([0, int(h * rnd.uniform(0.55, 0.7)), w, h], fill=col())
    for _ in range(rnd.randint(6, 10)):
        x, y = rnd.randint(0, w - 80), rnd.randint(0, h - 80)
        bw, bh = rnd.randint(60, 300), rnd.randint(60, 300)
        shape = d.rectangle if rnd.random() < 0.7 else d.ellipse
        shape([x, y, x + bw, y + bh], fill=col(), outline=col(), width=rnd.randint(1, 6))
    for _ in range(40):
        x, y = rnd.randint(0, w), rnd.randint(0, h)
        d.line([x, y, x + rnd.randint(-120, 120), y + rnd.randint(-120, 120)], fill=col(), width=2)
    return img.filter(ImageFilter.GaussianBlur(1))


def scene_view(img, seed: int, zoom: float = 0.85, light: float = 1.0) -> bytes:
    """One camera frame of a scene: a slightly shifted crop with some lighting change."""
    import io

    from PIL import ImageEnhance

    rnd = random.Random(seed)
    w, h = img.size
    cw, ch = int(w * zoom), int(h * zoom)
    x, y = rnd.randint(0, w - cw), rnd.randint(0, h - ch)
    v = img.crop((x, y, x + cw, y + ch)).resize((640, 480))
    v = ImageEnhance.Brightness(v).enhance(light * rnd.uniform(0.92, 1.08))
    buf = io.BytesIO()
    v.save(buf, "JPEG", quality=75)
    return buf.getvalue()
