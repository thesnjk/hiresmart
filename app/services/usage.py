from datetime import datetime
from sqlalchemy.orm import Session

from ..models import UsageCounter, Subscription, PlanTier, SubscriptionStatus


def month_key(dt: datetime) -> str:
    """Return a YYYY-MM string for per-month usage bucketing."""
    return f"{dt.year:04d}-{dt.month:02d}"


def get_user_plan_and_limit(user_id, db: Session):
    """
    Returns a tuple (plan, stripe_subscription_id or None).
    If an active subscription exists with plan PRO, treat as PRO.
    Otherwise default to FREE.
    """
    sub = (
        db.query(Subscription)
        .filter(
            Subscription.user_id == user_id,
            Subscription.status == SubscriptionStatus.ACTIVE,
        )
        .first()
    )
    if sub and sub.plan == PlanTier.PRO:
        return (PlanTier.PRO, sub.stripe_subscription_id)
    return (PlanTier.FREE, None)


def get_or_create_counter(user_id, db: Session) -> UsageCounter:
    """Fetch or create the current month's UsageCounter for a user."""
    mk = month_key(datetime.utcnow())
    rec = (
        db.query(UsageCounter)
        .filter(UsageCounter.user_id == user_id, UsageCounter.month_key == mk)
        .first()
    )
    if not rec:
        rec = UsageCounter(user_id=user_id, month_key=mk, resumes_analyzed=0)
        db.add(rec)
        db.flush()  # make available without full commit
    return rec
