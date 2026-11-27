# DevSim — Backend Generation Specification & Feature Blueprint

> Authoritative specification to generate the **DevSim** production backend (FastAPI + PostgreSQL + Isolated Runner + Multi-Agent AI Orchestrator) supporting every existing frontend surface in [01_FRONTEND_ARCHITECTURE.md](file:///c:/Users/Divyansh%20Chaudhary/OneDrive/Desktop/Hackathon%20project/docs/01_FRONTEND_ARCHITECTURE.md) plus all production capabilities defined in the **DevSim Concept & Technical Report (Nov 2026)**.

---

## 1. Core Stack, Architectural Invariants & Principles

- **Recommended Runtime**: Python 3.12+, **FastAPI** (async), **Pydantic v2**, **SQLAlchemy 2.0 + Alembic** migrations, **PostgreSQL** (Supabase / managed Postgres), **Redis** + async job worker (`arq` or Celery) for long-running code execution & AI pipelines.
- **Auth & RBAC**: Verify **Supabase Auth JWT** (JWKS / HS256 secret on server only). Roles: `student`, `mentor`, `faculty`, `employer`, `admin`. Never trust client-supplied `user_id` or role claims.
- **Non-Negotiable Safety & Product Rules**:
  1. **Zero In-Process Code Execution**: Never `eval()`, `exec()`, or run untrusted learner code inside the FastAPI web/worker process. Forward all test/execution jobs over signed internal RPC/queue messages to isolated sandboxes.
  2. **Deterministic Tests Primary / AI Advisory Only**: Reproducible Vitest/Pytest suites and static AST rules own pass/fail check status and acceptance gating. LLM agents never override failing test suites.
  3. **Snapshot-Pinned Stale Prevention**: Every check run and every submitted Pull Request references an immutable `snapshot_id` + SHA-256 `content_hash`. Editing any workspace file invalidates readiness to submit until checks re-pass on the latest hash.
  4. **Anti-Overscoring & Fair Integrity Policy**: Expose evidence, confidence notes, and proposed competency weights transparently. Never auto-flag academic misconduct from telemetry alone; pair completion with the **Independent Engineering Challenge (Viva)**.

---

## 2. Features Required in Backend (Current UI + Needed Additions)

### Already Represented in Frontend Prototype (Must Back with Real APIs)
1. **Virtual Software Company & Onboarding (Section 4.1)**: Enroll users into simulated orgs (`NovaCart Engineering`), career tracks (`Backend`, `Full-Stack`, `Frontend`, `AI/ML`, `Data`, `DevOps`), departments, and active sprints (`Sprint 14: Fix Critical Checkout & Order-Service Issues`).
2. **Sprint Ticket State Machine**: Enforce valid transitions (`ready -> investigating -> review -> shipped`), story points, priorities (`P0–P2`), acceptance criteria, and multi-file repo initialization.
3. **Brownfield Simulation Lab Workspace**: Multi-file read/write boundaries (`editable` paths vs read-only test specs/harness), versioned workspace snapshots, unified diffs against seed base commit, and real test/terminal output streaming.
4. **7 Specialized AI Engineering Agents (Section 4.3)**: Dedicated orchestrator routing workspace context, logs, and diffs to `AI Project Manager`, `AI Technical Mentor` (strict Socratic mode), `AI Debugging Assistant`, `AI Senior Engineer / Reviewer`, `AI QA Engineer`, `AI Security Reviewer`, and `AI Career Evaluator`.
5. **Pull Request Lifecycle (`PR-101` & GitHub PRs)**: Idempotent PR creation per ticket/branch, inline review comments by severity (`blocker`, `suggestion`, `nit`), revision commits, and merge/approval workflow after verified tests.
6. **Engineering Readiness Engine (Section 4.4)**: Weighted competency aggregator (`Problem solving 20%`, `Debugging 20%`, `Code quality 15%`, `Testing 15%`, `System design 10%`, `Git & collaboration 10%`, `Security 5%`, `AI fluency 5%`) stored with formula version (`rubric_version`) and confidence/evidence links.
7. **Independent Engineering Challenge / Viva (Section 4.6)**: Post-submission comprehension verification generating contextual questions from the learner's actual git diff & edge cases, plus follow-up variation checks.
8. **Community Q&A + Mentor Sessions**: Track-tagged Q&A threads, peer/mentor replies, demo/live mentor office-hour slot booking.
9. **University Cohorts & Employer Assessments (Section 11)**: Cohort enrollments, institutional LMS/assignment tracking, aggregate competency gap analytics without exposing private telemetry, and employer-scoped candidate assessment sandboxes.

### Essential Backend-Only Additions Not Yet Live in Client Demo
- **Rate Limiting & Token Quotas**: Per-user & per-cohort limits on sandbox executions and LLM calls (`sliding window` via Redis).
- **Hidden Grader Overlay**: Inject private hidden regression test files only inside the isolated runner at grading time so learners cannot game visible unit specs.
- **Scenario Pack Registry**: Versioned catalog of seed repositories (`orders-api`, `checkout-service`, `billing-worker`, `auth-gateway` — including N+1 query bugs, unhandled promise rejections, validation gaps, JWT issues).
- **Exportable Verified Portfolio Links**: Cryptographically signed / public read-only portfolio slug (`portfolio_token`) sharing verified diffs, test pass receipts, Viva pass badge, and competency trend.
- **Webhook & Event Audit Log**: Immutable `audit_logs` recording snapshot hashes, runner exit codes, PR submissions, and GDPR/FERPA export/delete requests.

---

## 3. Relational PostgreSQL Schema (Report Section 8 + Extensions)

Generate Alembic migrations creating all tables below with UUID primary keys, `created_at` / `updated_at` timestamps, and foreign-key indexes:

1. **`users`**: `id`, `auth_provider_id` (Supabase sub), `email`, `display_name`, `role` (`student|mentor|faculty|employer|admin`), `selected_track`.
2. **`organizations`**: `id`, `name`, `kind` (`simulated_company|university|employer`), `settings_json`.
3. **`teams`**: `id`, `organization_id` (FK), `name`, `department` (`Backend`, `Frontend`, etc.).
4. **`projects`**: `id`, `organization_id` (FK), `slug`, `title`, `tech_stack_json`, `track`, `difficulty`.
5. **`sprints`**: `id`, `project_id` (FK), `sprint_number`, `title`, `goal`, `starts_at`, `ends_at`, `status`.
6. **`tickets`**: `id`, `sprint_id` (FK), `code` (`BUG-101`), `service_name` (`orders-api`), `priority`, `story_points`, `status` (`ready|investigating|review|shipped`), `acceptance_criteria_json`, `editable_paths_json`, `readonly_paths_json`, `is_active_scenario`.
7. **`repositories`**: `id`, `project_id` (FK), `ticket_id` (FK nullable), `template_git_url`, `base_commit_sha`, `hidden_grader_ref`, `runner_runtime` (`node20|python312|webcontainer`).
8. **`workspace_snapshots`**: `id`, `user_id` (FK), `ticket_id` (FK), `version` (int), `files_json` (JSONB or S3 pointer), `content_hash` (SHA-256), unique(`user_id`, `ticket_id`, `version`). *(Missing in earlier report summary; critical for stale detection & diffing.)*
9. **`submissions`**: `id`, `user_id` (FK), `ticket_id` (FK), `snapshot_id` (FK), `state` (`draft|checked|pr_open|approved|revision_requested`).
10. **`test_results`**: `id`, `snapshot_id` (FK), `snapshot_hash`, `runner_kind` (`webcontainer|sandbox_docker|static_ast`), `checker_version`, `status` (`queued|running|passed|failed|error|timeout`), `passed_count`, `failed_count`, `duration_ms`, `checks_json`, `terminal_log_uri`.
11. **`pull_requests`**: `id`, `submission_id` (FK), `user_id` (FK), `ticket_id` (FK), `pr_code` (`PR-101`), `snapshot_id` (FK), `run_id` (FK), `title`, `summary`, `reflection`, `diff_patch`, `github_pr_url` (nullable), `status` (`submitted|changes_requested|approved`), `idempotency_key` (unique).
12. **`code_reviews`**: `id`, `pull_request_id` (FK), `author_role` (`ai_senior_reviewer|ai_security_reviewer|human_mentor`), `file_path`, `line_number`, `severity` (`critical|warning|suggestion|praise`), `body`, `resolved` (bool).
13. **`ai_interactions`**: `id`, `user_id` (FK), `ticket_id` (FK), `snapshot_id` (FK nullable), `agent_role` (enum of 7 roles), `prompt_summary`, `response_json` (structured Socratic hints/questions), `tokens_used`, `latency_ms`.
14. **`viva_assessments`**: `id`, `pull_request_id` (FK), `user_id` (FK), `prompts_json`, `learner_responses_json`, `variation_snapshot_id` (FK nullable), `comprehension_status` (`pending|verified|needs_followup`), `evaluator_notes`.
15. **`skill_metrics`**: `id`, `user_id` (FK), `ticket_id` (FK), `dimension` (8 enum values), `evidence_type` (`test_run|pr_diff|reflection|viva`), `evidence_ref_id`, `raw_score` (0..100 or null if unassessed), `observed` (bool).
16. **`readiness_scores`**: `id`, `user_id` (FK), `rubric_version` (`v1-proposed-20-20-15-15-10-10-5-5`), `weights_json`, `dimension_scores_json`, `composite_score`, `assessed_dimensions_count`, `caveat_text`.
17. **`portfolios`**: `id`, `user_id` (FK), `public_slug` (unique), `is_public` (bool), `featured_pr_ids_json`, `career_summary`.
18. **`community_posts` & `mentor_bookings`**: `id`, `user_id`, `track`, `title`, `body`, `mentor_id`, `slot_start`, `status` (replaces demo P1 fixtures cleanly).
19. **`audit_logs`**: `id`, `actor_id`, `action`, `resource_type`, `resource_id`, `metadata_json`.

---

## 4. REST API Contract Specification (`/api/v1`)

| Domain | Method & Endpoint | Key Request / Response Behavior |
| :--- | :--- | :--- |
| **Onboarding** | `POST /onboarding/track` | Assign career track + create user org/team membership (`NovaCart Engineering`) + seed `Sprint 14`. |
| **Company/Sprint** | `GET /sprints/current` | Return org, active sprint, Kanban columns (`ready..shipped`), ticket cards with `editable_paths`. |
| **Ticket Lifecycle** | `POST /tickets/{ticket_id}/start` | Transition `ready -> investigating`, provision initial `workspace_snapshot` (`v1`), return file tree + seed `README.md`. |
| **Snapshot Save** | `POST /tickets/{ticket_id}/snapshots` | Validate path whitelist (`readonly_paths` cannot be mutated; reject 403), compute SHA-256 `content_hash`, store immutable `version = N + 1`. |
| **Run Tests** | `POST /snapshots/{snapshot_id}/runs` | Enqueue execution job to isolated sandbox/WebContainer; returns `202 Accepted` + `run_id`. Reject duplicate burst via rate limiter. |
| **Stream/Get Run** | `GET /runs/{run_id}` (and `GET /runs/{run_id}/stream` SSE) | Stream stdout/stderr logs cleanly; persist `checks_json` + exit state (`passed|failed|error|timeout`). |
| **Multi-Agent AI** | `POST /tickets/{ticket_id}/agents/{agent_role}` | Validate `agent_role` in 7 allowed roles; gather snapshot diff + latest run + ticket criteria; return structured advisory hints/reviews without mutating code. |
| **Submit PR** | `POST /tickets/{ticket_id}/prs` | Requires `Idempotency-Key` header, verified current `run_id` matching latest `snapshot_hash` (`409` if stale!), non-empty `title`/`summary`/`reflection`, creates `pull_requests` row, triggers `AI Senior Engineer` + `AI Security Reviewer` async reviews + moves ticket -> `review`. |
| **Viva Challenge** | `POST /prs/{pr_id}/viva/submit` | Accept learner defense answers & variation micro-fix; invoke `AI Career Evaluator` + deterministic checks to verify comprehension -> mark PR `approved`. |
| **Readiness Portfolio** | `GET /portfolio/me` & `GET /portfolio/{public_slug}` | Return 8 competency scores, exact formula weights, evidence receipts (PR diffs, test runs, Viva status), and `Not assessed` tags for uncovered areas. |
| **Cohorts / B2B** | `GET /faculty/cohorts/{cohort_id}` & `POST /employer/challenges` | Institutional RBAC: return anonymized or consented student task completion & competency distributions (never fake PII or uncalibrated misconduct telemetry). |

---

## 5. AI Orchestrator & Readiness Scoring Engine Spec

### 5.1 7-Agent Orchestration Rules (`app/services/orchestrator.py`)
Every AI call passes through a single orchestrator that strips secrets, wraps learner code inside XML delimiters (`<learner_code>` treated strictly as untrusted data to resist prompt injection), attaches exact `acceptance_criteria` + latest `test_results`, and enforces JSON output schemas:
- **`ai_project_manager`**: Scopes ticket priority, clarifies acceptance criteria ambiguities.
- **`ai_technical_mentor`**: **Socratic Mode Only** — must output progressive hints (`hint_level 1..4`) and guiding questions; forbidden from emitting full drop-in final solution blocks.
- **`ai_debugging_assistant`**: Parses stack traces / failing assertion diffs, pinpoints failing edge input scenarios.
- **`ai_senior_reviewer`**: Reviews PR diff for boundary guards, maintainability, complexity, and regression risks (`line_number`, `severity`, `comment`).
- **`ai_qa_engineer`**: Proposes missing unit/edge-case test assertions matching Vitest/Pytest conventions.
- **`ai_security_reviewer`**: Scans diffs for unsafe patterns (injection, missing validation, secret leaks, unbounded loops/pages).
- **`ai_career_evaluator`**: Synthesizes verified task evidence across PRs & Viva into structured strengths + next recommended scenario.

### 5.2 Readiness Calculation (`app/services/scoring.py`)
```python
WEIGHTS = {
    "problem_solving": 0.20, "debugging": 0.20,
    "code_quality": 0.15,    "testing": 0.15,
    "system_design": 0.10,   "git_collaboration": 0.10,
    "security": 0.05,        "ai_fluency": 0.05,
}
# Weighted average ONLY across dimensions marked observed=True; report coverage ratio (e.g. 5/8 dimensions assessed) + caveat metadata!
```
Never fabricate scores (`0` vs `Not assessed`) for dimensions a learner has not yet encountered in their completed sprints.

---

## 6. Target FastAPI Directory Layout & Generation Acceptance Tests

```text
backend/
├── alembic/                 # Database migrations
├── app/
│   ├── main.py              # FastAPI app, CORS, healthcheck, exception handlers
│   ├── core/                # config.py (Pydantic Settings), security.py (JWT/RBAC), rate_limit.py
│   ├── db/                  # session.py, base_models.py
│   ├── models/              # SQLAlchemy models matching Section 3 tables
│   ├── schemas/             # Pydantic request/response contracts
│   ├── api/v1/              # auth, sprints, snapshots, runs, agents, prs, viva, portfolio, faculty
│   └── services/
│       ├── orchestrator.py  # Gemini API client + 7 role system prompts + injection guard
│       ├── runner_client.py # Isolated sandbox dispatcher (queue/RPC + log retrieval)
│       └── scoring.py       # 8-weight readiness calculation & diff integrity check
└── tests/                   # Pytest async integration tests
```

**Mandatory Acceptance Tests to Include When Generating Backend**:
1. Reject mutating `readonly_paths` (`pagination.test.ts` / `README.md`) with `HTTP 403`.
2. Creating snapshot `v2` after `run-v1` invalidates `can_submit_pr`; `POST /prs` must return `HTTP 409 Conflict (stale_snapshot)` until checks rerun against `v2`'s `content_hash`.
3. Submitting `POST /prs` twice with same `Idempotency-Key` returns `200/201` for the exact same `PR-101` record without duplicating reviews or metrics.
4. `BUG-101` seed passes `1/6` (5 fail) in runner; corrected `(safePage - 1) * pageSize` with `Math.max(1, Math.floor(page))` passes `6/6` and updates `readiness_scores` only for observed sprint dimensions.
