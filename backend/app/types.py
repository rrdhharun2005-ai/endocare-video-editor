"""Custom column types."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import DateTime, TypeDecorator
from sqlalchemy.engine import Dialect


class UtcDateTime(TypeDecorator[datetime]):
    """A timestamp that is always stored as UTC and always read back aware.

    Postgres `TIMESTAMPTZ` preserves the offset, but SQLite silently drops it
    and hands back a naive datetime. Without this type the test suite would
    pass on SQLite while `storage.procedure_dir_name` -- which rejects naive
    timestamps, because a naive one makes directory order depend on the
    machine's timezone -- would fail on real data.

    Rejecting naive input on the way in is deliberate: a timestamp whose zone
    nobody recorded cannot be repaired later.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError(
                "naive datetime passed to a UtcDateTime column; attach a "
                "timezone at the point the time is measured"
            )
        return value.astimezone(timezone.utc)

    def process_result_value(
        self, value: Any, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            # SQLite path: the stored value is UTC by construction above.
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
