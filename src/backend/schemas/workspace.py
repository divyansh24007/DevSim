"""Pydantic v2 contracts for Auth, Sprint, Snapshots, Runs, PRs, Viva, Readiness & Cohorts."""

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


RoleType = Literal["student", "mentor", "faculty", "employer", "admin"]
TrackType = Literal["Backend", "Full-Stack", "Frontend", "AI/ML", "Data", "DevOps"]


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    display_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: RoleType = "student"
    selected_track: TrackType = "Backend"


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class DemoAuthRequest(BaseModel):
    role: RoleType = "student"
    selected_track: TrackType = "Backend"


class UserResponse(BaseModel):
    id: str
    email: str
    display_name: str
    role: str
    selected_track: str
    email_verified: bool = False
    onboarding_completed: bool = False
    onboarding_goal: str = ""


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class OnboardingTrackRequest(BaseModel):
    selected_track: TrackType


class TicketOut(BaseModel):
    code: str
    title: str
    description: str
    service_name: str
    priority: str
    story_points: int
    status: str
    supported: bool
    acceptance_criteria: list[str]
    editable_paths: list[str]
    readonly_paths: list[str]
    target_dimensions: list[str]
    viva_prompts: list[str]


class SprintCurrentResponse(BaseModel):
    organization: str
    team: str
    sprint_number: int
    sprint_title: str
    sprint_goal: str
    selected_track: str
    tickets: list[TicketOut]


class SnapshotCreateRequest(BaseModel):
    files: dict[str, str] = Field(min_length=1)


class SnapshotOut(BaseModel):
    id: str
    ticket_code: str
    version: int
    content_hash: str
    files: dict[str, str]
    created_at: datetime


class CheckItemOut(BaseModel):
    id: str
    name: str
    status: str
    explanation: str


class TestRunOut(BaseModel):
    id: str
    ticket_code: str
    snapshot_id: str
    snapshot_hash: str
    runner_kind: str
    checker_version: str
    status: str
    passed_count: int
    failed_count: int
    duration_ms: int
    error_message: str
    checks: list[CheckItemOut]
    is_stale: bool = False


class PrSubmitRequest(BaseModel):
    snapshot_id: str = Field(min_length=1)
    run_id: str = Field(min_length=1)
    title: str = Field(min_length=3, max_length=140)
    summary: str = Field(min_length=10, max_length=2000)
    reflection: str = Field(min_length=10, max_length=2000)


class CodeReviewOut(BaseModel):
    id: str
    author_role: str
    file_path: str
    line_number: int
    severity: str
    body: str
    resolved: bool


class PrDetailOut(BaseModel):
    id: str
    pr_code: str
    ticket_code: str
    snapshot_id: str
    run_id: str
    title: str
    summary: str
    reflection: str
    diff_patch: str
    check_state: str
    status: str
    reviews: list[CodeReviewOut] = []


class VivaAnswerItem(BaseModel):
    prompt: str = Field(min_length=5, max_length=500)
    answer: str = Field(min_length=15, max_length=2000)


class VivaSubmitRequest(BaseModel):
    responses: list[VivaAnswerItem] = Field(min_length=1, max_length=5)


class VivaSubmitOut(BaseModel):
    pr_code: str
    ticket_status: str
    comprehension_status: str
    evaluator_feedback: str


class VivaSummaryOut(BaseModel):
    comprehension_status: str
    evaluator_feedback: str
    responses: list[dict] = []


class CompetencyDimensionOut(BaseModel):
    dimension: str
    weight: int
    measures: str
    observed: bool
    score: float | None
    evidence_source: str


class PortfolioResponse(BaseModel):
    public_slug: str
    is_public: bool
    headline: str
    rubric_version: str
    caveat: str
    composite_score: float | None
    assessed_dimensions: int
    total_dimensions: int
    dimensions: list[CompetencyDimensionOut]
    pull_requests: list[PrDetailOut]
    latest_viva: VivaSummaryOut | None = None


class PortfolioVisibilityRequest(BaseModel):
    is_public: bool
    headline: str | None = Field(default=None, min_length=3, max_length=180)


class CommunityPostRequest(BaseModel):
    track: Literal["Backend", "Frontend", "Systems", "Testing"] = "Backend"
    title: str = Field(min_length=4, max_length=140)
    body: str = Field(min_length=6, max_length=1500)


class MentorBookingRequest(BaseModel):
    mentor_name: str = Field(min_length=2, max_length=120)
    topic: str = Field(min_length=4, max_length=180)


class EmployerChallengeRequest(BaseModel):
    title: str = Field(min_length=4, max_length=180)
    service_name: str = Field(min_length=2, max_length=80)
    priority: Literal["P0", "P1", "P2"] = "P1"
    acceptance_criteria: list[str] = Field(min_length=1, max_length=6)


class PasswordResetRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)


class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=12, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


class EmailVerifyConfirm(BaseModel):
    token: str = Field(min_length=12, max_length=200)


class OnboardingCompleteRequest(BaseModel):
    selected_track: TrackType = "Backend"
    goal: str = Field(default="Build engineering readiness", max_length=180)
