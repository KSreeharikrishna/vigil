"""Runtime settings, read from environment variables (prefix VIGIL_) or server/.env."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

SERVER_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="VIGIL_", env_file=SERVER_DIR / ".env", extra="ignore"
    )

    # Public URL of the site as the browser sees it, e.g. https://vigil.example.com.
    # Used for OAuth redirect URIs, Stripe return URLs and camera pairing QR codes.
    public_url: str = "http://localhost:5173"
    secret_key: str = "change-me-in-production-please-32+chars"
    database_url: str = f"sqlite:///{SERVER_DIR / 'data' / 'vigil.db'}"
    data_dir: Path = SERVER_DIR / "data"
    cookie_secure: bool = False
    session_days: int = 30

    # Google OAuth 2.0 (Web application client)
    google_client_id: str = ""
    google_client_secret: str = ""
    # Comma separated prefixes an app may ask to be sent back to after sign-in.
    mobile_redirect_prefixes: str = "vigil://,exp://"

    # Extra browser origins allowed to call the API (comma separated), e.g. the Expo web
    # preview at http://localhost:8081. Native mobile apps don't need this.
    cors_origins: str = ""

    # Local demo helpers. Never enable these on a public server.
    dev_login: bool = False
    # When set, demo sign-in also requires this passcode. Use it whenever a demo server is
    # reachable from the internet (for example through an ngrok tunnel).
    dev_login_passcode: str = ""
    demo_billing: bool = False

    # Stripe (test mode keys start with sk_test_ / whsec_)
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_starter: str = ""
    stripe_price_pro: str = ""
    stripe_price_business: str = ""
    # Camera cap for the Industrial plan; 0 means unlimited.
    industrial_max_cameras: int = 0

    # Recognition tuning
    match_threshold: float = 0.5  # max euclidean distance between face descriptors
    unknown_confirm_hits: int = 2  # sightings before an unknown face becomes a visit/alert
    exit_after_seconds: int = 20  # unseen this long => visit closed (exit timestamp)
    camera_offline_seconds: int = 30

    # Serve the built web app (web/dist) from the API server
    web_dist: Path = SERVER_DIR.parent / "web" / "dist"

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def stripe_enabled(self) -> bool:
        return bool(self.stripe_secret_key)

    @property
    def redirect_prefixes(self) -> list[str]:
        return [p.strip() for p in self.mobile_redirect_prefixes.split(",") if p.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
