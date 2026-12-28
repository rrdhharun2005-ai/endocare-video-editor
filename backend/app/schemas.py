"""Request and response bodies for the API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from .channels import Channel


class StartProcedureRequest(BaseModel):
    """Sent by the editor when it is launched for a procedure.

    `his_order_id` and `patient_id` come from the parent app's report, by way
    of the `endocare-editor://` launch URL.
    """

    his_order_id: str = Field(min_length=1, max_length=150)
    patient_id: str = Field(min_length=1, max_length=150)
    patient_name: str | None = Field(default=None, max_length=200)
    procedure_type: str | None = Field(default=None, max_length=255)

    #: Supplied only by tests and by recovery tooling. Normally the server
    #: stamps the start time, so that two rooms cannot disagree about it.
    #: Must carry a timezone: a naive time makes directory and listing order
    #: depend on whichever machine recorded it.
    started_at: AwareDatetime | None = None


class ChannelDirs(BaseModel):
    channel: Channel
    label: str
    #: Path relative to the media root. The editor joins it with the root it
    #: was configured with, so an absolute server path is never trusted.
    relative_path: str


class ProcedureResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    his_order_id: str
    patient_id: str
    patient_name: str | None
    procedure_type: str | None
    started_at: datetime
    ended_at: datetime | None
    storage_path: str

    #: True when this call created the procedure, false when it already
    #: existed. Lets the editor tell "new procedure" from "reopened".
    created: bool = True

    channels: list[ChannelDirs] = []


class RegisterRecordingRequest(BaseModel):
    """Register a video file that has been (or is being) recorded."""

    channel: Channel
    #: Name within the channel directory, not a path: the media tree has to be
    #: relocatable without rewriting rows.
    file_name: str = Field(min_length=1, max_length=255)
    #: Timezone required, for the same reason as StartProcedureRequest.
    started_at: AwareDatetime
    ended_at: AwareDatetime | None = None
    duration_seconds: float | None = Field(default=None, ge=0)


class RecordingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    procedure_id: str
    channel: Channel
    file_name: str
    started_at: datetime
    ended_at: datetime | None
    duration_seconds: float | None


class RegisterCaptureRequest(BaseModel):
    """Register a still frame already written to the channel directory."""

    channel: Channel
    file_name: str = Field(min_length=1, max_length=255)
    source_time_seconds: float | None = Field(default=None, ge=0)
    caption: str | None = None
    include_in_report: bool = False


class UpdateCaptureRequest(BaseModel):
    """Change the parts of a capture a clinician edits while reporting."""

    caption: str | None = None
    include_in_report: bool | None = None
    sort_order: int | None = Field(default=None, ge=0)


class CaptureResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    procedure_id: str
    channel: Channel
    file_name: str
    captured_at: datetime
    source_time_seconds: float | None
    caption: str | None
    include_in_report: bool
    sort_order: int


class CutSegmentInput(BaseModel):
    start_seconds: float = Field(ge=0)
    end_seconds: float = Field(gt=0)
    label: str | None = None


class ReplaceCutsRequest(BaseModel):
    """Store the result of one detection run over a recording.

    Replaces only the cuts of the given kind. Re-running black detection must
    not discard what a clinician marked by hand, and vice versa.
    """

    kind: Literal["black", "manual"]
    segments: list[CutSegmentInput]


class CutSegmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    recording_id: str
    start_seconds: float
    end_seconds: float
    kind: str
    label: str | None
