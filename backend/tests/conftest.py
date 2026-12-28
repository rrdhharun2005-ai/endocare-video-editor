"""Shared fixtures: an isolated database and media root per test."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app import db as db_module
from app.config import Settings
from app.db import Base, make_engine
from app.main import create_app


@pytest.fixture
def media_root(tmp_path: Path) -> Path:
    root = tmp_path / "media"
    root.mkdir()
    return root


@pytest.fixture
def session_factory() -> Iterator[sessionmaker[Session]]:
    # In-memory keeps the suite fast; make_engine switches foreign keys on,
    # which SQLite otherwise ignores.
    engine = make_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, expire_on_commit=False)
    engine.dispose()


@pytest.fixture
def session(session_factory: sessionmaker[Session]) -> Iterator[Session]:
    with session_factory() as s:
        yield s


@pytest.fixture
def client(
    media_root: Path, session_factory: sessionmaker[Session]
) -> Iterator[TestClient]:
    """A TestClient sharing this test's database and media root."""
    # Endpoints resolve their session through db.get_session, which reads the
    # module-level sessionmaker; point it at this test's database.
    db_module._engine = session_factory.kw["bind"]
    db_module._SessionLocal = session_factory

    app = create_app(
        Settings(media_root=media_root, database_url="sqlite+pysqlite:///:memory:")
    )

    with TestClient(app) as c:
        yield c

    db_module._engine = None
    db_module._SessionLocal = None
