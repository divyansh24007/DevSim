"""Authentication, onboarding, and GDPR/FERPA export/delete endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.backend.core.config import get_settings
from src.backend.core.security import create_access_token, get_current_user, hash_password, verify_password
from src.backend.db.models import (
    AuditLog,
    Portfolio,
    PullRequest,
    ReadinessScore,
    TestRun,
    User,
    VivaAssessment,
    WorkspaceSnapshot,
)
from src.backend.db.seed import ensure_demo_user
from src.backend.db.session import get_db
from src.backend.schemas.workspace import (
    DemoAuthRequest,
    LoginRequest,
    OnboardingTrackRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)

router = APIRouter(tags=["auth & onboarding"])


def _to_user_out(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=user.role,
        selected_track=user.selected_track,
    )


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Register a new DevSim user with a salted PBKDF2 password hash and portfolio."""
    if db.scalar(select(User).where(User.email == payload.email.lower().strip())):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    user = User(
        email=payload.email.lower().strip(),
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        selected_track=payload.selected_track,
    )
    db.add(user)
    db.flush()
    slug = f"{user.display_name.lower().replace(' ', '-')}-{user.id[:6]}"
    db.add(Portfolio(user_id=user.id, public_slug=slug, is_public=False, headline=f"{user.display_name} — DevSim Portfolio"))
    db.commit()
    db.refresh(user)
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user))


@router.post("/auth/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate an existing account with email and password."""
    user = db.scalar(select(User).where(User.email == payload.email.lower().strip()))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user))


@router.post("/auth/demo", response_model=TokenResponse)
def demo_login(payload: DemoAuthRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Issue a token for a seeded demo persona when enabled (disabled in strict production)."""
    settings = get_settings()
    if settings.is_production and not settings.allow_demo_auth:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Demo login is disabled in production")
    demo_map = {
        "student": ("learner@devsim.demo", "Demo Student"),
        "faculty": ("faculty@devsim.demo", "Prof. Rivera"),
        "employer": ("employer@devsim.demo", "Engineering Recruiter"),
        "mentor": ("mentor@devsim.demo", "Staff Engineer Mentor"),
        "admin": ("admin@devsim.demo", "DevSim Admin"),
    }
    email, name = demo_map[payload.role]
    user = ensure_demo_user(db, email, name, payload.role, payload.selected_track)
    user.selected_track = payload.selected_track
    db.commit()
    db.refresh(user)
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user))


@router.get("/auth/me", response_model=UserResponse)
def get_me(user: User = Depends(get_current_user)) -> UserResponse:
    """Return active authenticated user profile."""
    return _to_user_out(user)


@router.post("/onboarding/track", response_model=UserResponse)
def update_track(
    payload: OnboardingTrackRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Update learner's engineering role track during onboarding."""
    user.selected_track = payload.selected_track
    db.add(AuditLog(actor_id=user.id, action="track_updated", resource_type="user", resource_id=user.id, metadata_json={"track": payload.selected_track}))
    db.commit()
    db.refresh(user)
    return _to_user_out(user)


@router.get("/users/me/export")
def export_user_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Return GDPR/FERPA structured export of the caller's submissions and evidence."""
    snapshots = db.scalars(select(WorkspaceSnapshot).where(WorkspaceSnapshot.user_id == user.id)).all()
    runs = db.scalars(select(TestRun).where(TestRun.user_id == user.id)).all()
    prs = db.scalars(select(PullRequest).where(PullRequest.user_id == user.id)).all()
    vivas = db.scalars(select(VivaAssessment).where(VivaAssessment.user_id == user.id)).all()
    readiness = db.scalar(select(ReadinessScore).where(ReadinessScore.user_id == user.id))
    return {
        "user": _to_user_out(user).model_dump(),
        "snapshots": [{"id": s.id, "version": s.version, "content_hash": s.content_hash} for s in snapshots],
        "test_runs": [{"id": r.id, "status": r.status, "passed_count": r.passed_count} for r in runs],
        "pull_requests": [{"pr_code": p.pr_code, "title": p.title, "status": p.status} for p in prs],
        "viva_assessments": [{"status": v.comprehension_status, "feedback": v.evaluator_feedback} for v in vivas],
        "readiness": {"composite_score": readiness.composite_score, "assessed_count": readiness.assessed_count} if readiness else None,
    }


@router.delete("/users/me")
def delete_user_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Permanently delete caller user record and cascade-delete owned artifacts."""
    db.delete(user)
    db.commit()
    return {"deleted": True, "user_id": user.id}
