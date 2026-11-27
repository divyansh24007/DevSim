"""SQLAlchemy engine and session management supporting SQLite and PostgreSQL."""

from collections.abc import Generator
from threading import Lock
from sqlalchemy import create_engine, event, inspect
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
_init_lock = Lock()


def ensure_db_ready() -> None:
    """Create tables and seed DevSim practice fixtures idempotently for serverless cold starts."""
    if inspect(engine).has_table("organizations"):
        return
    with _init_lock:
        if inspect(engine).has_table("organizations"):
            return
        from src.backend.db.seed import seed_database

        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        try:
            seed_database(db)
        finally:
            db.close()


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session and close on exit."""
    ensure_db_ready()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
