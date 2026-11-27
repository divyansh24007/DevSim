"""Application configuration loaded from DEVSIM_* environment variables."""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the DevSim API service."""

    app_name: str = "DevSim API"
    env: str = "development"
    database_url: str = "sqlite:///./src/backend/devsim.db"
    jwt_secret: str = "devsim-local-dev-secret-change-me-32chars"
    jwt_expire_minutes: int = 1440
    cors_origins: str = "http://localhost:4173,http://127.0.0.1:4173,http://localhost:3000"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    rate_limit_per_min: int = 60

    model_config = SettingsConfigDict(env_prefix="DEVSIM_", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origin allowlist."""
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
