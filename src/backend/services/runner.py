"""Test runner service dispatching snapshot checks cleanly without in-process code execution."""

import time
from sqlalchemy.orm import Session

from src.backend.db.models import TestRun, Ticket, WorkspaceSnapshot
from src.backend.services.checker import CHECKER_VERSION, run_bug_101_static_checks


def execute_snapshot_run(db: Session, user_id: str, ticket: Ticket, snapshot: WorkspaceSnapshot) -> TestRun:
    """Evaluate a saved snapshot deterministically and persist an immutable TestRun receipt."""
    t0 = time.perf_counter()
    if ticket.code == "BUG-101":
        result = run_bug_101_static_checks(snapshot.files_json, ticket.seed_files_json)
    else:
        result = {
            "status": "failed",
            "error_message": "Preview scenario runner awaiting Phase 2 container runtime.",
            "checks": [],
            "passed_count": 0,
            "failed_count": 1,
        }
    elapsed_ms = max(1, int((time.perf_counter() - t0) * 1000))

    run = TestRun(
        user_id=user_id,
        ticket_id=ticket.id,
        snapshot_id=snapshot.id,
        snapshot_hash=snapshot.content_hash,
        runner_kind="static_ast",
        checker_version=CHECKER_VERSION,
        status=result["status"],
        passed_count=result["passed_count"],
        failed_count=result["failed_count"],
        duration_ms=elapsed_ms,
        error_message=result["error_message"],
        checks_json=result["checks"],
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run
