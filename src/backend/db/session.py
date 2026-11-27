"""SQLAlchemy engine and session management supporting SQLite and PostgreSQL."""

from collections.abc import Generator
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from src.backend.core.config import get_settings


class Base(DeclarativeBase):
    """Declarative base for DevSim ORM models."""


def make_engine(database_url: str):
    """Create a SQLAlchemy engine configured for SQLite or PostgreSQL."""
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    eng = create_engine(database_url, future=True, pool_pre_ping=True, connect_args=connect_args)
    if is_sqlite:
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragma(dbapi_conn, _record):
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()
    return eng


_settings = get_settings()
engine = make_engine(_settings.database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session and close on exit."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
