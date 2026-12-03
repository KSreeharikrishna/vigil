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
    from app.recognition import recognizer

    get_settings.cache_clear()
    recognizer.reset()
    hub.__init__()
    yield create_app()
    get_settings.cache_clear()


def login(app, email, plan="pro"):
    c = TestClient(app)
    r = c.post("/api/auth/dev-login", json={"email": email, "name": email.split("@")[0]})
    assert r.status_code == 200, r.text
    if plan:
        assert c.post("/api/billing/checkout", json={"plan": plan}).status_code == 200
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
