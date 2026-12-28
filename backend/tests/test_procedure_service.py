"""Tests for procedure start at the service layer.

Covers what the API tests cannot reach deterministically: the path taken when
two procedure rooms commit the same HIS order id at the same moment.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.models import Procedure
from app.schemas import StartProcedureRequest
from app.service import start_procedure
from app.storage import procedure_root

AT = datetime(2026, 12, 28, 10, 30, 0, tzinfo=timezone.utc)


def request(**overrides: object) -> StartProcedureRequest:
    body: dict[str, object] = {
        "his_order_id": "ORD-1",
        "patient_id": "MRN-1",
        "patient_name": "Doe, John",
        "started_at": AT,
    }
    body.update(overrides)
    return StartProcedureRequest(**body)  # type: ignore[arg-type]


class TestStartProcedure:
    def test_stores_a_relative_storage_path(
        self, session: Session, media_root: Path
    ):
        result = start_procedure(session, request(), media_root=media_root)

        # Absolute paths would break as soon as the media root moved.
        assert not Path(result.procedure.storage_path).is_absolute()
        assert (media_root / result.procedure.storage_path).is_dir()

    def test_reads_back_an_aware_timestamp(
        self, session: Session, media_root: Path
    ):
        # SQLite drops timezones; UtcDateTime must put them back, because the
        # storage layout refuses naive timestamps.
        result = start_procedure(session, request(), media_root=media_root)
        session.expire_all()

        reloaded = session.get(Procedure, result.procedure.id)
        assert reloaded is not None
        assert reloaded.started_at.tzinfo is not None
        assert reloaded.started_at == AT

    def test_second_call_is_a_reopen(self, session: Session, media_root: Path):
        first = start_procedure(session, request(), media_root=media_root)
        second = start_procedure(session, request(), media_root=media_root)

        assert first.created is True
        assert second.created is False
        assert second.procedure.id == first.procedure.id

    def test_reopen_recreates_a_directory_deleted_underneath_it(
        self, session: Session, media_root: Path
    ):
        # Someone clearing disk space between procedures should not stop
        # recording from resuming.
        result = start_procedure(session, request(), media_root=media_root)
        procedure_dir = media_root / result.procedure.storage_path

        for child in sorted(procedure_dir.iterdir()):
            child.rmdir()
        procedure_dir.rmdir()

        start_procedure(session, request(), media_root=media_root)

        assert procedure_dir.is_dir()
        assert len(list(procedure_dir.iterdir())) == 4

    def test_different_orders_for_one_patient_are_separate_procedures(
        self, session: Session, media_root: Path
    ):
        first = start_procedure(session, request(), media_root=media_root)
        second = start_procedure(
            session,
            request(his_order_id="ORD-2", started_at=AT + timedelta(hours=2)),
            media_root=media_root,
        )

        assert second.created is True
        assert second.procedure.id != first.procedure.id
        assert second.procedure.storage_path != first.procedure.storage_path


class TestConcurrentStart:
    def test_the_unique_constraint_rejects_a_duplicate_order(
        self, session: Session, media_root: Path
    ):
        # This constraint is what makes the recovery below correct; if it were
        # dropped, two procedures could claim one report's media.
        start_procedure(session, request(), media_root=media_root)

        session.add(
            Procedure(
                his_order_id="ORD-1",
                patient_id="MRN-9",
                started_at=AT,
                storage_path="x",
            )
        )
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()

    def test_loser_of_the_race_returns_the_winners_procedure(
        self,
        session_factory: sessionmaker[Session],
        media_root: Path,
        monkeypatch: pytest.MonkeyPatch,
    ):
        """The other room commits the same order first.

        Driven by making this session's commit fail the way Postgres would,
        after a rival row really has been committed. Racing two threads
        against SQLite would not reproduce it: the test database shares one
        connection, so the two sessions cannot truly interleave.
        """
        session = session_factory()
        other = session_factory()
        winner_id: list[str] = []
        real_commit = Session.commit

        def commit_losing_the_race(self: Session) -> None:
            # Only the first commit loses; the recovery path must then work.
            if winner_id:
                real_commit(self)
                return

            # Release this session's pending insert so the rival can take the
            # order id, then let the rival win.
            self.rollback()

            rival = Procedure(
                his_order_id="ORD-1",
                patient_id="MRN-1",
                patient_name="Doe, John",
                started_at=AT,
                storage_path="rival",
            )
            other.add(rival)
            real_commit(other)
            winner_id.append(rival.id)

            raise IntegrityError("duplicate key", None, Exception("conflict"))

        monkeypatch.setattr(Session, "commit", commit_losing_the_race)
        try:
            result = start_procedure(session, request(), media_root=media_root)
        finally:
            monkeypatch.setattr(Session, "commit", real_commit)

        assert winner_id, "the simulated rival never committed"
        assert result.created is False, "reported creating a procedure it did not"
        assert result.procedure.id == winner_id[0]

        # Exactly one procedure exists for that order.
        rows = session.scalars(
            select(Procedure).where(Procedure.his_order_id == "ORD-1")
        ).all()
        assert len(rows) == 1

        # The winner's channel directories exist, so the room that lost the
        # race can still record into them rather than failing the procedure.
        expected = procedure_root(
            media_root,
            mrn=result.procedure.patient_id,
            started_at=result.procedure.started_at,
            procedure_id=result.procedure.id,
            display_name=result.procedure.patient_name,
        )
        assert expected.is_dir(), f"{expected} was not created for the winner"
        assert len(list(expected.iterdir())) == 4

        session.close()
        other.close()
