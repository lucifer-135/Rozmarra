"""The health check and configuration endpoints."""

from __future__ import annotations

from fastapi import APIRouter

from rozmarra import __version__
from rozmarra.api.schemas import ConfigResponse, HealthResponse
from rozmarra.config import release_mode

router = APIRouter(tags=["Service"])


@router.get("/health", response_model=HealthResponse, summary="Check that the service is running")
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="Rozmarra API",
        version=__version__,
        message="The Rozmarra service is running.",
    )


@router.get("/config", response_model=ConfigResponse, summary="The active release mode")
def config() -> ConfigResponse:
    return ConfigResponse(mode=release_mode(), version=__version__)
