"""Pull request lifecycle (stale-snapshot guard, idempotency, automated reviews) & Viva challenge."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from src.backend.core.security import get_current_user
from src.backend.db.session import get_db
from src.backend.db.models import (
    AuditLog,
    CodeReview,
    PullRequest,
    TestRun,
    Ticket,
    TicketProgress,
    User,
    WorkspaceSnapshot,
)
from src.backend.schemas.workspace import CodeReviewOut, PrDetailOut, PrSubmitRequest, VivaSubmitOut, VivaSubmitRequest
from src.backend.services.checker import compute_unified_diff
from src.backend.services.orchestrator import generate_automated_pr_reviews
from src.backend.services.scoring import evaluate_and_record_viva, record_pr_skill_evidence

router = APIRouter(tags=["pull requests & viva"])


def _serialize_pr(db: Session, pr: PullRequest, ticket_code: str) -> PrDetailOut:
    reviews = db.scalars(select(CodeReview).where(CodeReview.pull_request_id == pr.id)).all()
    return PrDetailOut(
        id=pr.id,
        pr_code=pr.pr_code,
        ticket_code=ticket_code,
        snapshot_id=pr.snapshot_id,
        run_id=pr.run_id,
        title=pr.title,
        summary=pr.summary,
        reflection=pr.reflection,
        diff_patch=pr.diff_patch,
        check_state=pr.check_state,
        status=pr.status,
        reviews=[
            CodeReviewOut(
                id=r.id,
                author_role=r.author_role,
                file_path=r.file_path,
                line_number=r.line_number,
                severity=r.severity,
                body=r.body,
                resolved=r.resolved,
            )
            for r in reviews
        ],
    )


@router.post("/tickets/{code}/prs", response_model=PrDetailOut, status_code=status.HTTP_201_CREATED)
def submit_pull_request(
    code: str,
    payload: PrSubmitRequest,
    idempotency_key: str = Header(..., alias="Idempotency-Key", min_length=4, max_length=80),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PrDetailOut:
    """Create an idempotent Pull Request gated on non-stale snapshot checks and trigger AI reviews."""
    ticket = db.scalar(select(Ticket).where(Ticket.code == code.upper()))
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")

    existing_idem = db.scalar(
        select(PullRequest).where(PullRequest.user_id == user.id, PullRequest.idempotency_key == idempotency_key)
    )
    if existing_idem:
        return _serialize_pr(db, existing_idem, ticket.code)

    existing_for_ticket = db.scalar(
        select(PullRequest).where(PullRequest.user_id == user.id, PullRequest.ticket_id == ticket.id)
    )
    if existing_for_ticket:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Pull request {existing_for_ticket.pr_code} already exists for {ticket.code}.",
        )

    latest_snap = db.scalar(
        select(WorkspaceSnapshot)
        .where(WorkspaceSnapshot.user_id == user.id, WorkspaceSnapshot.ticket_id == ticket.id)
        .order_by(desc(WorkspaceSnapshot.version))
    )
    snap = db.get(WorkspaceSnapshot, payload.snapshot_id)
    run = db.get(TestRun, payload.run_id)
    if not snap or snap.user_id != user.id or snap.ticket_id != ticket.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Snapshot not found for ticket")
    if not run or run.user_id != user.id or run.ticket_id != ticket.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test run not found for ticket")

    if not latest_snap or snap.id != latest_snap.id or run.snapshot_hash != latest_snap.content_hash or run.status == "error":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Stale or errored test run: re-run checks against the latest workspace snapshot before PR submission.",
        )

    diff_patch = compute_unified_diff(ticket.seed_files_json, snap.files_json)
    num = ticket.code.split("-")[-1]
    pr = PullRequest(
        pr_code=f"PR-{num}",
        user_id=user.id,
        ticket_id=ticket.id,
        snapshot_id=snap.id,
        run_id=run.id,
        title=payload.title.strip(),
        summary=payload.summary.strip(),
        reflection=payload.reflection.strip(),
        diff_patch=diff_patch,
        check_state="Checks passed" if run.status == "passed" else "Checks failing",
        status="submitted",
        idempotency_key=idempotency_key,
    )
    db.add(pr)
    db.flush()

    for finding in generate_automated_pr_reviews(ticket, snap, run):
        db.add(
            CodeReview(
                pull_request_id=pr.id,
                author_role=finding["author_role"],
                file_path=finding.get("file_path", "src/services/pagination.ts"),
                line_number=finding.get("line_number", 1),
                severity=finding.get("severity", "suggestion"),
                body=finding.get("body", ""),
            )
        )

    prog = db.scalar(select(TicketProgress).where(TicketProgress.user_id == user.id, TicketProgress.ticket_id == ticket.id))
    if not prog:
        prog = TicketProgress(user_id=user.id, ticket_id=ticket.id, status="review")
        db.add(prog)
    else:
        prog.status = "review"
        prog.updated_at = datetime.now(timezone.utc)

    record_pr_skill_evidence(db, user.id, pr, run)
    db.add(AuditLog(actor_id=user.id, action="pr_submitted", resource_type="pull_request", resource_id=pr.pr_code))
    db.commit()
    db.refresh(pr)
    return _serialize_pr(db, pr, ticket.code)


@router.get("/prs/{pr_code}", response_model=PrDetailOut)
def get_pull_request(pr_code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> PrDetailOut:
    """Retrieve a Pull Request along with AI senior engineering & security review comments."""
    pr = db.scalar(select(PullRequest).where(PullRequest.user_id == user.id, PullRequest.pr_code == pr_code.upper()))
    if not pr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pull request not found")
    ticket = db.get(Ticket, pr.ticket_id)
    return _serialize_pr(db, pr, ticket.code if ticket else "BUG-101")


@router.post("/prs/{pr_code}/reviews/{review_id}/resolve", response_model=CodeReviewOut)
def resolve_review_comment(
    pr_code: str,
    review_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CodeReviewOut:
    """Mark an automated or mentor review finding as resolved."""
    pr = db.scalar(select(PullRequest).where(PullRequest.user_id == user.id, PullRequest.pr_code == pr_code.upper()))
    if not pr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pull request not found")
    rev = db.get(CodeReview, review_id)
    if not rev or rev.pull_request_id != pr.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review comment not found")
    rev.resolved = True
    db.commit()
    db.refresh(rev)
    return CodeReviewOut(
        id=rev.id,
        author_role=rev.author_role,
        file_path=rev.file_path,
        line_number=rev.line_number,
        severity=rev.severity,
        body=rev.body,
        resolved=rev.resolved,
    )


@router.post("/prs/{pr_code}/viva/submit", response_model=VivaSubmitOut)
def submit_viva(
    pr_code: str,
    payload: VivaSubmitRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VivaSubmitOut:
    """Evaluate post-submission Viva defense prompts and advance PR/ticket on passing comprehension."""
    pr = db.scalar(select(PullRequest).where(PullRequest.user_id == user.id, PullRequest.pr_code == pr_code.upper()))
    if not pr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pull request not found")

    responses = [r.model_dump() for r in payload.responses]
    comp_status, feedback = evaluate_and_record_viva(db, user.id, pr, responses)
    run = db.get(TestRun, pr.run_id)
    prog = db.scalar(select(TicketProgress).where(TicketProgress.user_id == user.id, TicketProgress.ticket_id == pr.ticket_id))

    ticket_status = prog.status if prog else "review"
    if comp_status == "verified" and run and run.status == "passed":
        pr.status = "approved"
        if prog:
            prog.status = "shipped"
            prog.updated_at = datetime.now(timezone.utc)
            ticket_status = "shipped"

    db.commit()
    return VivaSubmitOut(
        pr_code=pr.pr_code,
        ticket_status=ticket_status,
        comprehension_status=comp_status,
        evaluator_feedback=feedback,
    )
