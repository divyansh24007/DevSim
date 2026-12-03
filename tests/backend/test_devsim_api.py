"""End-to-end automated verification tests for the DevSim FastAPI backend."""

from collections.abc import Generator
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from src.backend.core.config import get_settings
from src.backend.core.rate_limit import rate_limiter
from src.backend.db.seed import BUG_101_SEED_FILES, seed_database
from src.backend.db.session import Base, get_db, make_engine
from src.backend.main import create_app


FIXED_PAGINATION_TS = """export interface PaginationResult {
  safePage: number;
  offset: number;
  limit: number;
}

export function calculatePaginationOffset(page: number, pageSize: number): PaginationResult {
  const safePage = Math.max(1, Math.floor(page));
  const offset = (safePage - 1) * pageSize;
  return { safePage, offset, limit: pageSize };
}
"""


@pytest.fixture()
def client(tmp_path) -> Generator[TestClient, None, None]:
    """Provide an isolated SQLite-backed FastAPI TestClient per test."""
    db_file = tmp_path / "test_devsim.db"
    test_engine = make_engine(f"sqlite:///{db_file}")
    TestingSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=test_engine)

    db = TestingSession()
    try:
        seed_database(db)
    finally:
        db.close()

    def override_get_db() -> Generator[Session, None, None]:
        session = TestingSession()
        try:
            yield session
        finally:
            session.close()

    rate_limiter.reset()
    app = create_app()
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    test_engine.dispose()


def _auth_header(client: TestClient, role: str = "student") -> dict[str, str]:
    resp = client.post("/api/v1/auth/demo", json={"role": role, "selected_track": "Backend"})
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_and_auth_guards(client: TestClient):
    assert client.get("/healthz").json()["status"] == "ok"
    assert client.get("/api/v1/healthz").json()["status"] == "ok"
    spa = client.get("/")
    assert spa.status_code == 200
    assert "DEV SIM" in spa.text
    assert client.get("/two26/app.js").status_code == 200
    assert client.get("/api/v1/sprints/current").status_code == 401

    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "new.dev@uni.edu", "display_name": "Alex Chen", "password": "StrongPassword123"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/auth/me", headers=headers).json()["email"] == "new.dev@uni.edu"

    # RBAC blocks students from faculty/employer privileged endpoints
    assert client.get("/api/v1/faculty/cohorts", headers=headers).status_code == 403
    assert (
        client.post(
            "/api/v1/employer/challenges",
            headers=headers,
            json={"title": "Auth bypass test", "service_name": "auth-gw", "acceptance_criteria": ["Check token"]},
        ).status_code
        == 403
    )


def test_full_bug_101_workflow_stale_gate_pr_viva_and_readiness(client: TestClient):
    headers = _auth_header(client, "student")

    # 1. Start Sprint 14 BUG-101
    sprint = client.get("/api/v1/sprints/current", headers=headers).json()
    assert sprint["organization"] == "DevSim Practice Tracks"
    assert len(sprint["tickets"]) == 6

    start_resp = client.post("/api/v1/tickets/BUG-101/start", headers=headers)
    assert start_resp.status_code == 200
    data = start_resp.json()
    assert data["status"] == "investigating"
    assert data["latest_run"]["passed_count"] == 1
    assert data["latest_run"]["failed_count"] == 5

    # 2. Enforce readonly spec protection & path traversal blocks
    bad_edit = client.post(
        "/api/v1/tickets/BUG-101/snapshots",
        headers=headers,
        json={"files": {"src/services/pagination.test.ts": "// tampered test"}},
    )
    assert bad_edit.status_code == 403

    bad_ctrl = client.post(
        "/api/v1/tickets/BUG-101/snapshots",
        headers=headers,
        json={"files": {"src/routes/ordersController.ts": "// tampered controller"}},
    )
    assert bad_ctrl.status_code == 403

    traversal = client.post(
        "/api/v1/tickets/BUG-101/snapshots",
        headers=headers,
        json={"files": {"../secrets.txt": "leak"}},
    )
    assert traversal.status_code == 403

    # 3. Save fixed code -> v2 -> verify stale gate rejects old run_id -> rerun -> 6/6 pass
    snap_v2 = client.post(
        "/api/v1/tickets/BUG-101/snapshots",
        headers=headers,
        json={"files": {"src/services/pagination.ts": FIXED_PAGINATION_TS}},
    )
    assert snap_v2.status_code == 201
    v2_id = snap_v2.json()["id"]

    stale_pr = client.post(
        "/api/v1/tickets/BUG-101/prs",
        headers={**headers, "Idempotency-Key": "idem-stale-check"},
        json={
            "snapshot_id": v2_id,
            "run_id": data["latest_run"]["id"],
            "title": "Fix pagination",
            "summary": "Floored and clamped page bounds cleanly.",
            "reflection": "Flooring before clamping handles negative fractions properly.",
        },
    )
    assert stale_pr.status_code == 409

    rerun = client.post(f"/api/v1/snapshots/{v2_id}/runs", headers=headers)
    assert rerun.status_code == 201
    run_v2 = rerun.json()
    assert run_v2["status"] == "passed"
    assert run_v2["passed_count"] == 6
    assert run_v2["failed_count"] == 0

    # Verify SSE stream returns completion event cleanly
    sse = client.get(f"/api/v1/runs/{run_v2['id']}/stream", headers=headers)
    assert sse.status_code == 200
    assert "event: done" in sse.text
    assert '"passed": 6' in sse.text

    # 4. Submit idempotent PR (PR-101) + confirm idempotency retry
    pr_payload = {
        "snapshot_id": v2_id,
        "run_id": run_v2["id"],
        "title": "fix(orders-api): floor before clamping and compute 1-based offset",
        "summary": "Normalized fractional pages via Math.floor prior to Math.max lower-bound clamping.",
        "reflection": "Flooring first ensures negative fractions round down before clamping to 1, preventing invalid negative slice offsets.",
    }
    pr_resp_1 = client.post(
        "/api/v1/tickets/BUG-101/prs",
        headers={**headers, "Idempotency-Key": "idem-pr-101"},
        json=pr_payload,
    )
    assert pr_resp_1.status_code == 201
    pr1 = pr_resp_1.json()
    assert pr1["pr_code"] == "PR-101"
    assert pr1["check_state"] == "Checks passed"
    assert len(pr1["reviews"]) == 2

    pr_resp_2 = client.post(
        "/api/v1/tickets/BUG-101/prs",
        headers={**headers, "Idempotency-Key": "idem-pr-101"},
        json=pr_payload,
    )
    assert pr_resp_2.json()["id"] == pr1["id"]

    # Resolve automated senior engineering review comment
    rev_id = pr1["reviews"][0]["id"]
    resolved_rev = client.post(f"/api/v1/prs/PR-101/reviews/{rev_id}/resolve", headers=headers)
    assert resolved_rev.status_code == 200
    assert resolved_rev.json()["resolved"] is True

    # 5. Readiness portfolio scores ONLY observed dimensions & hides unassessed ones cleanly
    port_before = client.get("/api/v1/portfolio/me", headers=headers).json()
    assert port_before["assessed_dimensions"] == 5
    deferred = [d for d in port_before["dimensions"] if d["dimension"] == "System design"][0]
    assert deferred["observed"] is False
    assert deferred["score"] is None

    # 6. Viva submission verifies comprehension -> transitions BUG-101 to shipped & adds AI fluency
    viva = client.post(
        "/api/v1/prs/PR-101/viva/submit",
        headers=headers,
        json={
            "responses": [
                {"prompt": "Why floor before clamp?", "answer": "So fractional inputs like -0.5 normalize cleanly to integer bounds before Math.max(1, ...) clamping."},
                {"prompt": "Negative offset hazard?", "answer": "In JavaScript slice, a negative offset slices from array tail instead of raising an error."},
            ]
        },
    )
    assert viva.status_code == 200
    assert viva.json()["comprehension_status"] == "verified"
    assert viva.json()["ticket_status"] == "shipped"

    port_after = client.get("/api/v1/portfolio/me", headers=headers).json()
    assert port_after["assessed_dimensions"] == 6
    assert port_after["composite_score"] > 90
    assert port_after["latest_viva"]["comprehension_status"] == "verified"


def test_seven_ai_roles_privacy_rbac_and_rate_limit(client: TestClient):
    stu_hdr = _auth_header(client, "student")
    fac_hdr = _auth_header(client, "faculty")
    emp_hdr = _auth_header(client, "employer")

    client.post("/api/v1/tickets/BUG-101/start", headers=stu_hdr)

    # All 7 specialized AI roles respond cleanly; Socratic mentor omits drop-in copy-paste function
    roles = client.get("/api/v1/mentors").json()
    assert len(roles) == 7
    for r in roles:
        res = client.post(f"/api/v1/tickets/BUG-101/agents/{r['id']}", headers=stu_hdr, json={"question": "Why does page 2 offset break?"})
        assert res.status_code == 200
        assert "page 2 offset break" in res.json()["guidance"]
        if r["id"] == "ai_technical_mentor":
            assert "export function calculatePaginationOffset" not in res.json()["guidance"]

    # Public portfolio opt-in toggle & privacy enforcement
    priv = client.get("/api/v1/portfolio/me", headers=stu_hdr).json()
    assert client.get(f"/api/v1/portfolio/{priv['public_slug']}").status_code == 404
    client.patch("/api/v1/portfolio/me", headers=stu_hdr, json={"is_public": True, "headline": "Verified Engineer"})
    assert client.get(f"/api/v1/portfolio/{priv['public_slug']}").json()["headline"] == "Verified Engineer"

    # Faculty & Employer authorized flows + Community/Mentor + GDPR export
    assert client.get("/api/v1/faculty/cohorts", headers=fac_hdr).status_code == 200
    assert (
        client.post(
            "/api/v1/employer/challenges",
            headers=emp_hdr,
            json={"title": "Fix idempotency timeout", "service_name": "checkout", "acceptance_criteria": ["Retry safely"]},
        ).status_code
        == 201
    )
    assert client.get("/api/v1/users/me/export", headers=stu_hdr).status_code == 200

    # Rate limit enforcement check
    limit = get_settings().rate_limit_per_min
    rate_limiter.reset()
    for _ in range(limit):
        assert client.post("/api/v1/tickets/BUG-101/agents/ai_project_manager", headers=stu_hdr, json={}).status_code == 200
    assert client.post("/api/v1/tickets/BUG-101/agents/ai_project_manager", headers=stu_hdr, json={}).status_code == 429

    # Community Q&A & Mentor bookings work cleanly
    assert client.post(
        "/api/v1/community/posts",
        headers=stu_hdr,
        json={"track": "Backend", "title": "Negative slice offsets", "body": "Why clamp to 1 after flooring?"},
    ).status_code == 201
    assert len(client.get("/api/v1/community/posts?track=Backend").json()) >= 2
    assert client.post(
        "/api/v1/mentors/bookings",
        headers=stu_hdr,
        json={"mentor_name": "Staff Engineer Mentor", "topic": "BUG-101 edge cases"},
    ).status_code == 201
    assert len(client.get("/api/v1/mentors/bookings", headers=stu_hdr).json()) == 1

    # Confirm reset restores ready status and fresh seed starts at 1/6 checks
    reset_out = client.post("/api/v1/tickets/BUG-101/reset", headers=stu_hdr).json()
    assert reset_out["reset"] is True
    assert reset_out["status"] == "ready"
    restarted = client.post("/api/v1/tickets/BUG-101/start", headers=stu_hdr).json()
    assert restarted["latest_run"]["passed_count"] == 1
    assert restarted["snapshot"]["files"] == BUG_101_SEED_FILES

    # GDPR delete removes caller and invalidates old token cleanly
    assert client.delete("/api/v1/users/me", headers=stu_hdr).json()["deleted"] is True
    assert client.get("/api/v1/auth/me", headers=stu_hdr).status_code == 401


def test_readiness_probe_request_id_and_behavioral_checker(client: TestClient):
    ready = client.get("/api/v1/readyz")
    assert ready.status_code == 200
    assert ready.json()["database"] == "connected"
    assert "X-Request-ID" in ready.headers

    from src.backend.services.checker import run_bug_101_static_checks

    bad_round = {
        "src/services/pagination.ts": (
            "export function calculatePaginationOffset(page: number, pageSize: number) {\n"
            "  const safePage = Math.max(1, Math.round(page));\n"
            "  const offset = (safePage - 1) * pageSize;\n"
            "  return { safePage, offset, limit: pageSize };\n"
            "}\n"
        )
    }
    res = run_bug_101_static_checks(bad_round, bad_round)
    assert res["status"] == "failed"
    floor_chk = next(c for c in res["checks"] if c["id"] == "normalizes_page_to_integer")
    assert floor_chk["status"] == "failed"


def test_codelab2_projects_sandbox_git_zip_security_and_isolation(client: TestClient):
    import base64
    import io
    import zipfile

    stu_hdr = _auth_header(client, "student")
    other_reg = client.post(
        "/api/v1/auth/register",
        json={"email": "peer2@devsim.demo", "display_name": "Peer Two", "password": "strongpassword123"},
    )
    assert other_reg.status_code == 201
    other_hdr = {"Authorization": f"Bearer {other_reg.json()['access_token']}"}

    caps = client.get("/api/v1/runtime/capabilities")
    assert caps.status_code == 200
    assert caps.json()["runtimes"]["python"] is True

    created = client.post(
        "/api/v1/projects",
        headers=stu_hdr,
        json={"name": "Order Engine", "template": "python-api"},
    )
    assert created.status_code == 201
    pid = created.json()["project"]["id"]

    # Cross-user isolation
    assert client.get(f"/api/v1/projects/{pid}", headers=other_hdr).status_code == 404

    # Path traversal blocked
    assert client.post(f"/api/v1/projects/{pid}/files", headers=stu_hdr, json={"path": "../secret.txt", "content": "x"}).status_code == 403

    # Real isolated Python execution does not leak DEVSIM_JWT_SECRET and supports stdin
    client.post(
        f"/api/v1/projects/{pid}/files",
        headers=stu_hdr,
        json={"path": "check_env.py", "content": "import os, sys\nline = sys.stdin.readline().strip()\nprint(line, 'LEAK' if 'DEVSIM_JWT_SECRET' in os.environ else 'CLEAN')\n"},
    )
    exec_res = client.post(
        f"/api/v1/projects/{pid}/execute",
        headers=stu_hdr,
        json={"command": "python", "entry_point": "check_env.py", "stdin": "HELLO_STDIN\n"},
    )
    assert exec_res.status_code == 200
    assert exec_res.json()["exit_code"] == 0
    assert "HELLO_STDIN CLEAN" in exec_res.json()["stdout"]

    # Real unittest execution
    test_res = client.post(f"/api/v1/projects/{pid}/execute", headers=stu_hdr, json={"command": "unittest"})
    assert test_res.status_code == 200
    assert test_res.json()["exit_code"] == 0

    # Git diff, commit, branch, and evaluation
    git_before = client.get(f"/api/v1/projects/{pid}/git", headers=stu_hdr).json()
    assert "check_env.py" in git_before["modified_files"]
    assert client.post(f"/api/v1/projects/{pid}/git/commit", headers=stu_hdr, json={"message": "feat: add env check"}).status_code == 201
    assert client.post(f"/api/v1/projects/{pid}/git/branch", headers=stu_hdr, json={"branch": "feat/tests"}).json()["branch"] == "feat/tests"
    eval_res = client.post(f"/api/v1/projects/{pid}/evaluate", headers=stu_hdr).json()
    assert any(d["category"] == "Correctness" and d["score"] == 90 for d in eval_res["dimensions"])

    # Malicious ZIP traversal rejected
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("../../evil.py", "print(1)")
    bad_zip = base64.b64encode(buf.getvalue()).decode()
    assert client.post("/api/v1/projects/import/zip", headers=stu_hdr, json={"filename": "bad.zip", "content_base64": bad_zip}).status_code == 403

    # Workspace settings persistence
    patched = client.patch("/api/v1/workspace/settings", headers=stu_hdr, json={"font_size": 15, "ai_mode": "developer"})
    assert patched.status_code == 200
    assert patched.json()["font_size"] == 15
    assert patched.json()["ai_mode"] == "developer"

    # Multi-language detection and templates (Go, Rust, C++, SQL)
    from src.backend.services.sandbox_runner import detect_language
    for fname, expected_lang in [
        ("main.go", "go"), ("src/main.rs", "rust"), ("app.cpp", "cpp"), ("Main.java", "java"),
        ("Program.cs", "csharp"), ("app.rb", "ruby"), ("index.php", "php"), ("run.kt", "kotlin"),
        ("App.swift", "swift"), ("build.sh", "shell"), ("schema.sql", "sql"), ("Dockerfile", "dockerfile"),
    ]:
        assert detect_language(fname) == expected_lang

    for tpl in ("cpp-starter", "go-starter", "rust-starter", "sql-starter", "web-starter", "prob-pagination", "prob-rate-limiter", "prob-lru-cache", "prob-log-parser", "prob-webhook-hmac"):
        r = client.post("/api/v1/projects", headers=stu_hdr, json={"name": f"Test {tpl}", "template": tpl})
        assert r.status_code == 201
        if tpl == "prob-rate-limiter":
            pid_lim = r.json()["project"]["id"]
            # Starter code intentionally fails unittest until fixed
            fail_run = client.post(f"/api/v1/projects/{pid_lim}/execute", headers=stu_hdr, json={"command": "unittest"})
            assert fail_run.json()["exit_code"] != 0


def test_auth_lifecycle_verification_reset_onboarding_telemetry_backup_and_pages(client: TestClient):
    # Register, verify email, onboard, password reset, logout revocation
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "fullflow@devsim.dev", "display_name": "Full Flow", "password": "Password123!"},
    )
    assert reg.status_code == 201
    tok = reg.json()["access_token"]
    hdr = {"Authorization": f"Bearer {tok}"}

    vreq = client.post("/api/v1/auth/verify-email/request", headers=hdr)
    assert vreq.status_code == 200
    vtok = vreq.json()["verification_token"]
    vconf = client.post("/api/v1/auth/verify-email/confirm", headers=hdr, json={"token": vtok})
    assert vconf.status_code == 200
    assert vconf.json()["email_verified"] is True

    ob = client.post("/api/v1/onboarding/complete", headers=hdr, json={"selected_track": "Full-Stack", "goal": "Ship APIs"})
    assert ob.status_code == 200
    assert ob.json()["onboarding_completed"] is True

    # Logout revokes JWT immediately
    assert client.post("/api/v1/auth/logout", headers=hdr).status_code == 200
    assert client.get("/api/v1/auth/me", headers=hdr).status_code == 401

    # Password reset flow
    pr_req = client.post("/api/v1/auth/password-reset/request", json={"email": "fullflow@devsim.dev"})
    assert pr_req.status_code == 200
    rtok = pr_req.json()["reset_token"]
    assert client.post("/api/v1/auth/password-reset/confirm", json={"token": rtok, "new_password": "NewPassword456!"}).status_code == 200
    assert client.post("/api/v1/auth/login", json={"email": "fullflow@devsim.dev", "password": "Password123!"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "fullflow@devsim.dev", "password": "NewPassword456!"}).status_code == 200

    # Telemetry & Error tracking + Admin backup RBAC
    assert client.post("/api/v1/telemetry/events", json={"event_name": "page_view", "path": "/"}).status_code == 201
    assert client.post("/api/v1/telemetry/errors", json={"source": "frontend", "message": "Test error", "path": "/"}).status_code == 201
    adm_hdr = _auth_header(client, "admin")
    assert client.get("/api/v1/admin/backup", headers=_auth_header(client, "student")).status_code == 403
    bkp = client.get("/api/v1/admin/backup", headers=adm_hdr)
    assert bkp.status_code == 200
    assert bkp.json()["counts"]["users"] >= 1

    # Static pages + Custom 404 HTML
    for route in ("/login", "/privacy", "/terms"):
        assert client.get(route).status_code == 200
    not_found_html = client.get("/does-not-exist-xyz", headers={"Accept": "text/html"})
    assert not_found_html.status_code == 404
    assert "404" in not_found_html.text


def test_ide_replace_git_staging_discard_revert_and_ai_roles(client: TestClient):
    stu_hdr = _auth_header(client, "student")
    created = client.post(
        "/api/v1/projects",
        headers=stu_hdr,
        json={"name": "IDE Test Project", "template": "python-api"},
    )
    assert created.status_code == 201
    pid = created.json()["project"]["id"]

    # Create two files for search/replace and partial git staging tests
    assert client.post(
        f"/api/v1/projects/{pid}/files",
        headers=stu_hdr,
        json={"path": "alpha.py", "content": "def greet():\n    return 'hello world'\n"},
    ).status_code in (200, 201)
    assert client.post(
        f"/api/v1/projects/{pid}/files",
        headers=stu_hdr,
        json={"path": "beta.py", "content": "MSG = 'hello world'\n"},
    ).status_code in (200, 201)

    # Replace across project
    rep = client.post(
        f"/api/v1/projects/{pid}/replace",
        headers=stu_hdr,
        json={
            "query": "hello",
            "replace": "hi",
            "case_sensitive": True,
            "whole_word": True,
            "use_regex": False,
        },
    )
    assert rep.status_code == 200
    rep_data = rep.json()
    assert rep_data["replacements"] >= 2
    assert "alpha.py" in rep_data["changed_files"]
    assert "beta.py" in rep_data["changed_files"]

    # Git status should list untracked files and head_files
    git_status = client.get(f"/api/v1/projects/{pid}/git", headers=stu_hdr)
    assert git_status.status_code == 200
    gs = git_status.json()
    assert "head_files" in gs
    assert "alpha.py" in gs["untracked"]
    assert "beta.py" in gs["untracked"]

    # Partial staging: commit only alpha.py
    commit1 = client.post(
        f"/api/v1/projects/{pid}/git/commit",
        headers=stu_hdr,
        json={"message": "Add alpha only", "paths": ["alpha.py"]},
    )
    assert commit1.status_code == 201
    sha1 = commit1.json()["commit_sha"]

    git_after = client.get(f"/api/v1/projects/{pid}/git", headers=stu_hdr).json()
    assert "alpha.py" in git_after["head_files"]
    assert "alpha.py" not in git_after["untracked"]
    assert "beta.py" in git_after["untracked"]

    def _file_map():
        detail = client.get(f"/api/v1/projects/{pid}", headers=stu_hdr).json()
        return {f["path"]: f["content"] for f in detail["files"]}

    # Modify alpha.py then discard it back to HEAD
    assert client.post(
        f"/api/v1/projects/{pid}/files",
        headers=stu_hdr,
        json={"path": "alpha.py", "content": "# corrupted\n"},
    ).status_code == 200
    disc = client.post(f"/api/v1/projects/{pid}/git/discard", headers=stu_hdr, json={"path": "alpha.py"})
    assert disc.status_code == 200
    assert "hi world" in _file_map()["alpha.py"]

    # Discard untracked beta.py -> deletes it
    disc_beta = client.post(f"/api/v1/projects/{pid}/git/discard", headers=stu_hdr, json={"path": "beta.py"})
    assert disc_beta.status_code == 200
    assert "beta.py" not in _file_map()

    # Commit another change and test git revert
    assert client.post(
        f"/api/v1/projects/{pid}/files",
        headers=stu_hdr,
        json={"path": "alpha.py", "content": "def greet():\n    return 'v2'\n"},
    ).status_code == 200
    commit2 = client.post(
        f"/api/v1/projects/{pid}/git/commit",
        headers=stu_hdr,
        json={"message": "Update alpha to v2", "paths": ["alpha.py"]},
    )
    assert commit2.status_code == 201
    rev = client.post(f"/api/v1/projects/{pid}/git/revert", headers=stu_hdr, json={"commit_sha": sha1})
    assert rev.status_code == 200
    assert "hi world" in _file_map()["alpha.py"]

    # AI assist with role + tests/docs actions
    ai_res = client.post(
        f"/api/v1/projects/{pid}/ai/assist",
        headers=stu_hdr,
        json={
            "action": "tests",
            "agent_role": "ai_qa_engineer",
            "active_file": "alpha.py",
        },
    )
    assert ai_res.status_code == 200
    ai_data = ai_res.json()
    assert ai_data["agent_role"] == "ai_qa_engineer"
    assert isinstance(ai_data["guidance"], str) and len(ai_data["guidance"]) > 0
    assert "unittest" in ai_data["suggested_code"]

