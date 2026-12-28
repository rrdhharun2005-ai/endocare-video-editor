"""Tests for UtcDateTime.

Without these, dropping the naive-timestamp guard goes unnoticed: every other
test happens to pass aware datetimes, so the suite stays green while real
data -- a timestamp taken with datetime.now() somewhere -- would be stored
with no zone and make directory ordering depend on the machine's timezone.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import StatementError
from sqlalchemy.orm import Session

from app.models import Procedure
from app.types import UtcDateTime

IST = timezone(timedelta(hours=5, minutes=30))
AT = datetime(2026, 12, 28, 10, 30, 0, tzinfo=timezone.utc)


class TestBinding:
    def test_rejects_a_naive_datetime(self):
        with pytest.raises(ValueError, match="naive datetime"):
            UtcDateTime().process_bind_param(datetime(2026, 12, 28), None)

    def test_converts_a_non_utc_zone_to_utc(self):
        stored = UtcDateTime().process_bind_param(AT.astimezone(IST), None)

        assert stored == AT
        assert stored is not None
        assert stored.utcoffset() == timedelta(0)

    def test_passes_none_through(self):
        assert UtcDateTime().process_bind_param(None, None) is None


class TestReading:
    def test_attaches_utc_to_a_naive_stored_value(self):
        # The SQLite path: the column dropped the zone, but the value was
        # converted to UTC on the way in.
        value = UtcDateTime().process_result_value(datetime(2026, 12, 28), None)

        assert value is not None
        assert value.tzinfo is not None
        assert value.utcoffset() == timedelta(0)

    def test_passes_none_through(self):
        assert UtcDateTime().process_result_value(None, None) is None


class TestThroughTheDatabase:
    def test_a_naive_start_time_is_refused_on_write(
        self, session: Session
    ):
        session.add(
            Procedure(
                his_order_id="ORD-NAIVE",
                patient_id="MRN-1",
                started_at=datetime(2026, 12, 28, 10, 30),
                storage_path="x",
            )
        )

        # SQLAlchemy wraps the type's ValueError in a StatementError.
        with pytest.raises(StatementError, match="naive datetime"):
            session.flush()

        session.rollback()

    def test_a_non_utc_start_time_round_trips_as_the_same_instant(
        self, session: Session
    ):
        session.add(
            Procedure(
                his_order_id="ORD-IST",
                patient_id="MRN-1",
                started_at=AT.astimezone(IST),
                storage_path="x",
            )
        )
        session.commit()
        session.expire_all()

        stored = session.query(Procedure).filter_by(his_order_id="ORD-IST").one()

        assert stored.started_at == AT
        assert stored.started_at.tzinfo is not None
