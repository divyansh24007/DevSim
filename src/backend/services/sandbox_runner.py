"""Isolated project execution, ZIP/GitHub safe import, path validation, and static project analyzer."""

import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile
from fastapi import HTTPException, status
import httpx

MAX_IMPORT_BYTES = 4 * 1024 * 1024
MAX_FILE_BYTES = 256 * 1024
MAX_OUTPUT_CHARS = 24000
EXEC_TIMEOUT_SECONDS = 5

EXT_LANG_MAP = {
    ".py": "python",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".jsx": "javascript",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".h": "cpp",
    ".java": "java",
    ".html": "html",
    ".css": "css",
    ".json": "json",
    ".sql": "sql",
    ".md": "markdown",
    ".yml": "yaml",
    ".yaml": "yaml",
}


def detect_language(path: str) -> str:
    ext = Path(path).suffix.lower()
    return EXT_LANG_MAP.get(ext, "plaintext")


def normalize_project_path(raw_path: str) -> str:
    """Validate and normalize a relative POSIX path inside a project workspace."""
    cleaned = (raw_path or "").strip().replace("\\", "/")
    if not cleaned or cleaned.startswith("/") or "\x00" in cleaned:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid project path: {raw_path}")
    parts = PurePosixPath(cleaned).parts
    if not parts or any(p in ("", ".", "..") for p in parts):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Path traversal blocked: {raw_path}")
    normalized = "/".join(parts)
    if len(normalized) > 300:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Path exceeds 300 characters")
    return normalized


def get_runtime_capabilities() -> dict:
    """Report actual runtimes available in this deployment environment."""
    py_bin = sys.executable or shutil.which("python3") or shutil.which("python")
    node_bin = shutil.which("node")
    pytest_avail = False
    if py_bin:
        try:
            chk = subprocess.run([py_bin, "-m", "pytest", "--version"], capture_output=True, text=True, timeout=3)
            pytest_avail = chk.returncode == 0
        except Exception:
            pytest_avail = False
    return {
        "vercel": bool(os.environ.get("VERCEL")),
        "runtimes": {
            "python": bool(py_bin),
            "pytest": pytest_avail,
            "node": bool(node_bin),
        },
        "timeout_seconds": EXEC_TIMEOUT_SECONDS,
        "isolation": "ephemeral_tempdir_stripped_env",
        "notes": (
            "Python runs in an isolated temporary directory with stripped environment variables and a 5s timeout."
            + ("" if node_bin else " Node.js runtime is not installed in this serverless environment.")
        ),
    }


def execute_in_sandbox(files: dict[str, str], command: str, language: str, entry_point: str = "") -> dict:
    """Execute a whitelisted run/test command in an isolated temp directory with stripped env."""
    cmd_clean = (command or "").strip()
    py_bin = sys.executable or shutil.which("python3") or shutil.which("python")
    node_bin = shutil.which("node")

    argv: list[str]
    if cmd_clean in ("python", "run_python") or (not cmd_clean and language == "python"):
        if not py_bin:
            raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="Python runtime unavailable")
        target = normalize_project_path(entry_point or "main.py")
        argv = [py_bin, "-I", target]
    elif cmd_clean in ("pytest", "unittest", "test_python"):
        if not py_bin:
            raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="Python runtime unavailable")
        if cmd_clean == "pytest":
            argv = [py_bin, "-m", "pytest", "-q"]
        else:
            argv = [py_bin, "-m", "unittest", "discover", "-v"]
    elif cmd_clean in ("node", "run_node", "node_test") or (not cmd_clean and language in ("javascript", "typescript")):
        if not node_bin:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail="Node.js runtime is unavailable in this environment. Python/unittest execution is available.",
            )
        if cmd_clean == "node_test":
            argv = [node_bin, "--test"]
        else:
            target = normalize_project_path(entry_point or "index.js")
            argv = [node_bin, target]
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported command. Allowed: python, pytest, unittest, node, node_test.",
        )

    safe_env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONNOUSERSITE": "1"}
    start = time.perf_counter()
    timed_out = False
    with tempfile.TemporaryDirectory(prefix="devsim_exec_") as tmpdir:
        root = Path(tmpdir).resolve()
        for rel_path, content in files.items():
            norm = normalize_project_path(rel_path)
            dest = (root / norm).resolve()
            if not str(dest).startswith(str(root)):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Sandbox escape blocked")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(content or "", encoding="utf-8")

        try:
            proc = subprocess.run(
                argv,
                cwd=str(root),
                env=safe_env,
                capture_output=True,
                text=True,
                timeout=EXEC_TIMEOUT_SECONDS,
            )
            exit_code = proc.returncode
            stdout = (proc.stdout or "")[:MAX_OUTPUT_CHARS]
            stderr = (proc.stderr or "")[:MAX_OUTPUT_CHARS]
        except subprocess.TimeoutExpired as exc:
            timed_out = True
            exit_code = 124
            stdout = ((exc.stdout or b"").decode("utf-8", errors="replace") if isinstance(exc.stdout, bytes) else (exc.stdout or ""))[:MAX_OUTPUT_CHARS]
            stderr = f"Execution timed out after {EXEC_TIMEOUT_SECONDS}s limit."

    duration_ms = max(1, int((time.perf_counter() - start) * 1000))
    return {
        "command": " ".join([Path(argv[0]).name, *argv[1:]]),
        "exit_code": exit_code,
        "stdout": stdout,
        "stderr": stderr,
        "duration_ms": duration_ms,
        "timed_out": timed_out,
    }


def extract_zip_safely(raw_bytes: bytes) -> dict[str, str]:
    """Validate and extract UTF-8 text files from a ZIP archive with traversal & size guards."""
    if len(raw_bytes) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail="ZIP archive exceeds 4 MB limit")
    files: dict[str, str] = {}
    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                if info.file_size > MAX_FILE_BYTES:
                    continue
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Symlinks are not allowed in ZIP archives")
                norm = normalize_project_path(info.filename)
                if norm.startswith(".git/") or "/.git/" in norm or norm.startswith("node_modules/"):
                    continue
                data = zf.read(info)
                if b"\x00" in data[:1024]:
                    continue
                files[norm] = data.decode("utf-8", errors="replace")
                if len(files) >= 120:
                    break
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid ZIP archive") from exc
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No readable source files found in archive")
    return files


def fetch_github_repo_files(repo_url_or_slug: str, branch: str = "main") -> tuple[str, dict[str, str]]:
    """Import a public GitHub repository tarball safely without credentials."""
    raw = (repo_url_or_slug or "").strip()
    m = re.match(r"^(?:https?://github\.com/)?([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?/?$", raw)
    if not m:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide a valid GitHub owner/repo or https://github.com/owner/repo URL")
    owner, repo = m.group(1), m.group(2)
    ref = re.sub(r"[^A-Za-z0-9_./-]", "", (branch or "main").strip()) or "main"
    url = f"https://api.github.com/repos/{owner}/{repo}/tarball/{ref}"
    try:
        resp = httpx.get(url, follow_redirects=True, timeout=15.0, headers={"Accept": "application/vnd.github+json"})
        if resp.status_code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository {owner}/{repo}@{ref} not found or private")
        resp.raise_for_status()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"GitHub fetch failed: {exc}") from exc

    if len(resp.content) > MAX_IMPORT_BYTES * 2:
        raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail="Repository archive exceeds size limit")

    files: dict[str, str] = {}
    with tarfile.open(fileobj=io.BytesIO(resp.content), mode="r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile() or member.size > MAX_FILE_BYTES:
                continue
            parts = PurePosixPath(member.name).parts
            if len(parts) < 2:
                continue
            rel = "/".join(parts[1:])
            if rel.startswith(".git/") or rel.startswith("node_modules/"):
                continue
            norm = normalize_project_path(rel)
            extracted = tf.extractfile(member)
            if not extracted:
                continue
            raw_data = extracted.read()
            if b"\x00" in raw_data[:1024]:
                continue
            files[norm] = raw_data.decode("utf-8", errors="replace")
            if len(files) >= 120:
                break
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No readable source files found in repository")
    return f"{owner}/{repo}", files


def analyze_project_files(files: dict[str, str]) -> dict:
    """Analyze languages, dependencies, entry points, test files, and structural notes."""
    lang_counts: dict[str, int] = {}
    entry_points: list[str] = []
    test_files: list[str] = []
    configs: list[str] = []
    dependencies: list[str] = []
    issues: list[str] = []

    for path, content in sorted(files.items()):
        lang = detect_language(path)
        lang_counts[lang] = lang_counts.get(lang, 0) + 1
        lower = path.lower()
        name = Path(path).name.lower()
        if name in ("main.py", "app.py", "index.js", "index.ts", "server.py", "server.js"):
            entry_points.append(path)
        if "test" in lower or name.startswith("test_") or name.endswith((".test.ts", ".test.js", ".spec.ts", ".spec.js")):
            test_files.append(path)
        if name in ("package.json", "requirements.txt", "pyproject.toml", "dockerfile", "tsconfig.json"):
            configs.append(path)
        if name == "package.json":
            try:
                pkg = json.loads(content)
                dependencies.extend(list((pkg.get("dependencies") or {}).keys())[:15])
            except Exception:
                pass
        elif name == "requirements.txt":
            for line in content.splitlines()[:20]:
                pkg = line.strip().split("==")[0].split(">=")[0].strip()
                if pkg and not pkg.startswith("#"):
                    dependencies.append(pkg)
        if re.search(r"\beval\s*\(|\bexec\s*\(", content) and lang in ("python", "javascript", "typescript"):
            issues.append(f"{path}: Dynamic eval/exec usage detected.")

    if not test_files:
        issues.append("No test files detected yet; consider adding unit tests.")
    primary = max((k for k in lang_counts if k != "plaintext"), key=lambda k: lang_counts[k], default="python")
    return {
        "file_count": len(files),
        "primary_language": primary,
        "languages": lang_counts,
        "entry_points": entry_points[:8],
        "test_files": test_files[:12],
        "configs": configs[:10],
        "dependencies": sorted(set(dependencies))[:20],
        "issues": issues[:10],
        "scope_note": f"Analyzed {len(files)} stored workspace file(s).",
    }
