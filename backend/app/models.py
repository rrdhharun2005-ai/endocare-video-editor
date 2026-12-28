"""Database models for procedures, channel recordings, captures and cuts.

These live alongside the parent app's own tables (reports, users, audit_logs
in `server/database/schema.sql`) rather than replacing them. The link is
`Procedure.his_order_id`, which is the same HIS order id the parent app
stores in `reports.his_order_id` -- so neither side needs a foreign key into
the other's tables while the parent app is still being built.

Types are kept portable (no JSONB, no `gen_random_uuid()`) so the suite can
run on SQLite without a database server. Identifiers are generated in Python
for the same reason.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .channels import Channel
from .db import Base
from .types import UtcDateTime


def _new_id() -> str:
    return str(uuid.uuid4())


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Procedure(Base):
    """One endoscopy procedure: one HIS order, one report, four channels."""

    __tablename__ = "procedures"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)

    #: The HIS order id. Unique because the parent app has one report per
    #: order, so a second procedure row for the same order would make it
    #: ambiguous which media the report should cite.
    his_order_id: Mapped[str] = mapped_column(String(150), nullable=False, unique=True)

    #: Patient identifier (MRN) as HIS knows it. Not unique: a patient can
    #: come back for another procedure.
    patient_id: Mapped[str] = mapped_column(String(150), nullable=False)

    patient_name: Mapped[str | None] = mapped_column(String(200))
    procedure_type: Mapped[str | None] = mapped_column(String(255))

    started_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=_utc_now
    )
    ended_at: Mapped[datetime | None] = mapped_column(UtcDateTime)

    #: Path of the procedure directory, relative to the configured media root.
    #: Stored rather than recomputed so that moving the media root, or later
    #: changing the naming scheme, does not orphan existing recordings.
    storage_path: Mapped[str] = mapped_column(Text, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=_utc_now
    )

    recordings: Mapped[list[ChannelRecording]] = relationship(
        back_populates="procedure",
        cascade="all, delete-orphan",
    )
    captures: Mapped[list[Capture]] = relationship(
        back_populates="procedure",
        cascade="all, delete-orphan",
        order_by="Capture.sort_order",
    )

    __table_args__ = (
        Index("idx_procedures_patient", "patient_id"),
        Index("idx_procedures_started", "started_at"),
    )


class ChannelRecording(Base):
    """One video file recorded on one channel of one procedure.

    A channel can hold several recordings: a feed that is stopped and
    restarted mid-procedure produces one row each, rather than one row that
    pretends the gap did not happen.
    """

    __tablename__ = "channel_recordings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)

    procedure_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("procedures.id", ondelete="CASCADE"), nullable=False
    )

    channel: Mapped[str] = mapped_column(String(32), nullable=False)

    #: File name within the channel directory. A name, not a full path, so the
    #: media tree can be relocated without rewriting every row.
    file_name: Mapped[str] = mapped_column(Text, nullable=False)

    started_at: Mapped[datetime] = mapped_column(UtcDateTime, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(UtcDateTime)

    duration_seconds: Mapped[float | None] = mapped_column(Float)

    procedure: Mapped[Procedure] = relationship(back_populates="recordings")
    cuts: Mapped[list[CutSegment]] = relationship(
        back_populates="recording",
        cascade="all, delete-orphan",
        order_by="CutSegment.start_seconds",
    )

    __table_args__ = (
        CheckConstraint(
            "channel IN ('{}')".format("', '".join(c.value for c in Channel)),
            name="ck_channel_recordings_channel",
        ),
        # Two rows claiming the same file would mean two writers appending to
        # one file, which corrupts it.
        UniqueConstraint("procedure_id", "channel", "file_name",
                         name="uq_channel_recordings_file"),
        Index("idx_channel_recordings_procedure", "procedure_id"),
    )


class Capture(Base):
    """A still frame grabbed from a channel, for the report.

    The image is a file on disk; only its name is stored. The parent app
    currently inlines images as base64 inside a JSONB column, which does not
    survive a procedure's worth of captures being autosaved repeatedly.
    """

    __tablename__ = "captures"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)

    procedure_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("procedures.id", ondelete="CASCADE"), nullable=False
    )

    channel: Mapped[str] = mapped_column(String(32), nullable=False)
    file_name: Mapped[str] = mapped_column(Text, nullable=False)

    captured_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=_utc_now
    )

    #: Position within the recording, in seconds. Kept so a capture can be
    #: found again on the timeline after the fact.
    source_time_seconds: Mapped[float | None] = mapped_column(Float)

    caption: Mapped[str | None] = mapped_column(Text)

    #: Captures are taken freely during a procedure and chosen afterwards, so
    #: "taken" and "appears in the report" are separate facts.
    include_in_report: Mapped[bool] = mapped_column(
        Integer, nullable=False, default=0
    )

    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    procedure: Mapped[Procedure] = relationship(back_populates="captures")

    __table_args__ = (
        CheckConstraint(
            "channel IN ('{}')".format("', '".join(c.value for c in Channel)),
            name="ck_captures_channel",
        ),
        UniqueConstraint("procedure_id", "channel", "file_name",
                         name="uq_captures_file"),
        Index("idx_captures_procedure", "procedure_id"),
    )


class CutSegment(Base):
    """A time range on a recording: detected black, or a manual cut."""

    __tablename__ = "cut_segments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)

    recording_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("channel_recordings.id", ondelete="CASCADE"),
        nullable=False,
    )

    start_seconds: Mapped[float] = mapped_column(Float, nullable=False)
    end_seconds: Mapped[float] = mapped_column(Float, nullable=False)

    #: 'black' comes from ffmpeg's blackdetect, 'manual' from the editor.
    #: Kept apart so re-running detection can replace its own findings without
    #: discarding what a person marked by hand.
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="manual")

    label: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=_utc_now
    )

    recording: Mapped[ChannelRecording] = relationship(back_populates="cuts")

    __table_args__ = (
        CheckConstraint("end_seconds > start_seconds",
                        name="ck_cut_segments_ordered"),
        CheckConstraint("start_seconds >= 0", name="ck_cut_segments_non_negative"),
        CheckConstraint("kind IN ('black', 'manual')",
                        name="ck_cut_segments_kind"),
        Index("idx_cut_segments_recording", "recording_id"),
    )
