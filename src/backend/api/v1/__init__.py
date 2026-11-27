"""Version 1 API router aggregation."""

from fastapi import APIRouter

from src.backend.api.v1 import auth, ecosystem, prs, sprint, sysdesign

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(sprint.router)
api_router.include_router(prs.router)
api_router.include_router(ecosystem.router)
api_router.include_router(sysdesign.router)
