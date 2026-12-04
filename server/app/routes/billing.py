"""Subscriptions via Stripe Checkout + Customer Portal, kept in sync by webhooks."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..billing_plans import PLANS, plan_for_price, price_id
from ..billing_plans import plans as plan_table
from ..config import get_settings
from ..db import StripeEvent, User, get_db
from ..security import current_user
from .serializers import user_out

log = logging.getLogger("vigil.billing")
router = APIRouter(prefix="/api/billing", tags=["billing"])


def client() -> stripe.StripeClient:
    return stripe.StripeClient(get_settings().stripe_secret_key)


@router.get("/plans")
def plans():
    return [{"id": k, **v} for k, v in plan_table().items()]


class CheckoutIn(BaseModel):
    plan: str


@router.post("/checkout")
def checkout(body: CheckoutIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings()
    if body.plan not in PLANS:
        raise HTTPException(400, "Unknown plan")
    if not s.stripe_enabled:
        if not s.demo_billing:
            raise HTTPException(503, "Payments are not configured on this server")
        # Local demo only: activate the plan without taking payment.
        user.plan, user.subscription_status = body.plan, "demo"
        db.commit()
        return {"url": None, "user": user_out(user)}
    price = price_id(body.plan)
    if not price:
        raise HTTPException(503, f"No Stripe price configured for {body.plan}")
    c = client()
    if not user.stripe_customer_id:
        cust = c.v1.customers.create(params={"email": user.email, "name": user.name,
                                             "metadata": {"vigil_user_id": str(user.id)}})
        user.stripe_customer_id = cust.id
        db.commit()
    base = s.public_url.rstrip("/")
    session = c.v1.checkout.sessions.create(params={
        "mode": "subscription",
        "customer": user.stripe_customer_id,
        "client_reference_id": str(user.id),
        "line_items": [{"price": price, "quantity": 1}],
        "success_url": f"{base}/app/billing?status=success",
        "cancel_url": f"{base}/app/billing?status=cancelled",
        "allow_promotion_codes": True,
        "subscription_data": {"metadata": {"vigil_user_id": str(user.id)}},
    })
    return {"url": session.url}


@router.post("/portal")
def portal(user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings()
    if not s.stripe_enabled:
        if user.subscription_status == "demo":
            user.plan, user.subscription_status = "none", "canceled"
            db.commit()
            return {"url": None, "user": user_out(user)}
        raise HTTPException(503, "Payments are not configured on this server")
    if not user.stripe_customer_id:
        raise HTTPException(400, "No billing account yet")
    session = client().v1.billing_portal.sessions.create(params={
        "customer": user.stripe_customer_id,
        "return_url": s.public_url.rstrip("/") + "/app/billing",
    })
    return {"url": session.url}


def cancel_subscription_now(sub_id: str) -> None:
    try:
        client().v1.subscriptions.cancel(sub_id)
    except Exception:  # noqa: BLE001
        log.exception("Could not cancel subscription %s", sub_id)


def _ts(v) -> datetime | None:
    return datetime.fromtimestamp(v, timezone.utc).replace(tzinfo=None) if v else None


def apply_subscription(db: Session, user: User, sub: dict) -> None:
    items = (sub.get("items") or {}).get("data") or []
    item = items[0] if items else {}
    plan = plan_for_price((item.get("price") or {}).get("id", ""))
    status = sub.get("status", "none")
    user.stripe_subscription_id = sub.get("id")
    user.subscription_status = status
    if plan:
        user.plan = plan
    if status in ("canceled", "incomplete_expired"):
        user.plan = "none"
    # current_period_end moved from the subscription to its items in newer API versions
    user.current_period_end = _ts(sub.get("current_period_end") or item.get("current_period_end"))


@router.post("/webhook")
async def webhook(request: Request, db: Session = Depends(get_db)):
    s = get_settings()
    if not s.stripe_enabled or not s.stripe_webhook_secret:
        raise HTTPException(404)
    payload = await request.body()
    try:
        client().construct_event(payload, request.headers.get("stripe-signature"),
                                 s.stripe_webhook_secret)
    except Exception:  # noqa: BLE001 - bad signature or payload
        raise HTTPException(400, "Invalid signature") from None
    event = json.loads(payload)
    if db.get(StripeEvent, event["id"]):
        return {"ok": True, "duplicate": True}
    obj = event["data"]["object"]
    etype = event["type"]

    if etype == "checkout.session.completed" and obj.get("mode") == "subscription":
        user = db.get(User, int(obj.get("client_reference_id") or 0))
        if user and obj.get("subscription"):
            user.stripe_customer_id = user.stripe_customer_id or obj.get("customer")
            sub = client().v1.subscriptions.retrieve(obj["subscription"]).to_dict()
            apply_subscription(db, user, sub)
    elif etype.startswith("customer.subscription."):
        user = db.query(User).filter(User.stripe_customer_id == obj.get("customer")).one_or_none()
        if user:
            apply_subscription(db, user, obj)

    db.add(StripeEvent(id=event["id"]))
    db.commit()
    return {"ok": True}
