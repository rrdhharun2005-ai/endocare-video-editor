"""FastAPI application for the Endocare video editor."""

from __future__ import annotations

import logging

from fastapi import FastAPI

from .api import media, procedures
from .config import Settings, get_settings
from .db import Base, get_engine

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the application.

    `settings` is injected by tests so each one gets its own media root and
    database; in production it is read from the environment.
    """
    if settings is None:
        settings = get_settings()

    app = FastAPI(
        title="Endocare Video Editor API",
        version="0.1.0",
        summary="Procedures, channel recordings and captures for endoscopy reporting",
    )

    # Alembic owns the schema in production; this keeps a fresh dev or test
    # database usable without a migration step.
    Base.metadata.create_all(get_engine())

    settings.media_root.mkdir(parents=True, exist_ok=True)
    logger.info("Media root: %s", settings.media_root)

    # Endpoints read settings through the get_settings dependency, so an
    # injected Settings has to replace it for them too.
    app.dependency_overrides[get_settings] = lambda: settings

    app.include_router(procedures.router)
    app.include_router(media.router)

    @app.get("/api/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "media_root": str(settings.media_root),
            "media_root_writable": settings.media_root.is_dir(),
        }

    return app


app = create_app()
