from sqlalchemy import (
    Column,
    Text,
    TIMESTAMP,
    func,
    ForeignKey,
    Float,
    String,
    Integer,
    Boolean,
    Enum as SAEnum,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
import uuid
from .db import Base

from enum import Enum


class Job(Base):
    __tablename__ = "jobs"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(Text, nullable=False)
    description_text = Column(Text, nullable=False)
    jd_file_path = Column(Text)
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())
    resumes = relationship("Resume", back_populates="job", cascade="all,delete-orphan")


class Resume(Base):
    __tablename__ = "resumes"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id = Column(
        UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False
    )
    candidate_name = Column(Text)
    email = Column(Text)
    phone = Column(Text)
    source_filename = Column(Text, nullable=False)
    file_path = Column(Text, nullable=False)
    raw_text = Column(Text)
    parsed_json = Column(JSONB)
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())
    job = relationship("Job", back_populates="resumes")
    evaluations = relationship(
        "Evaluation", back_populates="resume", cascade="all,delete-orphan"
    )


class Evaluation(Base):
    __tablename__ = "evaluations"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id = Column(
        UUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False
    )
    resume_id = Column(
        UUID(as_uuid=True), ForeignKey("resumes.id", ondelete="CASCADE"), nullable=False
    )
    rule_score = Column(Float, nullable=False, server_default="0")
    llm_score = Column(Float, nullable=False, server_default="0")
    final_score = Column(Float, nullable=False, server_default="0")
    strengths = Column(Text)
    weaknesses = Column(Text)
    summary_note = Column(Text)
    suggested_questions = Column(JSONB)
    llm_explanation = Column(Text)
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())
    resume = relationship("Resume", back_populates="evaluations")


# ------------------------
# Auth/Billing/Usage Models
# ------------------------


class PlanTier(str, Enum):
    """Available subscription plans."""

    FREE = "FREE"
    PRO = "PRO"


class SubscriptionStatus(str, Enum):
    ACTIVE = "ACTIVE"
    CANCELED = "CANCELED"
    PAST_DUE = "PAST_DUE"


class User(Base):
    __tablename__ = "users"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    stripe_customer_id = Column(String, nullable=True)
    is_active = Column(Boolean, nullable=False, server_default="true")
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())

    # Relationships
    subscriptions = relationship(
        "Subscription", back_populates="user", cascade="all,delete-orphan"
    )
    usage_counters = relationship(
        "UsageCounter", back_populates="user", cascade="all,delete-orphan"
    )


class Subscription(Base):
    __tablename__ = "subscriptions"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    plan = Column(SAEnum(PlanTier), nullable=False, default=PlanTier.FREE)
    stripe_subscription_id = Column(String, nullable=True, index=True)
    stripe_price_id = Column(String, nullable=True)
    status = Column(
        SAEnum(
            SubscriptionStatus,
            name="subscriptionstatus",
            create_type=False,
            native_enum=True,
            validate_strings=True,
        ),
        nullable=False,
        server_default="ACTIVE",
    )
    current_period_end = Column(TIMESTAMP(timezone=True), nullable=True)
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User", back_populates="subscriptions")


class UsageCounter(Base):
    __tablename__ = "usage_counters"
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    month_key = Column(String, nullable=False, index=True)  # e.g., "2025-08"
    resumes_analyzed = Column(Integer, nullable=False, server_default="0")
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User", back_populates="usage_counters")
