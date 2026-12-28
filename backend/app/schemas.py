"""Request and response bodies for the API."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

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
    started_at: datetime | None = None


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
