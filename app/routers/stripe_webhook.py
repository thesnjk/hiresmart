from fastapi import APIRouter, Request, Depends, HTTPException, Header, Response
from sqlalchemy.orm import Session
import stripe
import datetime
from typing import Optional
import logging

from ..db import get_db
from ..config import settings
from ..models import Subscription, User, PlanTier

router = APIRouter(prefix="/billing", tags=["billing"])
logger = logging.getLogger(__name__)

# Configure Stripe once (best-effort); we'll ensure again per-request
if settings.STRIPE_SECRET_KEY:
    stripe.api_key = settings.STRIPE_SECRET_KEY


def _ensure_stripe_configured():
    key = getattr(settings, "STRIPE_SECRET_KEY", None)
    if not key or not isinstance(key, str) or not key.startswith("sk_"):
        raise HTTPException(
            500, "Stripe not configured: missing STRIPE_SECRET_KEY (sk_...)"
        )
    stripe.api_key = key


# Helper to attach a Stripe customer to a user by email if needed
def _attach_customer_to_user(
    db: Session, customer_id: Optional[str], email: Optional[str]
) -> None:
    """Ensure our User row has the given stripe_customer_id.
    If there is already a user with this customer_id we do nothing.
    Otherwise, try to find a user by email and attach the customer_id if missing.
    """
    if not customer_id:
        return
    # If already mapped, nothing to do
    existing = db.query(User).filter(User.stripe_customer_id == customer_id).first()
    if existing:
        return
    if not email:
        return
    user = db.query(User).filter(User.email.ilike(email)).first()
    if user and not user.stripe_customer_id:
        user.stripe_customer_id = customer_id
        db.add(user)
        db.commit()


def _map_status(status: Optional[str]) -> str:
    # Store as lower-case string or adapt to your Enum if needed
    return (status or "").lower() or "canceled"


def _plan_from_price_id(price_id: Optional[str]) -> PlanTier:
    if not price_id:
        return PlanTier.FREE
    return PlanTier.PRO if price_id == settings.STRIPE_PRICE_PRO else PlanTier.FREE


def _epoch_to_dt(ts: Optional[int]) -> Optional[datetime.datetime]:
    if not ts:
        return None
    return datetime.datetime.fromtimestamp(int(ts), tz=datetime.timezone.utc)


def _upsert_for_customer(
    db: Session, customer_id: str, sub_obj: Optional[dict]
) -> None:
    if not customer_id:
        return
    user = db.query(User).filter(User.stripe_customer_id == customer_id).first()
    if not user:
        return

    rec = (
        db.query(Subscription)
        .filter(Subscription.user_id == user.id)
        .order_by(Subscription.created_at.desc())
        .first()
    )
    if not rec:
        rec = Subscription(user_id=user.id)

    # Determine price/plan from the subscription object if provided
    stripe_sub_id = None
    stripe_price_id = None
    status_val = None
    current_period_end = None

    if sub_obj:
        stripe_sub_id = sub_obj.get("id")
        status_val = _map_status(sub_obj.get("status"))
        items = (sub_obj.get("items", {}) or {}).get("data", []) or []
        if items:
            price = (items[0] or {}).get("price", {}) or {}
            stripe_price_id = price.get("id")
        current_period_end = _epoch_to_dt(sub_obj.get("current_period_end"))

    # If we still don't have a price from sub_obj (e.g., checkout.session.completed), try fetching subs list
    if not stripe_price_id and customer_id:
        try:
            subs = stripe.Subscription.list(customer=customer_id, limit=1)
            data = subs.get("data") or []
            if data:
                s = data[0]
                stripe_sub_id = stripe_sub_id or s.get("id")
                status_val = status_val or _map_status(s.get("status"))
                items = (s.get("items", {}) or {}).get("data", []) or []
                if items:
                    price = (items[0] or {}).get("price", {}) or {}
                    stripe_price_id = price.get("id")
                current_period_end = current_period_end or _epoch_to_dt(
                    s.get("current_period_end")
                )
        except Exception:
            # ignore fetch failures; we'll still mark something reasonable below
            pass

    # Apply to our record
    if stripe_sub_id:
        rec.stripe_subscription_id = stripe_sub_id
    if stripe_price_id:
        rec.stripe_price_id = stripe_price_id

    plan = _plan_from_price_id(stripe_price_id or rec.stripe_price_id)
    rec.plan = plan
    if status_val:
        rec.status = status_val
    if current_period_end:
        rec.current_period_end = current_period_end

    db.add(rec)
    db.commit()


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    db: Session = Depends(get_db),
    stripe_signature: str = Header(None, alias="Stripe-Signature"),
):
    _ensure_stripe_configured()

    # Log minimal context for debugging (no sensitive secrets)
    logger.info(
        "Stripe webhook hit. Headers present: %s", "Stripe-Signature" in request.headers
    )

    if not settings.STRIPE_WEBHOOK_SECRET:
        raise HTTPException(500, "Stripe webhook secret not configured")

    payload = await request.body()

    if not stripe_signature:
        logger.warning("Missing Stripe-Signature header")
        raise HTTPException(status_code=400, detail="Missing Stripe-Signature header")

    try:
        event = stripe.Webhook.construct_event(
            payload=payload,
            sig_header=stripe_signature,
            secret=settings.STRIPE_WEBHOOK_SECRET,
        )
    except stripe.error.SignatureVerificationError as e:
        logger.warning(
            "Stripe signature verification failed: %s. Check STRIPE_WEBHOOK_SECRET matches your CLI/Dashboard endpoint.",
            e,
        )
        raise HTTPException(status_code=400, detail="Invalid Stripe signature")
    except ValueError as e:
        logger.warning("Invalid JSON payload: %s", e)
        raise HTTPException(status_code=400, detail="Invalid payload")
    except Exception as e:
        logger.exception("Unexpected error during webhook verification: %s", e)
        raise HTTPException(status_code=400, detail="Webhook verification failed")

    event_type = event.get("type")
    obj = event.get("data", {}).get("object", {}) or {}

    logger.info("Stripe event received: %s", event_type)

    # Handle the core events that change subscription state
    if event_type == "checkout.session.completed":
        # Session contains customer and subscription ids
        customer_id = obj.get("customer")

        # Prefer deterministic mapping via client_reference_id (our user.id)
        client_ref = obj.get("client_reference_id")
        if client_ref:
            try:
                uid = int(str(client_ref))
                user = db.query(User).filter(User.id == uid).first()
                if user and not user.stripe_customer_id and customer_id:
                    user.stripe_customer_id = customer_id
                    db.add(user)
                    db.commit()
            except Exception:
                pass

        # Fallback: attach by email if still not mapped
        details = obj.get("customer_details") or {}
        email = details.get("email") or obj.get("customer_email")
        _attach_customer_to_user(db, customer_id, email)

        sub_id = obj.get("subscription")
        sub_obj = None
        if sub_id:
            try:
                sub_obj = stripe.Subscription.retrieve(sub_id)
            except Exception as e:
                logger.exception("Failed to retrieve subscription %s: %s", sub_id, e)
                sub_obj = None
        _upsert_for_customer(db, customer_id, sub_obj)

    elif event_type in ("invoice.payment_succeeded", "invoice.payment_failed"):
        # Invoices reference a subscription id
        customer_id = obj.get("customer")
        sub_id = obj.get("subscription")
        sub_obj = None
        if sub_id:
            try:
                sub_obj = stripe.Subscription.retrieve(sub_id)
            except Exception as e:
                logger.exception(
                    "Failed to retrieve subscription %s from invoice: %s", sub_id, e
                )
                sub_obj = None
        _upsert_for_customer(db, customer_id, sub_obj)

    elif event_type in (
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.resumed",
    ):
        # Full subscription object provided
        customer_id = obj.get("customer")
        _upsert_for_customer(db, customer_id, obj)

    elif event_type in (
        "customer.subscription.deleted",
        "customer.subscription.paused",
    ):
        # Mark as canceled/paused
        customer_id = obj.get("customer")
        _upsert_for_customer(db, customer_id, obj)

    # Ignore other events
    return Response(status_code=200)
