"""Subscription plans, billed per camera.

Every plan is a price per camera per month. The subscriber picks how many cameras to pay for,
and that number is the only usage limit: spaces, rooms and enrolled people are unlimited.
Plans differ in features, recording retention and the most cameras one subscription may hold.

Prices are display values; the matching Stripe Price IDs (per-unit, monthly) come from settings.
"""

# Keys stay starter / pro / business so existing subscriptions and Stripe settings keep working;
# they are shown as Basic, Pro and Industrial. max_cameras of None means no cap.
_BASE: dict[str, dict] = {
    "starter": {
        "name": "Basic", "price_per_camera": 2, "max_cameras": 20, "retention_days": 7,
        "features": ["Up to 20 cameras", "Unlimited spaces and people", "7-day recordings",
                     "Intruder alerts"],
    },
    "pro": {
        "name": "Pro", "price_per_camera": 3, "max_cameras": 50, "retention_days": 30,
        "features": ["Up to 50 cameras", "Unlimited spaces and people", "30-day recordings",
                     "Room access rules", "Entry/exit reports"],
    },
    "business": {
        "name": "Industrial", "price_per_camera": 4, "max_cameras": None, "retention_days": 90,
        "features": ["Any number of cameras", "Unlimited spaces and people", "90-day recordings",
                     "Priority support", "Everything in Pro"],
    },
}


def plans() -> dict[str, dict]:
    """The plans, with the Industrial camera cap from settings (0 = no cap)."""
    from .config import get_settings

    cap = get_settings().industrial_max_cameras
    out = {k: {**v, "features": list(v["features"])} for k, v in _BASE.items()}
    if cap > 0:
        out["business"]["max_cameras"] = cap
        out["business"]["features"][0] = f"Up to {cap} cameras"
    return out


PLANS = _BASE  # plan keys and names; use plans() for limits


def camera_limit(plan_key: str, quantity: int | None) -> int | None:
    """Cameras a subscriber may have: what they pay for, within the plan's cap.

    quantity is None for subscriptions made before per-camera billing; they keep the plan's
    full cap until their subscription is moved to a per-camera price.
    """
    plan = plans().get(plan_key)
    if plan is None:
        return 0
    cap = plan["max_cameras"]
    if quantity is None:
        return cap
    return quantity if cap is None else min(quantity, cap)


def monthly_total(plan_key: str, cameras: int) -> int:
    plan = plans().get(plan_key)
    return plan["price_per_camera"] * cameras if plan else 0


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
