"""Recordings, captures and detected cuts for a procedure."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import Capture, ChannelRecording, CutSegment, Procedure
from ..schemas import (
    CaptureResponse,
    CutSegmentResponse,
    RecordingResponse,
    RegisterCaptureRequest,
    RegisterRecordingRequest,
    ReplaceCutsRequest,
    UpdateCaptureRequest,
)

router = APIRouter(prefix="/api", tags=["media"])


def _get_procedure(session: Session, procedure_id: str) -> Procedure:
    procedure = session.get(Procedure, procedure_id)
    if procedure is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No procedure {procedure_id}",
        )
    return procedure


def _get_recording(session: Session, recording_id: str) -> ChannelRecording:
    recording = session.get(ChannelRecording, recording_id)
    if recording is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No recording {recording_id}",
        )
    return recording


@router.post(
    "/procedures/{procedure_id}/recordings", response_model=RecordingResponse
)
def post_recording(
    procedure_id: str,
    request: RegisterRecordingRequest,
    session: Session = Depends(get_session),
) -> RecordingResponse:
    """Register a recording, or update the one already registered.

    Idempotent on (procedure, channel, file name) so that a recorder which
    reports progress repeatedly -- or is restarted -- does not create a second
    row for one file. The end time and duration are only ever filled in, which
    is what happens when a recording finishes.
    """
    procedure = _get_procedure(session, procedure_id)

    existing = session.scalar(
        select(ChannelRecording).where(
            ChannelRecording.procedure_id == procedure.id,
            ChannelRecording.channel == request.channel.value,
            ChannelRecording.file_name == request.file_name,
        )
    )

    if existing is not None:
        if request.ended_at is not None:
            existing.ended_at = request.ended_at
        if request.duration_seconds is not None:
            existing.duration_seconds = request.duration_seconds
        session.commit()
        return RecordingResponse.model_validate(existing)

    recording = ChannelRecording(
        procedure_id=procedure.id,
        channel=request.channel.value,
        file_name=request.file_name,
        started_at=request.started_at,
        ended_at=request.ended_at,
        duration_seconds=request.duration_seconds,
    )
    session.add(recording)
    session.commit()

    return RecordingResponse.model_validate(recording)


@router.get(
    "/procedures/{procedure_id}/recordings",
    response_model=list[RecordingResponse],
)
def list_recordings(
    procedure_id: str,
    session: Session = Depends(get_session),
) -> list[RecordingResponse]:
    procedure = _get_procedure(session, procedure_id)

    rows = session.scalars(
        select(ChannelRecording)
        .where(ChannelRecording.procedure_id == procedure.id)
        .order_by(ChannelRecording.started_at)
    ).all()

    return [RecordingResponse.model_validate(r) for r in rows]


@router.post(
    "/procedures/{procedure_id}/captures", response_model=CaptureResponse
)
def post_capture(
    procedure_id: str,
    request: RegisterCaptureRequest,
    session: Session = Depends(get_session),
) -> CaptureResponse:
    """Register a still already written into the channel directory.

    The image stays a file on disk; only its name is recorded. Capturing the
    same file name twice returns the existing row rather than failing, because
    a duplicate capture is a harmless double-press, not an error worth
    interrupting a procedure for.
    """
    procedure = _get_procedure(session, procedure_id)

    existing = session.scalar(
        select(Capture).where(
            Capture.procedure_id == procedure.id,
            Capture.channel == request.channel.value,
            Capture.file_name == request.file_name,
        )
    )
    if existing is not None:
        return CaptureResponse.model_validate(existing)

    # Appended in capture order; the clinician reorders them while reporting.
    next_order = len(procedure.captures)

    capture = Capture(
        procedure_id=procedure.id,
        channel=request.channel.value,
        file_name=request.file_name,
        source_time_seconds=request.source_time_seconds,
        caption=request.caption,
        include_in_report=bool(request.include_in_report),
        sort_order=next_order,
    )
    session.add(capture)
    session.commit()

    return CaptureResponse.model_validate(capture)


@router.get(
    "/procedures/{procedure_id}/captures", response_model=list[CaptureResponse]
)
def list_captures(
    procedure_id: str,
    session: Session = Depends(get_session),
) -> list[CaptureResponse]:
    procedure = _get_procedure(session, procedure_id)

    rows = session.scalars(
        select(Capture)
        .where(Capture.procedure_id == procedure.id)
        .order_by(Capture.sort_order, Capture.captured_at)
    ).all()

    return [CaptureResponse.model_validate(r) for r in rows]


@router.patch("/captures/{capture_id}", response_model=CaptureResponse)
def patch_capture(
    capture_id: str,
    request: UpdateCaptureRequest,
    session: Session = Depends(get_session),
) -> CaptureResponse:
    """Edit a capture's caption, report inclusion or order.

    Only fields present in the body are changed, so a client that knows about
    captions does not clear a field it never sent.
    """
    capture = session.get(Capture, capture_id)
    if capture is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No capture {capture_id}",
        )

    fields = request.model_dump(exclude_unset=True)
    if "caption" in fields:
        capture.caption = fields["caption"]
    if "include_in_report" in fields:
        capture.include_in_report = bool(fields["include_in_report"])
    if "sort_order" in fields:
        capture.sort_order = fields["sort_order"]

    session.commit()

    return CaptureResponse.model_validate(capture)


@router.put(
    "/recordings/{recording_id}/cuts", response_model=list[CutSegmentResponse]
)
def put_cuts(
    recording_id: str,
    request: ReplaceCutsRequest,
    session: Session = Depends(get_session),
) -> list[CutSegmentResponse]:
    """Replace the cuts of one kind on a recording.

    Black detection can be re-run with different thresholds any number of
    times; each run replaces the previous run's findings and leaves manual
    cuts untouched. The reverse holds too, so an editor saving manual cuts
    never discards detection results.
    """
    recording = _get_recording(session, recording_id)

    for segment in request.segments:
        if segment.end_seconds <= segment.start_seconds:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Segment {segment.start_seconds}-{segment.end_seconds} "
                    "ends at or before it starts"
                ),
            )

    session.execute(
        delete(CutSegment).where(
            CutSegment.recording_id == recording.id,
            CutSegment.kind == request.kind,
        )
    )

    for segment in request.segments:
        session.add(
            CutSegment(
                recording_id=recording.id,
                start_seconds=segment.start_seconds,
                end_seconds=segment.end_seconds,
                kind=request.kind,
                label=segment.label,
            )
        )

    session.commit()

    rows = session.scalars(
        select(CutSegment)
        .where(CutSegment.recording_id == recording.id)
        .order_by(CutSegment.start_seconds)
    ).all()

    return [CutSegmentResponse.model_validate(r) for r in rows]


@router.get(
    "/recordings/{recording_id}/cuts", response_model=list[CutSegmentResponse]
)
def list_cuts(
    recording_id: str,
    session: Session = Depends(get_session),
) -> list[CutSegmentResponse]:
    recording = _get_recording(session, recording_id)

    rows = session.scalars(
        select(CutSegment)
        .where(CutSegment.recording_id == recording.id)
        .order_by(CutSegment.start_seconds)
    ).all()

    return [CutSegmentResponse.model_validate(r) for r in rows]
