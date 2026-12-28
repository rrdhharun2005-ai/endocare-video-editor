"""Procedure lifecycle: the operations the editor performs."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .channels import ALL_CHANNELS
from .models import Procedure
from .schemas import ChannelDirs, StartProcedureRequest
from .storage import create_procedure_dirs


class ProcedureStartResult:
    """A started procedure, and whether this call is what started it."""

    def __init__(self, procedure: Procedure, *, created: bool) -> None:
        self.procedure = procedure
        self.created = created


def start_procedure(
    session: Session,
    request: StartProcedureRequest,
    *,
    media_root: Path,
) -> ProcedureStartResult:
    """Create (or re-open) a procedure and its four channel directories.

    Idempotent on `his_order_id`. Calling it again returns the existing
    procedure with `created=False` and leaves recorded media untouched --
    which is what happens every time the editor is relaunched for a patient
    whose procedure is already under way.

    Directory creation is deliberately ordered after the row is committed, so
    that a crash leaves at worst an empty directory tree rather than media
    with no record of which patient it belongs to.
    """
    existing = session.scalar(
        select(Procedure).where(Procedure.his_order_id == request.his_order_id)
    )
    if existing is not None:
        _ensure_dirs(existing, media_root)
        return ProcedureStartResult(existing, created=False)

    started_at = request.started_at or datetime.now(timezone.utc)
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)

    procedure = Procedure(
        his_order_id=request.his_order_id,
        patient_id=request.patient_id,
        patient_name=request.patient_name,
        procedure_type=request.procedure_type,
        started_at=started_at,
        # Filled in below: the path depends on the generated id.
        storage_path="",
    )

    # Establishes procedure.id without committing, so the path can be built.
    session.add(procedure)
    session.flush()

    procedure.storage_path = _relative_storage_path(procedure, media_root)

    try:
        session.commit()
    except IntegrityError:
        # Another room committed the same his_order_id first. The unique
        # constraint is what makes this safe; re-read rather than guess.
        session.rollback()
        winner = session.scalar(
            select(Procedure).where(Procedure.his_order_id == request.his_order_id)
        )
        if winner is None:
            raise
        _ensure_dirs(winner, media_root)
        return ProcedureStartResult(winner, created=False)

    _ensure_dirs(procedure, media_root)
    return ProcedureStartResult(procedure, created=True)


def _relative_storage_path(procedure: Procedure, media_root: Path) -> str:
    from .storage import procedure_root

    absolute = procedure_root(
        media_root,
        mrn=procedure.patient_id,
        started_at=procedure.started_at,
        procedure_id=procedure.id,
        display_name=procedure.patient_name,
    )
    return absolute.relative_to(media_root).as_posix()


def _ensure_dirs(procedure: Procedure, media_root: Path) -> None:
    create_procedure_dirs(
        media_root,
        mrn=procedure.patient_id,
        started_at=procedure.started_at,
        procedure_id=procedure.id,
        display_name=procedure.patient_name,
    )


def channel_dirs_for(procedure: Procedure) -> list[ChannelDirs]:
    """The channel directories of a procedure, as relative paths."""
    return [
        ChannelDirs(
            channel=channel,
            label=channel.label,
            relative_path=f"{procedure.storage_path}/{channel.value}",
        )
        for channel in ALL_CHANNELS
    ]
