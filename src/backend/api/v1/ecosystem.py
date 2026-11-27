"""Multi-Agent AI consultation, Readiness Portfolio, Community Q&A, Mentors, Faculty & Employer endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import get_current_user, require_roles
from src.backend.db.models import (
    CodeReview,
    CommunityPost,
    MentorBooking,
    Portfolio,
    PullRequest,
    Sprint,
    TestRun,
    Ticket,
    TicketProgress,
    User,
    VivaAssessment,
    WorkspaceSnapshot,
)
from src.backend.db.seed import CATALOG_MENTORS
from src.backend.db.session import get_db
from src.backend.schemas.agents import AgentConsultRequest, AgentConsultResponse, AgentRole
from src.backend.schemas.workspace import (
    CodeReviewOut,
    CommunityPostRequest,
    CompetencyDimensionOut,
    EmployerChallengeRequest,
    MentorBookingRequest,
    PortfolioResponse,
    PortfolioVisibilityRequest,
    PrDetailOut,
    VivaSummaryOut,
)
from src.backend.services.orchestrator import consult_agent
from src.backend.services.scoring import RUBRIC_CAVEAT, recompute_readiness_score

router = APIRouter(tags=["ai agents, portfolio & ecosystem"])


def _build_portfolio_response(db: Session, user: User, portfolio: Portfolio) -> PortfolioResponse:
    readiness = recompute_readiness_score(db, user.id)
    prs = db.scalars(select(PullRequest).where(PullRequest.user_id == user.id).order_by(desc(PullRequest.created_at))).all()
    pr_outs: list[PrDetailOut] = []
    for pr in prs:
        ticket = db.get(Ticket, pr.ticket_id)
        revs = db.scalars(select(CodeReview).where(CodeReview.pull_request_id == pr.id)).all()
        pr_outs.append(
            PrDetailOut(
                id=pr.id,
                pr_code=pr.pr_code,
                ticket_code=ticket.code if ticket else "BUG-101",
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
                    for r in revs
                ],
            )
        )
    viva = db.scalar(
        select(VivaAssessment)
        .where(VivaAssessment.user_id == user.id)
        .order_by(desc(VivaAssessment.created_at))
    )
    viva_out = (
        VivaSummaryOut(
            comprehension_status=viva.comprehension_status,
            evaluator_feedback=viva.evaluator_feedback,
            responses=viva.responses_json or [],
        )
        if viva
        else None
    )
    db.commit()
    return PortfolioResponse(
        public_slug=portfolio.public_slug,
        is_public=portfolio.is_public,
        headline=portfolio.headline,
        rubric_version=readiness.rubric_version,
        caveat=RUBRIC_CAVEAT,
        composite_score=readiness.composite_score,
        assessed_dimensions=readiness.assessed_count,
        total_dimensions=len(readiness.dimension_scores_json),
        dimensions=[CompetencyDimensionOut(**d) for d in readiness.dimension_scores_json],
        pull_requests=pr_outs,
        latest_viva=viva_out,
    )


@router.post("/tickets/{code}/agents/{agent_role}", response_model=AgentConsultResponse)
def invoke_ai_agent(
    code: str,
    agent_role: AgentRole,
    payload: AgentConsultRequest,
    user: User = Depends(enforce_rate_limit("agents")),
    db: Session = Depends(get_db),
) -> AgentConsultResponse:
    """Invoke one of the 7 Specialized AI Engineering Agents safely with snapshot context."""
    ticket = db.scalar(select(Ticket).where(Ticket.code == code.upper()))
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")

    snap = (
        db.get(WorkspaceSnapshot, payload.snapshot_id)
        if payload.snapshot_id
        else db.scalar(
            select(WorkspaceSnapshot)
            .where(WorkspaceSnapshot.user_id == user.id, WorkspaceSnapshot.ticket_id == ticket.id)
            .order_by(desc(WorkspaceSnapshot.version))
        )
    )
    if snap and snap.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot inspect another learner's snapshot")

    latest_run = db.scalar(
        select(TestRun).where(TestRun.user_id == user.id, TestRun.ticket_id == ticket.id).order_by(desc(TestRun.created_at))
    )
    row = consult_agent(db, user.id, ticket, agent_role, snap, latest_run, payload.question, payload.hint_stage)
    res = row.response_json
    return AgentConsultResponse(
        interaction_id=row.id,
        agent_role=agent_role,
        mode=res.get("mode", "socratic_deterministic"),
        headline=res.get("headline", ""),
        guidance=res.get("guidance", ""),
        questions=res.get("questions", []),
        findings=res.get("findings", []),
    )


@router.get("/portfolio/me", response_model=PortfolioResponse)
def get_my_portfolio(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> PortfolioResponse:
    """Return authenticated learner's weighted 8-competency readiness profile & verified PR evidence."""
    port = db.scalar(select(Portfolio).where(Portfolio.user_id == user.id))
    if not port:
        port = Portfolio(user_id=user.id, public_slug=f"dev-{user.id[:8]}", is_public=False, headline=f"{user.display_name} — DevSim Portfolio")
        db.add(port)
        db.flush()
    return _build_portfolio_response(db, user, port)


@router.patch("/portfolio/me", response_model=PortfolioResponse)
def update_my_portfolio(
    payload: PortfolioVisibilityRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PortfolioResponse:
    """Toggle public sharing visibility or headline on the learner's portfolio."""
    port = db.scalar(select(Portfolio).where(Portfolio.user_id == user.id))
    if not port:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Portfolio not found")
    port.is_public = payload.is_public
    if payload.headline:
        port.headline = payload.headline.strip()
    db.commit()
    return _build_portfolio_response(db, user, port)


@router.get("/portfolio/{public_slug}", response_model=PortfolioResponse)
def get_public_portfolio(public_slug: str, db: Session = Depends(get_db)) -> PortfolioResponse:
    """Serve a shared public portfolio link without exposing private emails or auth tokens."""
    port = db.scalar(select(Portfolio).where(Portfolio.public_slug == public_slug, Portfolio.is_public.is_(True)))
    if not port:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Public portfolio not found or private")
    owner = db.get(User, port.user_id)
    if not owner:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Owner not found")
    return _build_portfolio_response(db, owner, port)


@router.get("/community/posts")
def list_community_posts(track: str | None = None, db: Session = Depends(get_db)) -> list[dict]:
    """List track-filterable Viva prompts and peer Q&A posts."""
    q = select(CommunityPost).order_by(desc(CommunityPost.created_at))
    if track and track != "All":
        q = q.where(CommunityPost.track == track)
    rows = db.scalars(q).all()
    return [{"id": p.id, "track": p.track, "author": p.author_name, "title": p.title, "body": p.body, "source": p.source} for p in rows]


@router.post("/community/posts", status_code=status.HTTP_201_CREATED)
def create_community_post(
    payload: CommunityPostRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Create a new community discussion post or Viva rationale entry."""
    post = CommunityPost(
        user_id=user.id,
        author_name=user.display_name,
        track=payload.track,
        title=payload.title.strip(),
        body=payload.body.strip(),
        source="learner",
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return {"id": post.id, "track": post.track, "author": post.author_name, "title": post.title, "body": post.body}


@router.get("/mentors")
def list_mentors() -> list[dict]:
    """List the 7 specialized AI roles and mentorship catalog."""
    return CATALOG_MENTORS


@router.post("/mentors/bookings", status_code=status.HTTP_201_CREATED)
def book_mentor_session(
    payload: MentorBookingRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Schedule a mentor or agent consultation slot cleanly."""
    row = MentorBooking(user_id=user.id, mentor_name=payload.mentor_name.strip(), topic=payload.topic.strip())
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "mentor_name": row.mentor_name, "topic": row.topic, "status": row.status}


@router.get("/mentors/bookings")
def list_mentor_bookings(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """List scheduled mentorship bookings for the active learner."""
    rows = db.scalars(select(MentorBooking).where(MentorBooking.user_id == user.id).order_by(desc(MentorBooking.created_at))).all()
    return [{"id": b.id, "mentor_name": b.mentor_name, "topic": b.topic, "status": b.status} for b in rows]


@router.get("/faculty/cohorts")
def get_faculty_cohorts(
    _: User = Depends(require_roles("faculty", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Institutional RBAC endpoint returning aggregate student progress without PII leaks."""
    students = db.scalars(select(User).where(User.role == "student")).all()
    records: list[dict] = []
    for stu in students:
        readiness = recompute_readiness_score(db, stu.id)
        shipped_count = db.scalars(
            select(TicketProgress).where(TicketProgress.user_id == stu.id, TicketProgress.status == "shipped")
        ).all()
        records.append(
            {
                "learner_ref": f"STU-{stu.id[:6].upper()}",
                "track": stu.selected_track,
                "assessed_dimensions": readiness.assessed_count,
                "composite_score": readiness.composite_score,
                "tickets_shipped": len(shipped_count),
            }
        )
    db.commit()
    return {"cohort": "NovaCart CS-301 Cohort", "privacy_policy": "AI telemetry never determines misconduct", "students": records}


@router.post("/employer/challenges", status_code=status.HTTP_201_CREATED)
def create_employer_challenge(
    payload: EmployerChallengeRequest,
    _: User = Depends(require_roles("employer", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    """Employer RBAC endpoint adding a custom technical assessment ticket to the active sprint."""
    sprint = db.scalar(select(Sprint).where(Sprint.status == "active"))
    if not sprint:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active sprint missing")
    existing_count = len(db.scalars(select(Ticket).where(Ticket.sprint_id == sprint.id)).all())
    code = f"EMP-{existing_count + 900}"
    ticket = Ticket(
        sprint_id=sprint.id,
        code=code,
        title=payload.title.strip(),
        description=f"Employer custom assessment challenge on {payload.service_name}.",
        service_name=payload.service_name.strip(),
        priority=payload.priority,
        story_points=3,
        default_status="ready",
        supported=False,
        acceptance_criteria_json=payload.acceptance_criteria,
    )
    db.add(ticket)
    db.commit()
    return {"code": ticket.code, "title": ticket.title, "service_name": ticket.service_name, "priority": ticket.priority}
