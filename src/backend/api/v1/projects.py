"""DevSim Code Lab multi-project workspace, file CRUD, isolated execution, Git, import & AI routes."""

import base64
from datetime import datetime, timezone
import hashlib
import json
import re
from fastapi import APIRouter, Depends, HTTPException, Query, status
import httpx
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from src.backend.core.config import get_settings
from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import get_current_user
from src.backend.db.models import (
    AuditLog,
    ProjectCommit,
    ProjectExecution,
    ProjectFile,
    User,
    UserWorkspaceSettings,
    WorkspaceProject,
)
from src.backend.db.seed import BUG_101_SEED_FILES
from src.backend.db.session import get_db
from src.backend.schemas.workspace_v2 import (
    ExecuteProjectRequest,
    FileRenameRequest,
    FileUpsertRequest,
    GithubImportRequest,
    GitBranchRequest,
    GitCommitRequest,
    GitPathActionRequest,
    GitRevertRequest,
    ProjectAiAssistRequest,
    ProjectCreateRequest,
    ProjectReplaceRequest,
    WorkspaceSettingsPatch,
    ZipImportRequest,
)
from src.backend.services.checker import compute_unified_diff
from src.backend.services.sandbox_runner import (
    analyze_project_files,
    detect_language,
    execute_in_sandbox,
    extract_zip_safely,
    fetch_github_repo_files,
    get_runtime_capabilities,
    normalize_project_path,
)

router = APIRouter(tags=["code lab"])

TEMPLATES: dict[str, dict[str, str]] = {
    "python-api": {
        "main.py": (
            "def normalize_page(page: float, page_size: int = 10) -> dict:\n"
            "    \"\"\"Normalize 1-indexed page numbers and compute slice offset.\"\"\"\n"
            "    import math\n"
            "    safe_page = max(1, math.floor(page))\n"
            "    offset = (safe_page - 1) * page_size\n"
            "    return {\"safe_page\": safe_page, \"offset\": offset, \"limit\": page_size}\n\n"
            "if __name__ == \"__main__\":\n"
            "    print(normalize_page(2.9, 10))\n"
        ),
        "test_main.py": (
            "import unittest\n"
            "from main import normalize_page\n\n"
            "class TestPagination(unittest.TestCase):\n"
            "    def test_fractional_and_negative(self):\n"
            "        self.assertEqual(normalize_page(2.9, 10)[\"offset\"], 10)\n"
            "        self.assertEqual(normalize_page(-3, 10)[\"safe_page\"], 1)\n"
            "        self.assertEqual(normalize_page(1, 10)[\"offset\"], 0)\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Python Engineering Starter\n\nEdit `main.py` and run `python` or `unittest` in the isolated sandbox.\n",
    },
    "node-cli": {
        "index.js": "export function greet(name) {\n  return `Hello, ${name || 'Engineer'}!`;\n}\nconsole.log(greet('DevSim'));\n",
        "index.test.js": "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { greet } from './index.js';\n\ntest('greets engineer', () => {\n  assert.equal(greet('Ada'), 'Hello, Ada!');\n});\n",
        "package.json": '{\n  "name": "devsim-node-starter",\n  "type": "module",\n  "scripts": {\n    "test": "node --test"\n  }\n}\n',
    },
    "ts-pagination": dict(BUG_101_SEED_FILES),
    "cpp-starter": {
        "main.cpp": (
            "#include <iostream>\n"
            "#include <vector>\n"
            "#include <algorithm>\n\n"
            "int main() {\n"
            "  std::vector<int> nums = {42, 7, 19, 3, 25};\n"
            "  std::sort(nums.begin(), nums.end());\n"
            "  for (int n : nums) std::cout << n << \" \";\n"
            "  std::cout << std::endl;\n"
            "  return 0;\n"
            "}\n"
        ),
        "README.md": "# C++17 Workspace\n\nUses `g++ -std=c++17` when available on the execution runner.\n",
    },
    "c-starter": {
        "main.c": (
            "#include <stdio.h>\n\n"
            "int clamp_page(int page) {\n"
            "  return page < 1 ? 1 : page;\n"
            "}\n\n"
            "int main(void) {\n"
            "  printf(\"safePage=%d\\n\", clamp_page(-2));\n"
            "  return 0;\n"
            "}\n"
        ),
        "README.md": "# C Workspace\n\nUses `gcc` when available on the execution runner.\n",
    },
    "java-starter": {
        "Main.java": (
            "import java.util.List;\n\n"
            "public class Main {\n"
            "  public static int clampPage(int page) {\n"
            "    return Math.max(1, page);\n"
            "  }\n"
            "  public static void main(String[] args) {\n"
            "    System.out.println(\"Safe page: \" + clampPage(0));\n"
            "  }\n"
            "}\n"
        ),
        "README.md": "# Java Workspace\n\nCompiles with `javac` and runs via `java Main` when JDK is installed.\n",
    },
    "go-starter": {
        "main.go": (
            "package main\n\n"
            "import \"fmt\"\n\n"
            "func clampPage(p int) int {\n"
            "\tif p < 1 {\n"
            "\t\treturn 1\n"
            "\t}\n"
            "\treturn p\n"
            "}\n\n"
            "func main() {\n"
            "\tfmt.Println(\"safePage:\", clampPage(-5))\n"
            "}\n"
        ),
        "go.mod": "module devsim/starter\n\ngo 1.22\n",
        "README.md": "# Go Workspace\n\nRuns via `go run` when Go toolchain is installed.\n",
    },
    "rust-starter": {
        "src/main.rs": (
            "fn clamp_page(page: i32) -> i32 {\n"
            "    page.max(1)\n"
            "}\n\n"
            "fn main() {\n"
            "    println!(\"safe_page = {}\", clamp_page(0));\n"
            "}\n"
        ),
        "Cargo.toml": "[package]\nname = \"devsim-rust-starter\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
        "README.md": "# Rust Workspace\n\nCompiles with `rustc` when Rust toolchain is installed.\n",
    },
    "ruby-starter": {
        "main.rb": "def clamp_page(page)\n  [page.floor, 1].max\nend\n\nputs \"safe_page=#{clamp_page(2.9)}\"\n",
    },
    "php-starter": {
        "index.php": "<?php\nfunction clamp_page(float $page): int {\n  return max(1, (int) floor($page));\n}\necho 'safe_page=' . clamp_page(2.9) . PHP_EOL;\n",
    },
    "sql-starter": {
        "schema.sql": (
            "CREATE TABLE orders (\n"
            "  id SERIAL PRIMARY KEY,\n"
            "  customer_id INT NOT NULL,\n"
            "  total_cents INT NOT NULL,\n"
            "  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n"
            ");\n\n"
            "CREATE INDEX idx_orders_customer_created ON orders (customer_id, created_at DESC);\n"
        ),
        "queries.sql": (
            "-- Keyset pagination query avoiding slow OFFSET scans\n"
            "SELECT id, total_cents, created_at\n"
            "FROM orders\n"
            "WHERE customer_id = 42 AND id < 1000\n"
            "ORDER BY id DESC\n"
            "LIMIT 20;\n"
        ),
    },
    "web-starter": {
        "index.html": "<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <title>DevSim Web Starter</title>\n  <link rel=\"stylesheet\" href=\"styles.css\" />\n</head>\n<body>\n  <main id=\"app\"><h1>DevSim Web Workspace</h1></main>\n  <script src=\"app.js\"></script>\n</body>\n</html>\n",
        "styles.css": "body { font-family: system-ui, sans-serif; background: #0d1715; color: #e5ece9; padding: 2rem; }\n",
        "app.js": "console.log('Web workspace initialized');\n",
    },
    "prob-pagination": {
        "main.py": (
            "# PROBLEM: Fix pagination normalization and 1-based offset computation\n"
            "import math\n\n"
            "def normalize_page(page: float, page_size: int = 10) -> dict:\n"
            "    # BUG: does not floor fractional pages or clamp < 1, and skips (safe_page - 1)\n"
            "    offset = page * page_size\n"
            "    return {\"safe_page\": page, \"offset\": offset, \"limit\": page_size}\n"
        ),
        "test_main.py": (
            "import unittest\n"
            "from main import normalize_page\n\n"
            "class TestPaginationProblem(unittest.TestCase):\n"
            "    def test_floor_before_clamp(self):\n"
            "        self.assertEqual(normalize_page(2.9, 10), {\"safe_page\": 2, \"offset\": 10, \"limit\": 10})\n"
            "        self.assertEqual(normalize_page(-0.4, 10), {\"safe_page\": 1, \"offset\": 0, \"limit\": 10})\n"
            "    def test_bounds_and_first_page(self):\n"
            "        self.assertEqual(normalize_page(0, 10), {\"safe_page\": 1, \"offset\": 0, \"limit\": 10})\n"
            "        self.assertEqual(normalize_page(-3, 10), {\"safe_page\": 1, \"offset\": 0, \"limit\": 10})\n"
            "        self.assertEqual(normalize_page(1, 10), {\"safe_page\": 1, \"offset\": 0, \"limit\": 10})\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Problem: Pagination Bounds & Offset\n\nRun Tests (`unittest`) to see failing assertions, then fix `normalize_page` in `main.py`.\n",
    },
    "prob-rate-limiter": {
        "limiter.py": (
            "# PROBLEM: Implement a sliding-window rate limiter\n"
            "class SlidingWindowLimiter:\n"
            "    def __init__(self, max_requests: int, window_sec: float):\n"
            "        self.max_requests = max_requests\n"
            "        self.window_sec = window_sec\n"
            "        self.hits = {}\n\n"
            "    def allow(self, client_id: str, now_sec: float) -> bool:\n"
            "        # BUG: never evicts timestamps older than now_sec - window_sec\n"
            "        bucket = self.hits.setdefault(client_id, [])\n"
            "        if len(bucket) >= self.max_requests:\n"
            "            return False\n"
            "        bucket.append(now_sec)\n"
            "        return True\n"
        ),
        "test_limiter.py": (
            "import unittest\n"
            "from limiter import SlidingWindowLimiter\n\n"
            "class TestSlidingWindow(unittest.TestCase):\n"
            "    def test_evicts_expired_requests(self):\n"
            "        lim = SlidingWindowLimiter(max_requests=2, window_sec=10.0)\n"
            "        self.assertTrue(lim.allow(\"u1\", 1.0))\n"
            "        self.assertTrue(lim.allow(\"u1\", 2.0))\n"
            "        self.assertFalse(lim.allow(\"u1\", 3.0))\n"
            "        self.assertTrue(lim.allow(\"u1\", 11.5))\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Problem: Sliding-Window Rate Limiter\n\nEvict timestamps `<= now_sec - window_sec` before checking quota in `limiter.py`.\n",
    },
    "prob-lru-cache": {
        "cache.py": (
            "# PROBLEM: Preserve LRU recency on get() and enforce capacity eviction\n"
            "from collections import OrderedDict\n\n"
            "class LRUCache:\n"
            "    def __init__(self, capacity: int):\n"
            "        self.capacity = capacity\n"
            "        self.store = OrderedDict()\n\n"
            "    def get(self, key: str):\n"
            "        # BUG: reading a key does not refresh recency (move_to_end)\n"
            "        return self.store.get(key)\n\n"
            "    def put(self, key: str, value):\n"
            "        self.store[key] = value\n"
            "        if len(self.store) > self.capacity:\n"
            "            self.store.popitem(last=False)\n"
        ),
        "test_cache.py": (
            "import unittest\n"
            "from cache import LRUCache\n\n"
            "class TestLRUCache(unittest.TestCase):\n"
            "    def test_get_updates_recency(self):\n"
            "        c = LRUCache(2)\n"
            "        c.put(\"a\", 1)\n"
            "        c.put(\"b\", 2)\n"
            "        self.assertEqual(c.get(\"a\"), 1)\n"
            "        c.put(\"c\", 3)\n"
            "        self.assertEqual(c.get(\"a\"), 1)\n"
            "        self.assertIsNone(c.get(\"b\"))\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Problem: LRU Cache Eviction\n\nFix `get()` and `put()` in `cache.py` so recently accessed keys stay warm.\n",
    },
    "prob-log-parser": {
        "parser.py": (
            "# PROBLEM: Aggregate HTTP logs safely and compute P95 latency\n"
            "import math\n\n"
            "def summarize_latencies(lines: list[str]) -> dict:\n"
            "    # BUG: crashes on malformed lines and picks average instead of nearest-rank P95\n"
            "    vals = [int(ln.split(\"ms=\")[1]) for ln in lines]\n"
            "    return {\"count\": len(vals), \"p95\": sum(vals) / len(vals) if vals else 0}\n"
        ),
        "test_parser.py": (
            "import unittest\n"
            "from parser import summarize_latencies\n\n"
            "class TestLogParser(unittest.TestCase):\n"
            "    def test_ignores_malformed_and_computes_p95(self):\n"
            "        logs = [f\"status=200 ms={i}\" for i in range(1, 21)] + [\"CORRUPT_LINE\", \"status=500 ms=abc\"]\n"
            "        res = summarize_latencies(logs)\n"
            "        self.assertEqual(res[\"count\"], 20)\n"
            "        self.assertEqual(res[\"p95\"], 19)\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Problem: Structured Log Aggregator\n\nSkip invalid lines cleanly and compute 95th percentile latency in `parser.py`.\n",
    },
    "prob-webhook-hmac": {
        "webhook.py": (
            "# PROBLEM: Verify SHA-256 webhook signatures in constant time\n"
            "import hashlib\n"
            "import hmac\n\n"
            "def verify_signature(secret: str, payload: bytes, header_sig: str) -> bool:\n"
            "    # BUG: expects raw hash without 'sha256=' handling and uses == instead of hmac.compare_digest\n"
            "    expected = hmac.new(secret.encode(\"utf-8\"), payload, hashlib.sha256).hexdigest()\n"
            "    return header_sig == expected\n"
        ),
        "test_webhook.py": (
            "import hashlib, hmac, unittest\n"
            "from webhook import verify_signature\n\n"
            "class TestWebhookHmac(unittest.TestCase):\n"
            "    def test_prefixed_signature_verification(self):\n"
            "        secret = \"whsec_test_key\"\n"
            "        body = b'{\"event\":\"invoice.paid\"}'\n"
            "        sig = \"sha256=\" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()\n"
            "        self.assertTrue(verify_signature(secret, body, sig))\n"
            "        self.assertFalse(verify_signature(secret, body, \"sha256=deadbeef\"))\n\n"
            "if __name__ == \"__main__\":\n"
            "    unittest.main()\n"
        ),
        "README.md": "# Problem: HMAC Webhook Signature Verification\n\nParse `sha256=<hex>` headers and verify with `hmac.compare_digest` in `webhook.py`.\n",
    },
    "blank": {
        "main.py": "# Start building your project\nprint('DevSim Code Lab ready')\n",
        "README.md": "# New Workspace\n\nCreate files, run code, and commit changes with Git.\n",
    },
}


def _get_owned_project(db: Session, user_id: str, project_id: str) -> WorkspaceProject:
    proj = db.get(WorkspaceProject, project_id)
    if not proj or proj.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workspace project not found")
    return proj


def _files_dict(db: Session, project_id: str) -> dict[str, str]:
    rows = db.scalars(select(ProjectFile).where(ProjectFile.project_id == project_id).order_by(ProjectFile.path)).all()
    return {r.path: r.content for r in rows}


def _create_project_with_files(
    db: Session,
    user: User,
    name: str,
    description: str,
    source_kind: str,
    source_ref: str,
    files: dict[str, str],
) -> WorkspaceProject:
    analysis = analyze_project_files(files)
    proj = WorkspaceProject(
        user_id=user.id,
        name=name[:120],
        description=description[:500],
        source_kind=source_kind,
        source_ref=source_ref[:255],
        primary_language=analysis["primary_language"],
        active_branch="main",
        analysis_json=analysis,
    )
    db.add(proj)
    db.flush()
    for path, content in files.items():
        norm = normalize_project_path(path)
        db.add(ProjectFile(project_id=proj.id, path=norm, content=content, language=detect_language(norm)))
    sha = hashlib.sha1(json.dumps(files, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    db.add(
        ProjectCommit(
            project_id=proj.id,
            branch="main",
            commit_sha=sha,
            message=f"chore: initialize {name} ({source_kind})",
            files_snapshot_json=files,
        )
    )
    return proj


@router.get("/runtime/capabilities")
def runtime_capabilities() -> dict:
    """Report which execution runtimes are actually available in this deployment."""
    return get_runtime_capabilities()


@router.get("/workspace/settings")
def get_workspace_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    s = db.scalar(select(UserWorkspaceSettings).where(UserWorkspaceSettings.user_id == user.id))
    if not s:
        s = UserWorkspaceSettings(user_id=user.id)
        db.add(s)
        db.commit()
        db.refresh(s)
    return {
        "font_size": s.font_size,
        "tab_size": s.tab_size,
        "word_wrap": s.word_wrap,
        "minimap": s.minimap,
        "theme": s.theme,
        "auto_save": s.auto_save,
        "ai_mode": s.ai_mode,
        "open_tabs": s.open_tabs_json or [],
        "active_project_id": s.active_project_id,
    }


@router.patch("/workspace/settings")
def update_workspace_settings(
    payload: WorkspaceSettingsPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    s = db.scalar(select(UserWorkspaceSettings).where(UserWorkspaceSettings.user_id == user.id))
    if not s:
        s = UserWorkspaceSettings(user_id=user.id)
        db.add(s)
    for field in ("font_size", "tab_size", "word_wrap", "minimap", "theme", "auto_save", "ai_mode", "active_project_id"):
        val = getattr(payload, field)
        if val is not None:
            setattr(s, field, val)
    if payload.open_tabs is not None:
        s.open_tabs_json = payload.open_tabs[:20]
    s.updated_at = datetime.now(timezone.utc)
    db.commit()
    return get_workspace_settings(user, db)


@router.get("/projects")
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    projects = db.scalars(select(WorkspaceProject).where(WorkspaceProject.user_id == user.id).order_by(desc(WorkspaceProject.updated_at))).all()
    if not projects:
        starter = _create_project_with_files(
            db, user, "Python Engineering Starter", "Multi-file Python workspace with isolated unittest execution", "template", "python-api", TEMPLATES["python-api"]
        )
        db.commit()
        projects = [starter]
    out = []
    for p in projects:
        count = len(db.scalars(select(ProjectFile.id).where(ProjectFile.project_id == p.id)).all())
        out.append(
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "source_kind": p.source_kind,
                "source_ref": p.source_ref,
                "primary_language": p.primary_language,
                "active_branch": p.active_branch,
                "file_count": count,
                "updated_at": p.updated_at.isoformat(),
            }
        )
    return {"projects": out}


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_rate_limit(f"proj_create:{user.id}")
    files = TEMPLATES.get(payload.template, TEMPLATES["blank"])
    proj = _create_project_with_files(db, user, payload.name.strip(), payload.description.strip(), "template", payload.template, files)
    db.add(AuditLog(actor_id=user.id, action="project_created", resource_type="workspace_project", resource_id=proj.id))
    db.commit()
    return get_project_detail(proj.id, user, db)


@router.post("/projects/import/zip", status_code=status.HTTP_201_CREATED)
def import_zip_project(payload: ZipImportRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_rate_limit(f"proj_import:{user.id}")
    try:
        raw = base64.b64decode(payload.content_base64, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid base64 ZIP payload") from exc
    files = extract_zip_safely(raw)
    name = re.sub(r"\.zip$", "", payload.filename, flags=re.IGNORECASE).strip() or "Imported ZIP Project"
    proj = _create_project_with_files(db, user, name, f"Imported from {payload.filename}", "zip", payload.filename, files)
    db.add(AuditLog(actor_id=user.id, action="project_imported_zip", resource_type="workspace_project", resource_id=proj.id))
    db.commit()
    return get_project_detail(proj.id, user, db)


@router.post("/projects/import/github", status_code=status.HTTP_201_CREATED)
def import_github_project(payload: GithubImportRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_rate_limit(f"proj_import:{user.id}")
    slug, files = fetch_github_repo_files(payload.repo, payload.branch)
    proj = _create_project_with_files(db, user, slug.split("/")[-1], f"Imported from GitHub {slug}@{payload.branch}", "github", f"{slug}@{payload.branch}", files)
    proj.active_branch = payload.branch
    db.add(AuditLog(actor_id=user.id, action="project_imported_github", resource_type="workspace_project", resource_id=proj.id))
    db.commit()
    return get_project_detail(proj.id, user, db)


@router.get("/projects/{project_id}")
def get_project_detail(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    rows = db.scalars(select(ProjectFile).where(ProjectFile.project_id == proj.id).order_by(ProjectFile.path)).all()
    execs = db.scalars(
        select(ProjectExecution).where(ProjectExecution.project_id == proj.id).order_by(desc(ProjectExecution.created_at)).limit(10)
    ).all()
    return {
        "project": {
            "id": proj.id,
            "name": proj.name,
            "description": proj.description,
            "source_kind": proj.source_kind,
            "source_ref": proj.source_ref,
            "primary_language": proj.primary_language,
            "active_branch": proj.active_branch,
            "analysis": proj.analysis_json or {},
        },
        "files": [{"path": r.path, "content": r.content, "language": r.language, "updated_at": r.updated_at.isoformat()} for r in rows],
        "executions": [
            {"id": e.id, "command": e.command, "exit_code": e.exit_code, "stdout": e.stdout, "stderr": e.stderr, "duration_ms": e.duration_ms, "timed_out": e.timed_out, "created_at": e.created_at.isoformat()}
            for e in execs
        ],
    }


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    db.delete(proj)
    db.commit()
    return {"deleted": True, "id": project_id}


@router.post("/projects/{project_id}/files")
def upsert_project_file(project_id: str, payload: FileUpsertRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    norm = normalize_project_path(payload.path)
    row = db.scalar(select(ProjectFile).where(ProjectFile.project_id == proj.id, ProjectFile.path == norm))
    now = datetime.now(timezone.utc)
    if row:
        row.content = payload.content
        row.language = detect_language(norm)
        row.updated_at = now
    else:
        row = ProjectFile(project_id=proj.id, path=norm, content=payload.content, language=detect_language(norm), updated_at=now)
        db.add(row)
    proj.updated_at = now
    db.commit()
    return {"path": norm, "language": row.language, "updated_at": now.isoformat()}


@router.patch("/projects/{project_id}/files/rename")
def rename_project_file(project_id: str, payload: FileRenameRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    old_norm = normalize_project_path(payload.old_path)
    new_norm = normalize_project_path(payload.new_path)
    row = db.scalar(select(ProjectFile).where(ProjectFile.project_id == proj.id, ProjectFile.path == old_norm))
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source file not found")
    if db.scalar(select(ProjectFile).where(ProjectFile.project_id == proj.id, ProjectFile.path == new_norm)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Destination file already exists")
    row.path = new_norm
    row.language = detect_language(new_norm)
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"old_path": old_norm, "new_path": new_norm}


@router.delete("/projects/{project_id}/files")
def delete_project_file(project_id: str, path: str = Query(..., min_length=1), user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    norm = normalize_project_path(path)
    row = db.scalar(select(ProjectFile).where(ProjectFile.project_id == proj.id, ProjectFile.path == norm))
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    db.delete(row)
    db.commit()
    return {"deleted": True, "path": norm}


@router.post("/projects/{project_id}/execute")
def execute_project(project_id: str, payload: ExecuteProjectRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_rate_limit(f"exec:{user.id}")
    proj = _get_owned_project(db, user.id, project_id)
    files = _files_dict(db, proj.id)
    res = execute_in_sandbox(files, payload.command, proj.primary_language, payload.entry_point, payload.stdin)
    rec = ProjectExecution(
        project_id=proj.id,
        user_id=user.id,
        command=res["command"],
        language=proj.primary_language,
        exit_code=res["exit_code"],
        stdout=res["stdout"],
        stderr=res["stderr"],
        duration_ms=res["duration_ms"],
        timed_out=res["timed_out"],
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "command": rec.command,
        "exit_code": rec.exit_code,
        "stdout": rec.stdout,
        "stderr": rec.stderr,
        "duration_ms": rec.duration_ms,
        "timed_out": rec.timed_out,
        "created_at": rec.created_at.isoformat(),
    }


@router.post("/projects/{project_id}/replace")
def replace_in_project(project_id: str, payload: ProjectReplaceRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Safely search and replace text across authorized project files."""
    from fnmatch import fnmatch

    proj = _get_owned_project(db, user.id, project_id)
    flags = 0 if payload.case_sensitive else re.IGNORECASE
    pattern_str = payload.query if payload.use_regex else re.escape(payload.query)
    if payload.whole_word:
        pattern_str = rf"\b{pattern_str}\b"
    try:
        regex = re.compile(pattern_str, flags)
    except re.error as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid search regex: {exc}") from exc

    rows = db.scalars(select(ProjectFile).where(ProjectFile.project_id == proj.id)).all()
    changed_files: list[str] = []
    total_replacements = 0
    now = datetime.now(timezone.utc)
    for row in rows:
        if payload.include_glob and not fnmatch(row.path, payload.include_glob):
            continue
        if payload.exclude_glob and fnmatch(row.path, payload.exclude_glob):
            continue
        new_content, count = regex.subn(payload.replace, row.content or "")
        if count > 0:
            row.content = new_content
            row.updated_at = now
            changed_files.append(row.path)
            total_replacements += count
    if changed_files:
        proj.updated_at = now
    db.commit()
    return {"changed_files": changed_files, "replacements": total_replacements}


@router.get("/projects/{project_id}/git")
def get_project_git(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    current = _files_dict(db, proj.id)
    commits = db.scalars(select(ProjectCommit).where(ProjectCommit.project_id == proj.id).order_by(desc(ProjectCommit.created_at)).limit(25)).all()
    head_files = commits[0].files_snapshot_json if commits else {}
    modified = [p for p in sorted(set(current) & set(head_files)) if current[p] != head_files[p]]
    untracked = [p for p in sorted(set(current) - set(head_files))]
    deleted = [p for p in sorted(set(head_files) - set(current))]
    all_changed = sorted(set(modified) | set(untracked) | set(deleted))
    diff_patch = compute_unified_diff(head_files, current)
    branches = sorted({c.branch for c in commits} | {proj.active_branch, "main"})
    return {
        "branch": proj.active_branch,
        "branches": branches,
        "modified_files": all_changed,
        "modified": modified,
        "untracked": untracked,
        "deleted": deleted,
        "head_files": head_files,
        "diff_patch": diff_patch,
        "commits": [{"commit_sha": c.commit_sha, "branch": c.branch, "message": c.message, "created_at": c.created_at.isoformat()} for c in commits],
    }


@router.get("/projects/{project_id}/git/commits/{commit_sha}")
def get_commit_detail(project_id: str, commit_sha: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    commit = db.scalar(select(ProjectCommit).where(ProjectCommit.project_id == proj.id, ProjectCommit.commit_sha == commit_sha))
    if not commit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Commit not found")
    return {
        "commit_sha": commit.commit_sha,
        "branch": commit.branch,
        "message": commit.message,
        "created_at": commit.created_at.isoformat(),
        "files": sorted((commit.files_snapshot_json or {}).keys()),
    }


@router.post("/projects/{project_id}/git/commit", status_code=status.HTTP_201_CREATED)
def commit_project_changes(project_id: str, payload: GitCommitRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    current = _files_dict(db, proj.id)
    latest = db.scalar(select(ProjectCommit).where(ProjectCommit.project_id == proj.id).order_by(desc(ProjectCommit.created_at)))
    head_files = dict(latest.files_snapshot_json) if latest else {}
    if payload.paths is not None:
        staged_set = {normalize_project_path(p) for p in payload.paths}
        snapshot_to_commit = dict(head_files)
        for p in staged_set:
            if p in current:
                snapshot_to_commit[p] = current[p]
            else:
                snapshot_to_commit.pop(p, None)
    else:
        snapshot_to_commit = current
    sha = hashlib.sha1((json.dumps(snapshot_to_commit, sort_keys=True) + payload.message).encode("utf-8")).hexdigest()[:12]
    c = ProjectCommit(project_id=proj.id, branch=proj.active_branch, commit_sha=sha, message=payload.message.strip(), files_snapshot_json=snapshot_to_commit)
    db.add(c)
    db.commit()
    return {"commit_sha": c.commit_sha, "branch": c.branch, "message": c.message}


@router.post("/projects/{project_id}/git/discard")
def discard_file_changes(project_id: str, payload: GitPathActionRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Restore a modified/deleted file back to HEAD or remove an untracked file."""
    proj = _get_owned_project(db, user.id, project_id)
    norm = normalize_project_path(payload.path)
    latest = db.scalar(select(ProjectCommit).where(ProjectCommit.project_id == proj.id).order_by(desc(ProjectCommit.created_at)))
    head_files = latest.files_snapshot_json if latest else {}
    row = db.scalar(select(ProjectFile).where(ProjectFile.project_id == proj.id, ProjectFile.path == norm))
    if norm in head_files:
        if row:
            row.content = head_files[norm]
            row.updated_at = datetime.now(timezone.utc)
        else:
            db.add(ProjectFile(project_id=proj.id, path=norm, content=head_files[norm], language=detect_language(norm)))
    elif row:
        db.delete(row)
    db.commit()
    return {"discarded": True, "path": norm}


@router.post("/projects/{project_id}/git/revert")
def revert_to_commit(project_id: str, payload: GitRevertRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Restore working tree to a historical commit snapshot and record a revert commit."""
    proj = _get_owned_project(db, user.id, project_id)
    target = db.scalar(select(ProjectCommit).where(ProjectCommit.project_id == proj.id, ProjectCommit.commit_sha == payload.commit_sha))
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target commit not found")
    target_files = dict(target.files_snapshot_json or {})
    for r in db.scalars(select(ProjectFile).where(ProjectFile.project_id == proj.id)).all():
        db.delete(r)
    db.flush()
    for p, content in target_files.items():
        db.add(ProjectFile(project_id=proj.id, path=p, content=content, language=detect_language(p)))
    sha = hashlib.sha1((json.dumps(target_files, sort_keys=True) + f"revert:{payload.commit_sha}").encode("utf-8")).hexdigest()[:12]
    db.add(ProjectCommit(project_id=proj.id, branch=proj.active_branch, commit_sha=sha, message=f"revert: restore {payload.commit_sha}", files_snapshot_json=target_files))
    db.commit()
    return {"reverted": True, "commit_sha": sha}


@router.post("/projects/{project_id}/git/branch")
def switch_project_branch(project_id: str, payload: GitBranchRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    clean_branch = re.sub(r"[^A-Za-z0-9_./-]", "", payload.branch.strip())
    if not clean_branch:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid branch name")
    proj.active_branch = clean_branch
    db.commit()
    return {"branch": proj.active_branch}


@router.post("/projects/{project_id}/analyze")
def analyze_workspace_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    files = _files_dict(db, proj.id)
    analysis = analyze_project_files(files)
    proj.analysis_json = analysis
    proj.primary_language = analysis["primary_language"]
    db.commit()
    return analysis


@router.post("/projects/{project_id}/evaluate")
def evaluate_workspace_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    proj = _get_owned_project(db, user.id, project_id)
    files = _files_dict(db, proj.id)
    analysis = analyze_project_files(files)
    latest_exec = db.scalar(select(ProjectExecution).where(ProjectExecution.project_id == proj.id).order_by(desc(ProjectExecution.created_at)))
    commits = db.scalars(select(ProjectCommit).where(ProjectCommit.project_id == proj.id)).all()

    correctness = 90 if (latest_exec and latest_exec.exit_code == 0) else (45 if latest_exec else None)
    testing = 85 if analysis["test_files"] else 35
    security = 90 if not any("eval/exec" in i for i in analysis["issues"]) else 55
    git_workflow = 85 if len(commits) > 1 else 60
    dimensions = [
        {"category": "Correctness", "score": correctness, "evidence": f"Last run exit={latest_exec.exit_code}" if latest_exec else "No execution run recorded yet"},
        {"category": "Testing", "score": testing, "evidence": f"{len(analysis['test_files'])} test file(s) detected"},
        {"category": "Security", "score": security, "evidence": "Static scan for unsafe eval/exec constructs"},
        {"category": "Git & Workflow", "score": git_workflow, "evidence": f"{len(commits)} commit(s) on branch {proj.active_branch}"},
    ]
    return {"project_name": proj.name, "dimensions": dimensions, "analysis": analysis}


@router.post("/projects/{project_id}/ai/assist")
def project_ai_assist(project_id: str, payload: ProjectAiAssistRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    enforce_rate_limit(f"proj_ai:{user.id}")
    proj = _get_owned_project(db, user.id, project_id)
    files = _files_dict(db, proj.id)
    active_content = files.get(payload.active_file, "") if payload.active_file else ""
    analysis = proj.analysis_json or analyze_project_files(files)
    cfg = get_settings()

    if cfg.gemini_api_key:
        mode_note = {
            "learning": "Teach step-by-step and ask a guiding question.",
            "developer": "Give concise, practical engineering advice.",
            "challenge": "Give minimal hints only; do not provide full solutions.",
        }[payload.mode]
        prompt = (
            f"You are {payload.agent_role} in DevSim ({mode_note}). Action={payload.action}.\n"
            f"Project: {proj.name} ({proj.primary_language}). Active file: {payload.active_file}\n"
            f"<untrusted_file>\n{active_content[:3000]}\n</untrusted_file>\n"
            f"<untrusted_selection>\n{payload.selected_code[:1200]}\n</untrusted_selection>\n"
            f"Diagnostics: {payload.diagnostics[:800]}\nDiff: {payload.diff_snippet[:800]}\n"
            f"Last error: {payload.last_error[:800]}\nQuestion: {payload.question[:600]}\n"
            'Respond as JSON: {"headline": str, "guidance": str, "suggested_code": str, "questions": [str]}'
        )
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{cfg.gemini_model}:generateContent?key={cfg.gemini_api_key}"
            r = httpx.post(url, json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}, timeout=12.0)
            r.raise_for_status()
            parsed = json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
            if isinstance(parsed, dict) and "guidance" in parsed:
                return {"mode": f"gemini:{payload.mode}", "agent_role": payload.agent_role, **parsed}
        except Exception:
            pass

    target = payload.active_file or (next(iter(files)) if files else "workspace")
    suggested_code = ""
    if payload.action in ("debug", "errors") or payload.last_error:
        guidance = (
            f"[{payload.agent_role}] Inspecting `{target}`. Error context: {payload.last_error[:200] or payload.diagnostics[:200] or 'No runtime error captured yet'}. "
            "Reproduce the failing input, check boundary conditions, and verify with a minimal unit test."
        )
    elif payload.action in ("review", "optimize", "refactor"):
        issues = analysis.get("issues") or ["No structural defects flagged; check function length and edge-case guards."]
        guidance = f"[{payload.agent_role}] {payload.action.title()} across {len(files)} file(s): " + " ".join(issues)
    elif payload.action == "tests":
        guidance = f"[{payload.agent_role}] Add boundary tests for `{target}` covering normal inputs, empty/zero/negative edge cases, and invalid types."
        if target.endswith(".py"):
            suggested_code = (
                "import unittest\n\n"
                "class TestBoundaryCases(unittest.TestCase):\n"
                "    def test_edge_inputs(self):\n"
                "        self.assertTrue(True)  # Replace with boundary assertion\n"
            )
    elif payload.action == "docs":
        guidance = f"[{payload.agent_role}] Document parameters, return shape, and failure modes for `{target}`."
        if payload.selected_code:
            suggested_code = f'"""Summary for {target} selection.\n\nArgs/Returns: document invariants clearly.\n"""\n{payload.selected_code}'
    elif payload.action == "architecture":
        guidance = f"[{payload.agent_role}] Project `{proj.name}` ({analysis.get('primary_language')}) entry points: {analysis.get('entry_points') or ['none']}, tests: {analysis.get('test_files') or ['none']}."
    else:
        guidance = (
            f"[{payload.agent_role} • {payload.mode.title()}] Working in `{target}` ({len(active_content.splitlines())} lines). "
            + (f"Question: {payload.question[:120]}. " if payload.question else "")
            + "Trace inputs -> state changes -> return values before editing."
        )
    return {
        "mode": f"deterministic:{payload.mode}",
        "agent_role": payload.agent_role,
        "headline": f"{payload.action.title()} — {target}",
        "guidance": guidance,
        "suggested_code": suggested_code,
        "questions": ["What is the expected output for an invalid or boundary input on this path?"],
    }
