"""Subscription plans. Prices are display values; Stripe Price IDs come from settings."""

PLANS: dict[str, dict] = {
    "starter": {
        "name": "Starter", "price": 9, "cameras": 2, "people": 10, "retention_days": 7,
        "features": ["2 cameras", "10 enrolled people", "7-day recordings", "Intruder alerts"],
    },
    "pro": {
        "name": "Pro", "price": 29, "cameras": 8, "people": 100, "retention_days": 30,
        "features": ["8 cameras", "100 enrolled people", "30-day recordings",
                     "Zone access rules", "Entry/exit reports"],
    },
    "business": {
        "name": "Business", "price": 79, "cameras": 25, "people": 500, "retention_days": 90,
        "features": ["25 cameras", "500 enrolled people", "90-day recordings",
                     "Priority support", "Everything in Pro"],
    },
}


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
