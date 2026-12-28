"""Procedure endpoints."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..db import get_session
from ..models import Procedure
from ..schemas import ProcedureResponse, StartProcedureRequest
from ..service import channel_dirs_for, start_procedure
from ..storage import UnsafePathError

router = APIRouter(prefix="/api/procedures", tags=["procedures"])


def _media_root(settings: Settings = Depends(get_settings)) -> Path:
    return settings.media_root


def _to_response(procedure: Procedure, *, created: bool) -> ProcedureResponse:
    response = ProcedureResponse.model_validate(procedure)
    response.created = created
    response.channels = channel_dirs_for(procedure)
    return response


@router.post("", response_model=ProcedureResponse)
def post_procedure(
    request: StartProcedureRequest,
    session: Session = Depends(get_session),
    media_root: Path = Depends(_media_root),
) -> ProcedureResponse:
    """Start or re-open a procedure, creating its channel directories.

    Returns 200 in both cases rather than 201, because the editor calls this
    every time it is launched for a patient and should not have to treat
    "already started" as a different outcome.
    """
    try:
        result = start_procedure(session, request, media_root=media_root)
    except UnsafePathError as err:
        # The identifiers came from HIS by way of a URL; if no usable
        # directory name can be built from them, say so rather than writing
        # media somewhere unexpected.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(err)
        ) from err

    return _to_response(result.procedure, created=result.created)


@router.get("/by-order", response_model=ProcedureResponse)
def get_procedure_by_order(
    his_order_id: str = Query(min_length=1, max_length=150),
    session: Session = Depends(get_session),
) -> ProcedureResponse:
    """Look a procedure up by its HIS order id, the parent app's key.

    The order id is a query parameter, not a path segment: real HIS ids look
    like `ORD/2026/001`, and a percent-encoded slash in a path is decoded
    before routing, so the route would simply stop matching.
    """
    procedure = session.scalar(
        select(Procedure).where(Procedure.his_order_id == his_order_id)
    )
    if procedure is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No procedure for order {his_order_id}",
        )

    return _to_response(procedure, created=False)
