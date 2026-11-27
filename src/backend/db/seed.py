"""Idempotent database seed for DevSim Engineering Practice Problems and Code Lab."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from src.backend.core.security import hash_password
from src.backend.db.models import (
    CommunityPost,
    Organization,
    Portfolio,
    Project,
    RepositoryTemplate,
    Sprint,
    Team,
    Ticket,
    User,
)

BUG_101_SEED_FILES = {
    "src/services/pagination.ts": (
        "// src/services/pagination.ts — Editable supported file (BUG-101)\n"
        "export interface PaginationResult {\n"
        "  safePage: number;\n"
        "  offset: number;\n"
        "  limit: number;\n"
        "}\n\n"
        "export function calculatePaginationOffset(page: number, pageSize: number): PaginationResult {\n"
        "  // BUG 1: Does not floor fractional pages before clamping.\n"
        "  // BUG 2: Does not clamp page values below 1.\n"
        "  // BUG 3: Multiplies 1-indexed page directly instead of (safePage - 1) * pageSize.\n"
        "  const offset = page * pageSize;\n"
        "  return { safePage: page, offset, limit: pageSize };\n"
        "}\n"
    ),
    "src/routes/ordersController.ts": (
        "// src/routes/ordersController.ts — Read-only API route handler (call path for BUG-101)\n"
        'import { calculatePaginationOffset } from "../services/pagination";\n\n'
        "export function listOrdersHandler(rawPage: number, rawSize: number, ordersDb: string[]) {\n"
        "  // Calls calculatePaginationOffset directly from query parameters\n"
        "  const { safePage, offset, limit } = calculatePaginationOffset(rawPage, rawSize);\n"
        "  const items = ordersDb.slice(offset, offset + limit);\n"
        "  return { status: 200, meta: { safePage, offset, limit, total: ordersDb.length }, items };\n"
        "}\n"
    ),
    "src/services/pagination.test.ts": (
        "// src/services/pagination.test.ts — Read-only test suite\n"
        'describe("BUG-101: calculatePaginationOffset", () => {\n'
        '  it("floors fractional pages before lower-bound clamping", () => {\n'
        "    expect(calculatePaginationOffset(2.9, 10)).toEqual({ safePage: 2, offset: 10, limit: 10 });\n"
        "  });\n"
        '  it("clamps zero and negative pages to 1", () => {\n'
        "    expect(calculatePaginationOffset(0, 10)).toEqual({ safePage: 1, offset: 0, limit: 10 });\n"
        "    expect(calculatePaginationOffset(-3, 10)).toEqual({ safePage: 1, offset: 0, limit: 10 });\n"
        "  });\n"
        '  it("computes (safePage - 1) * pageSize offset", () => {\n'
        "    expect(calculatePaginationOffset(1, 10).offset).toBe(0);\n"
        "    expect(calculatePaginationOffset(2, 10).offset).toBe(10);\n"
        "  });\n"
        "});\n"
    ),
    "README.md": (
        "# BUG-101: Correct pagination offset and page bounds\n\n"
        "## Acceptance Criteria\n"
        "1. Page numbers normalize to an integer of at least 1 (floor before lower-bound clamp).\n"
        "2. Offset for a normalized page is (safePage - 1) * pageSize.\n"
        "3. Page 1 produces offset 0; Page 2 produces offset pageSize.\n"
        "4. Page 0 and negative values normalize to page 1.\n"
    ),
}

CATALOG_MENTORS = [
    {"id": "ai_project_manager", "name": "AI Project Manager", "kind": "Orchestration & Sprint", "group": "Planning", "note": "Clarifies Sprint 14 context and acceptance criteria."},
    {"id": "ai_technical_mentor", "name": "AI Technical Mentor", "kind": "Socratic Coaching", "group": "Mentoring", "note": "Guides reasoning via questions without solution copy-paste."},
    {"id": "ai_debugging_assistant", "name": "AI Debugging Assistant", "kind": "Diagnostics & Logs", "group": "Mentoring", "note": "Analyzes logs, failing assertions, and boundary defects."},
    {"id": "ai_senior_reviewer", "name": "AI Senior Engineer / Reviewer", "kind": "Code & PR Review", "group": "Review", "note": "Audits diffs for correctness, clarity, and edge cases."},
    {"id": "ai_qa_engineer", "name": "AI QA Engineer", "kind": "Edge Cases & Tests", "group": "Review", "note": "Evaluates boundary test completeness and regressions."},
    {"id": "ai_security_reviewer", "name": "AI Security Reviewer", "kind": "Risk & Validation", "group": "Review", "note": "Flags unsafe input patterns and missing boundary checks."},
    {"id": "ai_career_evaluator", "name": "AI Career Evaluator", "kind": "Readiness Synthesis", "group": "Planning", "note": "Summarizes competency evidence and recommended next sprints."},
]


def ensure_demo_user(db: Session, email: str, display_name: str, role: str, track: str = "Backend") -> User:
    """Create or fetch an idempotent demo/cohort user with portfolio."""
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        return existing
    user = User(
        email=email,
        display_name=display_name,
        password_hash=hash_password("demo-local-only-not-for-prod"),
        role=role,
        selected_track=track,
    )
    db.add(user)
    db.flush()
    slug = f"{display_name.lower().replace(' ', '-')}-{user.id[:6]}"
    db.add(Portfolio(user_id=user.id, public_slug=slug, is_public=False, headline=f"{display_name} — DevSim Portfolio"))
    return user


def seed_database(db: Session) -> None:
    """Idempotently populate DevSim Engineering Problem Set, users, and starter Q&A."""
    existing_bug = db.scalar(select(Ticket).where(Ticket.code == "BUG-101"))
    if existing_bug and "src/routes/ordersController.ts" not in (existing_bug.seed_files_json or {}):
        existing_bug.seed_files_json = dict(BUG_101_SEED_FILES)
        existing_bug.readonly_paths_json = ["src/routes/ordersController.ts", "src/services/pagination.test.ts", "README.md"]

    legacy_org = db.scalar(select(Organization).where(Organization.name == "NovaCart Engineering"))
    if legacy_org:
        legacy_org.name = "DevSim Practice Tracks"
        legacy_org.kind = "problem_tracks"
    for t in db.scalars(select(Ticket)).all():
        if t.service_name == "orders-api":
            t.service_name = "pagination-service" if t.code == "BUG-101" else "query-engine"
            t.description = t.description.replace("orders-api", t.service_name)
    active_sprint = db.scalar(select(Sprint))
    if active_sprint and not db.scalar(select(Ticket).where(Ticket.code == "PROB-105")):
        db.add_all(
            [
                Ticket(
                    sprint_id=active_sprint.id,
                    code="PROB-105",
                    title="Implement sliding-window API rate limiter",
                    description="Enforce per-client request quotas over a sliding time window without allowing burst leaks across boundaries.",
                    service_name="gateway-limiter",
                    priority="P1",
                    story_points=4,
                    default_status="ready",
                    supported=False,
                    acceptance_criteria_json=["Evict expired timestamps outside window and block requests above quota"],
                    target_dimensions_json=["Problem solving", "Security"],
                ),
                Ticket(
                    sprint_id=active_sprint.id,
                    code="PROB-106",
                    title="Verify HMAC webhook signatures with constant-time compare",
                    description="Canonicalize signed webhook headers and compare SHA-256 HMAC digests using hmac.compare_digest.",
                    service_name="auth-gateway",
                    priority="P1",
                    story_points=4,
                    default_status="ready",
                    supported=False,
                    acceptance_criteria_json=["Reject forged or expired signatures using timing-safe comparison"],
                    target_dimensions_json=["Security", "Code quality"],
                ),
            ]
        )

    if not db.scalar(select(Organization)):
        org = Organization(name="DevSim Practice Tracks", kind="problem_tracks", settings_json={"domain": "software-engineering"})
        db.add(org)
        db.flush()
        db.add(Team(organization_id=org.id, name="Backend & Systems Problems", department="Backend"))
        proj = Project(
            organization_id=org.id,
            slug="devsim-practice-set",
            title="Engineering Practice Problem Set",
            track="Backend",
            tech_stack_json=["Python", "TypeScript", "FastAPI", "PostgreSQL", "Pytest"],
        )
        db.add(proj)
        db.flush()
        sprint = Sprint(
            project_id=proj.id,
            sprint_number=1,
            title="Problem Set 01: Debugging, API Design, Caching & Security",
            goal="Solve pagination off-by-one, rejected payment promises, N+1 queries, validation bounds, HMAC signatures, and rate limits.",
        )
        db.add(sprint)
        db.flush()

        tickets = [
            Ticket(
                sprint_id=sprint.id,
                code="BUG-101",
                title="Correct pagination offset and page bounds",
                description="Fix calculatePaginationOffset() in pagination-service so fractional, zero, and negative pages clamp properly and 1-based offset is computed accurately.",
                service_name="pagination-service",
                priority="P0",
                story_points=5,
                default_status="ready",
                supported=True,
                acceptance_criteria_json=[
                    "Page numbers normalize to an integer of at least 1 (floor before lower-bound clamp)",
                    "Offset for a normalized page is (safePage - 1) * pageSize",
                    "Page 1 produces offset 0; Page 2 produces offset pageSize",
                    "Page 0 and negative values normalize to page 1",
                ],
                editable_paths_json=["src/services/pagination.ts"],
                readonly_paths_json=["src/routes/ordersController.ts", "src/services/pagination.test.ts", "README.md"],
                target_dimensions_json=["Problem solving", "Debugging", "Code quality", "Testing"],
                seed_files_json=BUG_101_SEED_FILES,
                viva_prompts_json=[
                    "Why must fractional page numbers be floored before lower-bound clamping?",
                    "What failure occurs in slice() if offset becomes negative?",
                ],
            ),
            Ticket(
                sprint_id=sprint.id,
                code="BUG-102",
                title="Handle rejected promise in payment webhook handler",
                description="Catch gateway rejection promises cleanly in payment-service without crashing worker loop.",
                service_name="payment-service",
                priority="P1",
                story_points=3,
                default_status="ready",
                supported=False,
                acceptance_criteria_json=["Return HTTP 502 with correlation ID on gateway timeout"],
                target_dimensions_json=["Debugging", "System design"],
            ),
            Ticket(
                sprint_id=sprint.id,
                code="BUG-103",
                title="Optimize N+1 database query in customer order history",
                description="Consolidate repeated per-order item selects into one eager join query in query-engine.",
                service_name="query-engine",
                priority="P1",
                story_points=3,
                default_status="investigating",
                supported=False,
                acceptance_criteria_json=["History endpoint runs <= 2 SQL queries per request"],
                target_dimensions_json=["System design", "Code quality"],
            ),
            Ticket(
                sprint_id=sprint.id,
                code="BUG-104",
                title="Close validation gap on negative coupon discount payloads",
                description="Enforce non-negative discount bounds and percentage caps at billing boundary.",
                service_name="billing-worker",
                priority="P2",
                story_points=2,
                default_status="review",
                supported=False,
                acceptance_criteria_json=["Reject negative discount amounts or discounts > 100% with 422"],
                target_dimensions_json=["Security", "Testing"],
            ),
            Ticket(
                sprint_id=sprint.id,
                code="PROB-105",
                title="Implement sliding-window API rate limiter",
                description="Enforce per-client request quotas over a sliding time window without allowing burst leaks across boundaries.",
                service_name="gateway-limiter",
                priority="P1",
                story_points=4,
                default_status="ready",
                supported=False,
                acceptance_criteria_json=["Evict expired timestamps outside window and block requests above quota"],
                target_dimensions_json=["Problem solving", "Security"],
            ),
            Ticket(
                sprint_id=sprint.id,
                code="PROB-106",
                title="Verify HMAC webhook signatures with constant-time compare",
                description="Canonicalize signed webhook headers and compare SHA-256 HMAC digests using hmac.compare_digest.",
                service_name="auth-gateway",
                priority="P1",
                story_points=4,
                default_status="ready",
                supported=False,
                acceptance_criteria_json=["Reject forged or expired signatures using timing-safe comparison"],
                target_dimensions_json=["Security", "Code quality"],
            ),
        ]
        db.add_all(tickets)
        db.flush()
        db.add(
            RepositoryTemplate(
                project_id=proj.id,
                ticket_id=tickets[0].id,
                base_commit_sha="seed-nov2026-bug101",
                runner_runtime="static_ast",
                hidden_checks_json=["orders_floor_before_clamp", "non_mutated_readonly_specs"],
            )
        )

    if not db.scalar(select(CommunityPost)):
        db.add_all(
            [
                CommunityPost(
                    author_name="AI Technical Mentor",
                    track="Backend",
                    title="Viva Prompt: Floor vs Clamp Ordering",
                    body="If page = -0.5, flooring yields -1 then Math.max(1, -1) clamps safely to page 1.",
                    source="seed",
                ),
                CommunityPost(
                    author_name="AI QA Engineer",
                    track="Testing",
                    title="Deterministic Checks Own Pass/Fail Truth",
                    body="Socratic guidance supplements test suites; reproducible checks decide pass/fail gates.",
                    source="seed",
                ),
            ]
        )

    ensure_demo_user(db, "learner@devsim.demo", "Demo Student", "student", "Backend")
    ensure_demo_user(db, "faculty@devsim.demo", "Prof. Rivera", "faculty", "Backend")
    ensure_demo_user(db, "employer@devsim.demo", "Engineering Recruiter", "employer", "Full-Stack")
    ensure_demo_user(db, "mentor@devsim.demo", "Staff Engineer Mentor", "mentor", "Backend")
    db.commit()
