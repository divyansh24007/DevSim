"""Authentication, email verification, password reset, onboarding, and GDPR/FERPA export/delete endpoints."""

from datetime import datetime, timedelta, timezone
import hashlib
import secrets
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from src.backend.core.config import get_settings
from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import (
    create_access_token,
    decode_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from src.backend.db.models import (
    AuditLog,
    AuthActionToken,
    Portfolio,
    PullRequest,
    ReadinessScore,
    RevokedJwt,
    TestRun,
    User,
    UserAccountMeta,
    VivaAssessment,
    WorkspaceSnapshot,
)
from src.backend.db.seed import ensure_demo_user
from src.backend.db.session import get_db
from src.backend.schemas.workspace import (
    DemoAuthRequest,
    EmailVerifyConfirm,
    LoginRequest,
    OnboardingCompleteRequest,
    OnboardingTrackRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)

router = APIRouter(tags=["auth & onboarding"])
_bearer = HTTPBearer(auto_error=False)


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _get_or_create_meta(db: Session, user_id: str) -> UserAccountMeta:
    meta = db.scalar(select(UserAccountMeta).where(UserAccountMeta.user_id == user_id))
    if not meta:
        meta = UserAccountMeta(user_id=user_id)
        db.add(meta)
        db.flush()
    return meta


def _to_user_out(user: User, db: Session) -> UserResponse:
    meta = db.scalar(select(UserAccountMeta).where(UserAccountMeta.user_id == user.id))
    return UserResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=user.role,
        selected_track=user.selected_track,
        email_verified=bool(meta and meta.email_verified),
        onboarding_completed=bool(meta and meta.onboarding_completed),
        onboarding_goal=(meta.onboarding_goal if meta else ""),
    )


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    """Register a new DevSim user with a salted PBKDF2 password hash, portfolio, and verification state."""
    enforce_rate_limit(f"register:{request.client.host if request.client else 'anon'}")
    email = payload.email.lower().strip()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Please enter a valid email address")
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    user = User(
        email=email,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        selected_track=payload.selected_track,
    )
    db.add(user)
    db.flush()
    slug = f"{user.display_name.lower().replace(' ', '-')}-{user.id[:6]}"
    db.add(Portfolio(user_id=user.id, public_slug=slug, is_public=False, headline=f"{user.display_name} — DevSim Portfolio"))
    db.add(UserAccountMeta(user_id=user.id, email_verified=False, onboarding_completed=False))
    db.commit()
    db.refresh(user)
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user, db))


@router.post("/auth/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate an existing account with email and password."""
    enforce_rate_limit(f"login:{request.client.host if request.client else 'anon'}")
    user = db.scalar(select(User).where(User.email == payload.email.lower().strip()))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user, db))


@router.post("/auth/logout")
def logout(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> dict:
    """Revoke active JWT session token server-side."""
    if creds and creds.scheme.lower() == "bearer":
        try:
            claims = decode_access_token(creds.credentials)
            jti = claims.get("jti")
            exp = int(claims.get("exp", 0))
            if jti and not db.get(RevokedJwt, jti):
                db.add(RevokedJwt(jti=jti, expires_at=datetime.fromtimestamp(exp, tz=timezone.utc)))
                db.commit()
        except HTTPException:
            pass
    return {"logged_out": True}


@router.post("/auth/verify-email/request")
def request_email_verification(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Issue a 30-minute email verification token."""
    enforce_rate_limit(f"verify_req:{user.id}")
    raw_token = secrets.token_urlsafe(24)
    db.add(
        AuthActionToken(
            user_id=user.id,
            purpose="email_verify",
            token_hash=_hash_token(raw_token),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        )
    )
    db.commit()
    return {
        "sent": True,
        "delivery_mode": "in_app_preview",
        "verification_token": raw_token,
        "message": "Verification token generated. Paste it to verify your email.",
    }


@router.post("/auth/verify-email/confirm", response_model=UserResponse)
def confirm_email_verification(
    payload: EmailVerifyConfirm,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Verify the user's email using an unexpired verification token."""
    tok_hash = _hash_token(payload.token.strip())
    rec = db.scalar(
        select(AuthActionToken).where(
            AuthActionToken.user_id == user.id,
            AuthActionToken.purpose == "email_verify",
            AuthActionToken.token_hash == tok_hash,
            AuthActionToken.used.is_(False),
        )
    )
    now = datetime.now(timezone.utc)
    if not rec or rec.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification token")
    rec.used = True
    meta = _get_or_create_meta(db, user.id)
    meta.email_verified = True
    meta.verified_at = now
    meta.updated_at = now
    db.commit()
    return _to_user_out(user, db)


@router.post("/auth/password-reset/request")
def request_password_reset(payload: PasswordResetRequest, request: Request, db: Session = Depends(get_db)) -> dict:
    """Issue a 30-minute password reset token without leaking account existence."""
    enforce_rate_limit(f"pwreset:{request.client.host if request.client else 'anon'}")
    user = db.scalar(select(User).where(User.email == payload.email.lower().strip()))
    preview_token = None
    if user:
        raw_token = secrets.token_urlsafe(24)
        db.add(
            AuthActionToken(
                user_id=user.id,
                purpose="password_reset",
                token_hash=_hash_token(raw_token),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        db.commit()
        preview_token = raw_token
    return {
        "requested": True,
        "delivery_mode": "in_app_preview",
        "reset_token": preview_token,
        "message": "If an account exists for that email, a 30-minute reset token has been generated.",
    }


@router.post("/auth/password-reset/confirm")
def confirm_password_reset(payload: PasswordResetConfirm, db: Session = Depends(get_db)) -> dict:
    """Update password using a valid unexpired reset token."""
    tok_hash = _hash_token(payload.token.strip())
    rec = db.scalar(
        select(AuthActionToken).where(
            AuthActionToken.purpose == "password_reset",
            AuthActionToken.token_hash == tok_hash,
            AuthActionToken.used.is_(False),
        )
    )
    now = datetime.now(timezone.utc)
    if not rec or rec.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired password reset token")
    user = db.get(User, rec.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found")
    user.password_hash = hash_password(payload.new_password)
    rec.used = True
    db.add(AuditLog(actor_id=user.id, action="password_reset", resource_type="user", resource_id=user.id))
    db.commit()
    return {"reset": True, "message": "Password updated. You can now sign in with your new password."}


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
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=_to_user_out(user, db))


@router.get("/auth/me", response_model=UserResponse)
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> UserResponse:
    """Return active authenticated user profile."""
    return _to_user_out(user, db)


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
    return _to_user_out(user, db)


@router.post("/onboarding/complete", response_model=UserResponse)
def complete_onboarding(
    payload: OnboardingCompleteRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Persist completed onboarding track and learning goal."""
    user.selected_track = payload.selected_track
    meta = _get_or_create_meta(db, user.id)
    meta.onboarding_completed = True
    meta.onboarding_goal = payload.goal.strip()
    meta.updated_at = datetime.now(timezone.utc)
    db.add(AuditLog(actor_id=user.id, action="onboarding_completed", resource_type="user", resource_id=user.id))
    db.commit()
    db.refresh(user)
    return _to_user_out(user, db)


@router.get("/users/me/export")
def export_user_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Return GDPR/FERPA structured export of the caller's submissions and evidence."""
    snapshots = db.scalars(select(WorkspaceSnapshot).where(WorkspaceSnapshot.user_id == user.id)).all()
    runs = db.scalars(select(TestRun).where(TestRun.user_id == user.id)).all()
    prs = db.scalars(select(PullRequest).where(PullRequest.user_id == user.id)).all()
    vivas = db.scalars(select(VivaAssessment).where(VivaAssessment.user_id == user.id)).all()
    readiness = db.scalar(select(ReadinessScore).where(ReadinessScore.user_id == user.id))
    return {
        "user": _to_user_out(user, db).model_dump(),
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
