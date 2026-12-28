"""Runtime configuration, read from the environment."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ENDOCARE_", env_file=".env", extra="ignore"
    )

    #: Where procedure media is written. One directory tree, shared by every
    #: procedure room, so the layout has to tolerate concurrent writers.
    media_root: Path = Path("./media").resolve()

    #: SQLAlchemy URL. Defaults to a local SQLite file so the service starts
    #: without a database server; production passes a postgresql+psycopg URL.
    database_url: str = "sqlite+pysqlite:///./endocare.db"

    #: Where the editor serves its own API. Only used for log messages.
    api_host: str = "127.0.0.1"
    api_port: int = 4100

    @field_validator("media_root")
    @classmethod
    def _absolute_media_root(cls, value: Path) -> Path:
        # A relative media root would resolve against the working directory,
        # which differs between a dev run and a service start -- and that
        # would silently split one procedure's media across two trees.
        return value.expanduser().resolve()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
