"""FastAPI entrypoint configuring database startup seed, CORS, static UI, and /api/v1 routers."""

from contextlib import asynccontextmanager
import os
from pathlib import Path
from uuid import uuid4
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from src.backend.api.v1 import api_router
from src.backend.core.config import get_settings
from src.backend.db.models import Base
from src.backend.db.seed import seed_database
from src.backend.db.session import SessionLocal, engine

_TWO26_DIR = Path(__file__).resolve().parents[1] / "two26"


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Ensure tables exist and DevSim practice seed fixtures are populated at startup."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    """Build and configure the DevSim FastAPI application."""
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="DevSim Code Lab IDE, Engineering Problem Sets, 7 AI Engineering Mentors, Viva & Readiness API",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_origin_regex=r"https://.*\.vercel\.app",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or uuid4().hex[:12]
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.get("/healthz", tags=["health"])
    @app.get("/api/v1/healthz", tags=["health"])
    def healthcheck() -> dict:
        return {"status": "ok", "service": "devsim-api", "env": settings.env, "vercel": bool(os.environ.get("VERCEL"))}

    @app.get("/api/v1/readyz", tags=["health"])
    def readiness_check() -> dict:
        db = SessionLocal()
        try:
            db.execute(text("SELECT 1"))
            return {"status": "ready", "database": "connected"}
        finally:
            db.close()

    app.include_router(api_router)
    if _TWO26_DIR.is_dir():
        app.mount("/two26", StaticFiles(directory=str(_TWO26_DIR)), name="two26-static")

        @app.get("/", include_in_schema=False)
        def serve_spa_index() -> FileResponse:
            """Serve the unified DevSim frontend at the backend origin."""
            return FileResponse(str(_TWO26_DIR / "index.html"))

    return app


app = create_app()
