"""Database engine and session handling."""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(database_url: str) -> Engine:
    is_sqlite = database_url.startswith("sqlite")
    is_memory = is_sqlite and ":memory:" in database_url

    kwargs: dict[str, object] = {"pool_pre_ping": True}

    if is_sqlite:
        # FastAPI runs sync endpoints in a worker thread, so the connection is
        # used from a thread other than the one that opened it.
        kwargs["connect_args"] = {"check_same_thread": False}

    if is_memory:
        # Each new connection to ":memory:" opens its own empty database, so
        # without a single shared connection the tables created at startup are
        # invisible to request threads. Only affects tests; a file-backed
        # SQLite or Postgres URL keeps normal pooling.
        kwargs["poolclass"] = StaticPool

    engine = create_engine(database_url, **kwargs)  # type: ignore[arg-type]

    if is_sqlite:
        # SQLite ignores foreign keys unless asked, which would let the tests
        # pass while Postgres rejected the same write.
        @event.listens_for(engine, "connect")
        def _enable_foreign_keys(dbapi_connection, _record):  # type: ignore[no-untyped-def]
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    global _engine
    if _engine is None:
        _engine = make_engine(get_settings().database_url)
    return _engine


def get_sessionmaker() -> sessionmaker[Session]:
    global _SessionLocal
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(), expire_on_commit=False)
    return _SessionLocal


def get_session() -> Iterator[Session]:
    """FastAPI dependency: one session per request, rolled back on error."""
    session = get_sessionmaker()()
    try:
        yield session
    finally:
        session.close()
