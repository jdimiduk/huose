from datetime import timedelta
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HUOSE_", env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./huose.db"
    echo_sql: bool = False
    # Built web frontend (`npm run build` in frontend/). Served at / when the directory exists.
    frontend_dist: Path = Path(__file__).resolve().parents[2] / "frontend" / "dist"

    # Background job: generates events from schedules and persists status transitions.
    scheduler_enabled: bool = True
    scheduler_interval_seconds: float = Field(60, gt=0)
    # How far ahead upcoming occurrences are created (as `scheduled` events).
    generation_lookahead: timedelta = timedelta(hours=24)
    # After downtime, at most this many of the most recent missed occurrences are backfilled.
    max_backfill_per_schedule: int = Field(100, ge=1)


@lru_cache
def get_settings() -> Settings:
    return Settings()
