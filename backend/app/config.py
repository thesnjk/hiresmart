"""
Global application settings loaded from environment variables.
Compatible with Pydantic v2.
"""

from pydantic import AnyUrl
from pydantic_settings import BaseSettings  # <-- moved to separate package


class Settings(BaseSettings):
    OPENAI_API_KEY: str
    DATABASE_URL: (
        AnyUrl  # e.g., postgresql+psycopg2://user:pass@localhost:5432/hiresmart
    )
    STORAGE_DIR: str = "storage"
    OPENAI_MODEL: str = "gpt-4o-mini"
    MAX_FILE_MB: int = 10

    # Auth & Security
    SECRET_KEY: str = "CHANGE_ME"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 14  # 14 days

    # Stripe billing
    STRIPE_SECRET_KEY: str | None = None
    STRIPE_PUBLISHABLE_KEY: str | None = None
    STRIPE_PRODUCT_PRO: str | None = None  # e.g., prod_xxx for the PRO product
    STRIPE_PRICE_PRO: str | None = None  # e.g., price_xxx for the monthly PRO plan
    STRIPE_WEBHOOK_SECRET: str | None = None
    FRONTEND_URL: str = "http://localhost:3000"
    STRIPE_PORTAL_CONFIGURATION_ID: str | None = None

    # Plan limits
    FREE_TIER_LIMIT_PER_MONTH: int = 20
    PRO_TIER_LIMIT_PER_MONTH: int = 5000

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
