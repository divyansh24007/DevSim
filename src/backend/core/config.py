"""Application configuration loaded from DEVSIM_* environment variables."""

import os
from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_database_url() -> str:
    """Use writable /tmp SQLite on Vercel serverless unless DEVSIM_DATABASE_URL overrides it."""
    if os.environ.get("VERCEL"):
        return "sqlite:////tmp/devsim.db"
    return "sqlite:///./src/backend/devsim.db"


class Settings(BaseSettings):
    """Runtime settings for the DevSim API service."""

    app_name: str = "DevSim API"
    env: str = "development"
    allow_demo_auth: bool = True
    database_url: str = ""
    jwt_secret: str = "devsim-local-dev-secret-change-me-32chars"
    jwt_expire_minutes: int = 1440
    cors_origins: str = "http://localhost:4173,http://127.0.0.1:4173,http://localhost:3000"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    rate_limit_per_min: int = 60

    model_config = SettingsConfigDict(env_prefix="DEVSIM_", extra="ignore")

    @property
    def is_production(self) -> bool:
        return self.env.lower() == "production"

    @model_validator(mode="after")
    def _populate_database_url(self) -> "Settings":
        if not self.database_url:
            self.database_url = _default_database_url()
        if self.is_production and self.jwt_secret == "devsim-local-dev-secret-change-me-32chars" and not os.environ.get("VERCEL"):
            raise ValueError("DEVSIM_JWT_SECRET must be overridden when DEVSIM_ENV=production")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origin allowlist."""
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
