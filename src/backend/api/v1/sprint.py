"""Sprint board, ticket lifecycle, immutable snapshots, and test-run execution routes."""

import json
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import get_current_user
from src.backend.db.models import (
    Organization,
    PullRequest,
    SkillMetric,
    Sprint,
    Team,
    TestRun,
    Ticket,
    TicketProgress,
    User,
    WorkspaceSnapshot,
)
from src.backend.db.session import get_db
from src.backend.schemas.workspace import (
    CheckItemOut,
    SnapshotCreateRequest,
    SnapshotOut,
    SprintCurrentResponse,
    TestRunOut,
    TicketOut,
)
from src.backend.services.checker import compute_content_hash, validate_snapshot_updates
from src.backend.services.runner import execute_snapshot_run
from src.backend.services.scoring import recompute_readiness_score

router = APIRouter(tags=["sprints & simulation lab"])


def _get_ticket_or_404(db: Session, code: str) -> Ticket:
    ticket = db.scalar(select(Ticket).where(Ticket.code == code.upper()))
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{code}' not found")
    return ticket


def _get_or_init_progress(db: Session, user_id: str, ticket: Ticket) -> TicketProgress:
    prog = db.scalar(select(TicketProgress).where(TicketProgress.user_id == user_id, TicketProgress.ticket_id == ticket.id))
    if not prog:
        prog = TicketProgress(user_id=user_id, ticket_id=ticket.id, status=ticket.default_status)
        db.add(prog)
        db.flush()
    return prog


def _latest_snapshot(db: Session, user_id: str, ticket_id: str) -> WorkspaceSnapshot | None:
    return db.scalar(
        select(WorkspaceSnapshot)
        .where(WorkspaceSnapshot.user_id == user_id, WorkspaceSnapshot.ticket_id == ticket_id)
        .order_by(desc(WorkspaceSnapshot.version))
    )


def _to_run_out(run: TestRun, ticket_code: str, latest_hash: str) -> TestRunOut:
    return TestRunOut(
        id=run.id,
        ticket_code=ticket_code,
        snapshot_id=run.snapshot_id,
        snapshot_hash=run.snapshot_hash,
        runner_kind=run.runner_kind,
        checker_version=run.checker_version,
        status=run.status,
        passed_count=run.passed_count,
        failed_count=run.failed_count,
        duration_ms=run.duration_ms,
        error_message=run.error_message,
        checks=[CheckItemOut(**c) for c in (run.checks_json or [])],
        is_stale=(run.snapshot_hash != latest_hash),
    )


@router.get("/sprints/current", response_model=SprintCurrentResponse)
def get_current_sprint(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> SprintCurrentResponse:
    """Return active NovaCart Engineering Sprint 14 board and user ticket states."""
    org = db.scalar(select(Organization).where(Organization.name == "NovaCart Engineering"))
    team = db.scalar(select(Team).where(Team.organization_id == org.id)) if org else None
    sprint = db.scalar(select(Sprint).where(Sprint.status == "active"))
    if not org or not sprint:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active sprint not seeded")

    tickets = db.scalars(select(Ticket).where(Ticket.sprint_id == sprint.id).order_by(Ticket.priority, Ticket.code)).all()
    out: list[TicketOut] = []
    for t in tickets:
        prog = _get_or_init_progress(db, user.id, t)
        out.append(
            TicketOut(
                code=t.code,
                title=t.title,
                description=t.description,
                service_name=t.service_name,
                priority=t.priority,
                story_points=t.story_points,
                status=prog.status,
                supported=t.supported,
                acceptance_criteria=t.acceptance_criteria_json,
                editable_paths=t.editable_paths_json,
                readonly_paths=t.readonly_paths_json,
                target_dimensions=t.target_dimensions_json,
                viva_prompts=t.viva_prompts_json,
            )
        )
    db.commit()
    return SprintCurrentResponse(
        organization=org.name,
        team=team.name if team else "Platform Engineering",
        sprint_number=sprint.sprint_number,
        sprint_title=sprint.title,
        sprint_goal=sprint.goal,
        selected_track=user.selected_track,
        tickets=out,
    )


@router.post("/tickets/{code}/start")
def start_ticket(code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Move a supported ticket into investigating and initialize snapshot v1 + seed check run."""
    ticket = _get_ticket_or_404(db, code)
    if not ticket.supported:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"{ticket.code} is a read-only preview scenario.")
    prog = _get_or_init_progress(db, user.id, ticket)
    if prog.status == "ready":
        prog.status = "investigating"
        prog.updated_at = datetime.now(timezone.utc)

    snap = _latest_snapshot(db, user.id, ticket.id)
    if not snap:
        files = dict(ticket.seed_files_json)
        snap = WorkspaceSnapshot(
            user_id=user.id,
            ticket_id=ticket.id,
            version=1,
            files_json=files,
            content_hash=compute_content_hash(files),
        )
        db.add(snap)
        db.flush()
    db.commit()
    db.refresh(snap)

    run = db.scalar(
        select(TestRun).where(TestRun.user_id == user.id, TestRun.ticket_id == ticket.id).order_by(desc(TestRun.created_at))
    )
    if not run:
        run = execute_snapshot_run(db, user.id, ticket, snap)

    return {
        "ticket_code": ticket.code,
        "status": prog.status,
        "snapshot": SnapshotOut(
            id=snap.id,
            ticket_code=ticket.code,
            version=snap.version,
            content_hash=snap.content_hash,
            files=snap.files_json,
            created_at=snap.created_at,
        ).model_dump(),
        "latest_run": _to_run_out(run, ticket.code, snap.content_hash).model_dump(),
    }


@router.post("/tickets/{code}/snapshots", response_model=SnapshotOut, status_code=status.HTTP_201_CREATED)
def save_snapshot(
    code: str,
    payload: SnapshotCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SnapshotOut:
    """Validate path permissions and save a new immutable versioned workspace snapshot."""
    ticket = _get_ticket_or_404(db, code)
    if not ticket.supported:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"{ticket.code} is read-only")

    prev = _latest_snapshot(db, user.id, ticket.id)
    baseline = prev.files_json if prev else ticket.seed_files_json
    merged = validate_snapshot_updates(payload.files, ticket.editable_paths_json, ticket.readonly_paths_json, baseline)
    content_hash = compute_content_hash(merged)
    if prev and prev.content_hash == content_hash:
        return SnapshotOut(
            id=prev.id, ticket_code=ticket.code, version=prev.version, content_hash=prev.content_hash, files=prev.files_json, created_at=prev.created_at
        )

    snap = WorkspaceSnapshot(
        user_id=user.id,
        ticket_id=ticket.id,
        version=(prev.version + 1) if prev else 1,
        files_json=merged,
        content_hash=content_hash,
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)
    return SnapshotOut(
        id=snap.id, ticket_code=ticket.code, version=snap.version, content_hash=snap.content_hash, files=snap.files_json, created_at=snap.created_at
    )


@router.post("/snapshots/{snapshot_id}/runs", response_model=TestRunOut, status_code=status.HTTP_201_CREATED)
def trigger_run(
    snapshot_id: str,
    user: User = Depends(enforce_rate_limit("runs")),
    db: Session = Depends(get_db),
) -> TestRunOut:
    """Execute deterministic test & static analysis checks against an immutable snapshot."""
    snap = db.get(WorkspaceSnapshot, snapshot_id)
    if not snap or snap.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Snapshot not found")
    ticket = db.get(Ticket, snap.ticket_id)
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")

    run = execute_snapshot_run(db, user.id, ticket, snap)
    latest = _latest_snapshot(db, user.id, ticket.id)
    return _to_run_out(run, ticket.code, latest.content_hash if latest else snap.content_hash)


@router.get("/runs/{run_id}", response_model=TestRunOut)
def get_run(run_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> TestRunOut:
    """Fetch a test run along with dynamic stale detection against the newest workspace snapshot."""
    run = db.get(TestRun, run_id)
    if not run or run.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test run not found")
    ticket = db.get(Ticket, run.ticket_id)
    latest = _latest_snapshot(db, user.id, run.ticket_id)
    return _to_run_out(run, ticket.code if ticket else "BUG-101", latest.content_hash if latest else run.snapshot_hash)


@router.get("/runs/{run_id}/stream")
def stream_run_logs(run_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> StreamingResponse:
    """Stream test check events in SSE format for real-time terminal output."""
    run = db.get(TestRun, run_id)
    if not run or run.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test run not found")

    def _events():
        for chk in run.checks_json or []:
            yield f"data: {json.dumps(chk)}\n\n"
        yield f"event: done\ndata: {json.dumps({'status': run.status, 'passed': run.passed_count, 'failed': run.failed_count})}\n\n"

    return StreamingResponse(_events(), media_type="text/event-stream")


@router.post("/tickets/{code}/reset")
def reset_ticket_workspace(code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Reset learner snapshots, runs, PRs, and metrics for a ticket back to seed state."""
    ticket = _get_ticket_or_404(db, code)
    for model in (PullRequest, TestRun, WorkspaceSnapshot, SkillMetric):
        rows = db.scalars(select(model).where(model.user_id == user.id, model.ticket_id == ticket.id)).all()
        for row in rows:
            db.delete(row)
    prog = _get_or_init_progress(db, user.id, ticket)
    prog.status = ticket.default_status
    prog.updated_at = datetime.now(timezone.utc)
    db.flush()
    recompute_readiness_score(db, user.id)
    db.commit()
    return {"reset": True, "ticket_code": ticket.code, "status": prog.status}
