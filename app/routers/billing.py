from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
import stripe
from stripe.error import InvalidRequestError as StripeInvalidRequestError

from datetime import datetime, timezone

from ..db import get_db
from ..config import settings
from ..models import Subscription, PlanTier, User
from ..services.auth import get_current_user
from ..services.usage import get_or_create_counter

router = APIRouter(prefix="/billing", tags=["billing"])

# Configure Stripe once
if settings.STRIPE_SECRET_KEY:
    stripe.api_key = settings.STRIPE_SECRET_KEY


def _ensure_stripe_configured():
    """Ensure stripe.api_key is set from settings and is a secret key (sk_...)."""
    key = getattr(settings, "STRIPE_SECRET_KEY", None)
    if not key or not isinstance(key, str) or not key.startswith("sk_"):
        raise HTTPException(
            500, "Stripe not configured: missing STRIPE_SECRET_KEY (sk_...)"
        )
    # Re-assign on each call to be robust across reloads/workers
    stripe.api_key = key


@router.get("/usage")
def get_usage(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """
    Return canonical usage shape expected by the frontend:

    {
        "plan": "FREE"|"PRO",
        "month_key": "YYYY-MM",
        "used": int,
        "limit": int
    }
    """
    # Most recent subscription for this user
    sub = (
        db.query(Subscription)
        .filter(Subscription.user_id == user.id)
        .order_by(Subscription.created_at.desc())
        .first()
    )
    counter = get_or_create_counter(user.id, db)

    # Determine if subscription is active/entitled
    status_val = getattr(sub, "status", None) if sub else None
    status_str = (getattr(status_val, "value", status_val) or "").lower()
    is_active = status_str in {"active", "past_due"}

    # Decide plan from subscription
    plan = (
        PlanTier.PRO
        if (sub and is_active and sub.plan == PlanTier.PRO)
        else PlanTier.FREE
    )
    limit = (
        settings.PRO_TIER_LIMIT_PER_MONTH
        if plan == PlanTier.PRO
        else settings.FREE_TIER_LIMIT_PER_MONTH
    )

    used = int(counter.resumes_analyzed or 0)
    lim = int(limit or 0)
    plan_str = "PRO" if plan == PlanTier.PRO else "FREE"

    # Flat canonical response (snake_case)
    return {
        "plan": plan_str,
        "month_key": counter.month_key,  # e.g. "2025-08"
        "used": used,
        "limit": lim,
    }


@router.post("/create-checkout-session")
def create_checkout_session(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    _ensure_stripe_configured()
    if not settings.STRIPE_PRICE_PRO:
        raise HTTPException(500, "Stripe not configured: missing STRIPE_PRICE_PRO")

    # Ensure Stripe customer exists
    if not user.stripe_customer_id:
        customer = stripe.Customer.create(email=user.email)
        user.stripe_customer_id = customer["id"]
        db.add(user)
        db.commit()

    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    session = stripe.checkout.Session.create(
        mode="subscription",
        customer=user.stripe_customer_id,  # attach to existing Stripe customer
        line_items=[{"price": settings.STRIPE_PRICE_PRO, "quantity": 1}],
        success_url=f"{frontend_url.rstrip('/')}/account?upgraded=1",
        cancel_url=f"{frontend_url.rstrip('/')}/pricing?cancel=1",
        billing_address_collection="auto",
        # ✅ deterministic mapping back to our user for the webhook
        client_reference_id=str(user.id),
        metadata={"user_id": str(user.id), "app": "hiresmart"},
    )
    return {"url": session.url}


@router.get("/portal")
def billing_portal(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    _ensure_stripe_configured()
    if not user.stripe_customer_id:
        raise HTTPException(400, "No Stripe customer on file")

    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    return_url = f"{frontend_url.rstrip('/')}/account"
    portal_config_id = getattr(settings, "STRIPE_PORTAL_CONFIGURATION_ID", None)

    try:
        params = {
            "customer": user.stripe_customer_id,
            "return_url": return_url,
        }
        if portal_config_id:
            params["configuration"] = portal_config_id

        session = stripe.billing_portal.Session.create(**params)
        return {"url": session.url}
    except StripeInvalidRequestError as e:
        if "default configuration" in str(e).lower():
            raise HTTPException(
                500,
                (
                    "Stripe Customer Portal not configured for this mode. "
                    "In Stripe Dashboard (TEST mode): Settings → Billing → Customer portal → Save. "
                    "Alternatively set STRIPE_PORTAL_CONFIGURATION_ID to a valid 'pc_...' id."
                ),
            )
        raise
