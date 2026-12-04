"""Subscription plans. Prices are display values; Stripe Price IDs come from settings."""

# Keys stay starter / pro / business so existing subscriptions and Stripe settings keep working;
# they are shown as Basic, Pro and Industrial. A limit of None means unlimited.
_BASE: dict[str, dict] = {
    "starter": {
        "name": "Basic", "price": 9, "spaces": 3, "cameras": 20, "people": 10, "retention_days": 7,
        "features": ["Up to 20 cameras", "3 spaces (houses or offices)", "10 enrolled people",
                     "7-day recordings", "Intruder alerts"],
    },
    "pro": {
        "name": "Pro", "price": 29, "spaces": 10, "cameras": 50, "people": 100, "retention_days": 30,
        "features": ["Up to 50 cameras", "10 spaces", "100 enrolled people", "30-day recordings",
                     "Room access rules", "Entry/exit reports"],
    },
    "business": {
        "name": "Industrial", "price": 79, "spaces": None, "cameras": None, "people": 500,
        "retention_days": 90,
        "features": ["Unlimited cameras", "Unlimited spaces", "500 enrolled people",
                     "90-day recordings", "Priority support", "Everything in Pro"],
    },
}


def plans() -> dict[str, dict]:
    """The plans, with the Industrial camera cap from settings (0 = unlimited)."""
    from .config import get_settings

    cap = get_settings().industrial_max_cameras
    out = {k: {**v, "features": list(v["features"])} for k, v in _BASE.items()}
    if cap > 0:
        out["business"]["cameras"] = cap
        out["business"]["features"][0] = f"Up to {cap} cameras"
    return out


PLANS = _BASE  # plan keys and names; use plans() for limits


def price_id(plan: str) -> str:
    from .config import get_settings

    s = get_settings()
    return {"starter": s.stripe_price_starter, "pro": s.stripe_price_pro,
            "business": s.stripe_price_business}.get(plan, "")


def plan_for_price(price: str) -> str | None:
    for key in PLANS:
        if price and price_id(key) == price:
            return key
    return None
