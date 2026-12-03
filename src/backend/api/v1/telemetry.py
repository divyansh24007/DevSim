"""First-party analytics, error tracking, and database backup endpoints."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import get_current_user, get_optional_user, require_roles
from src.backend.db.models import AnalyticsEvent, ErrorEvent, PullRequest, User, WorkspaceProject, WorkspaceSnapshot
from src.backend.db.session import get_db

router = APIRouter(tags=["telemetry & backups"])


class AnalyticsEventIn(BaseModel):
    event_name: str = Field(min_length=2, max_length=80)
    path: str = Field(default="/", max_length=200)
    meta: dict = Field(default_factory=dict)


class ErrorEventIn(BaseModel):
    source: str = Field(default="frontend", max_length=24)
    message: str = Field(min_length=1, max_length=500)
    stack: str = Field(default="", max_length=4000)
    path: str = Field(default="/", max_length=200)


@router.post("/telemetry/events", status_code=201)
def record_analytics_event(
    payload: AnalyticsEventIn,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict:
    enforce_rate_limit(f"telemetry:{user.id if user else 'anon'}")
    ev = AnalyticsEvent(
        user_id=user.id if user else None,
        event_name=payload.event_name.strip(),
        path=payload.path[:200],
        meta_json=payload.meta,
    )
    db.add(ev)
    db.commit()
    return {"recorded": True, "id": ev.id}


@router.post("/telemetry/errors", status_code=201)
def record_error_event(
    payload: ErrorEventIn,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict:
    enforce_rate_limit(f"errlog:{user.id if user else 'anon'}")
    ev = ErrorEvent(
        user_id=user.id if user else None,
        source=payload.source[:24],
        message=payload.message[:500],
        stack=payload.stack[:4000],
        path=payload.path[:200],
    )
    db.add(ev)
    db.commit()
    return {"recorded": True, "id": ev.id}


@router.get("/telemetry/summary")
def telemetry_summary(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    events_count = db.scalar(select(func.count(AnalyticsEvent.id))) or 0
    errors_count = db.scalar(select(func.count(ErrorEvent.id))) or 0
    recent = db.scalars(select(AnalyticsEvent).order_by(desc(AnalyticsEvent.created_at)).limit(10)).all()
    return {
        "events_total": events_count,
        "errors_total": errors_count,
        "recent_events": [{"event": e.event_name, "path": e.path, "at": e.created_at.isoformat()} for e in recent],
    }


@router.get("/admin/backup")
def export_database_backup(
    _: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Export structured JSON database backup for scheduled off-site archival."""
    users = db.scalars(select(User)).all()
    projects = db.scalars(select(WorkspaceProject)).all()
    snapshots = db.scalars(select(WorkspaceSnapshot)).all()
    prs = db.scalars(select(PullRequest)).all()
    return {
        "backup_version": "1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "counts": {
            "users": len(users),
            "projects": len(projects),
            "snapshots": len(snapshots),
            "pull_requests": len(prs),
        },
        "users": [{"id": u.id, "email": u.email, "role": u.role, "track": u.selected_track} for u in users],
        "projects": [{"id": p.id, "user_id": p.user_id, "name": p.name, "branch": p.active_branch} for p in projects],
    }
