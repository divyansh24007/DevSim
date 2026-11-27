"""Vercel serverless ASGI entrypoint for the DevSim FastAPI backend."""

from src.backend.main import app

__all__ = ["app"]
