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
EXEC_TIMEOUT_SECONDS = 10

EXT_LANG_MAP = {
    ".py": "python",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".c": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".h": "cpp",
    ".hpp": "cpp",
    ".java": "java",
    ".go": "go",
    ".rs": "rust",
    ".cs": "csharp",
    ".rb": "ruby",
    ".php": "php",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".swift": "swift",
    ".sh": "shell",
    ".bash": "shell",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "scss",
    ".json": "json",
    ".sql": "sql",
    ".md": "markdown",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".xml": "xml",
}


def detect_language(path: str) -> str:
    name = Path(path).name.lower()
    if name == "dockerfile":
        return "dockerfile"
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
    """Report actual runtimes/compilers available in this deployment environment."""
    py_bin = sys.executable or shutil.which("python3") or shutil.which("python")
    pytest_avail = False
    if py_bin:
        try:
            chk = subprocess.run([py_bin, "-m", "pytest", "--version"], capture_output=True, text=True, timeout=3)
            pytest_avail = chk.returncode == 0
        except Exception:
            pytest_avail = False
    runtimes = {
        "python": bool(py_bin),
        "pytest": pytest_avail,
        "node": bool(shutil.which("node")),
        "c": bool(shutil.which("gcc")),
        "cpp": bool(shutil.which("g++")),
        "java": bool(shutil.which("javac") and shutil.which("java")),
        "go": bool(shutil.which("go")),
        "rust": bool(shutil.which("rustc")),
        "ruby": bool(shutil.which("ruby")),
        "php": bool(shutil.which("php")),
    }
    avail = [k for k, v in runtimes.items() if v]
    unavail = [k for k, v in runtimes.items() if not v]
    return {
        "vercel": bool(os.environ.get("VERCEL")),
        "runtimes": runtimes,
        "editor_languages": sorted(set(EXT_LANG_MAP.values()) | {"dockerfile"}),
        "timeout_seconds": EXEC_TIMEOUT_SECONDS,
        "isolation": "ephemeral_tempdir_stripped_env",
        "notes": (
            f"Available execution runtimes: {', '.join(avail) or 'none'}. "
            + (f"Unavailable here (syntax highlighting still active in Monaco): {', '.join(unavail)}." if unavail else "")
        ),
    }


def _build_execution_plan(command: str, language: str, entry_point: str, root: Path) -> tuple[list[list[str]], str]:
    """Resolve safe compile+run commands or raise HTTP 501 if compiler/runtime is missing."""
    cmd = (command or language or "python").strip().lower()
    py_bin = sys.executable or shutil.which("python3") or shutil.which("python")
    target = normalize_project_path(entry_point) if entry_point else ""

    def require_bin(name: str, label: str) -> str:
        found = shutil.which(name)
        if not found:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail=f"{label} runtime/compiler ('{name}') is not installed in this deployment environment.",
            )
        return found

    if cmd in ("python", "run_python"):
        if not py_bin:
            raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="Python runtime unavailable")
        t = target or "main.py"
        return ([[py_bin, "-I", t]], f"python -I {t}")
    if cmd in ("pytest", "unittest", "test_python"):
        if not py_bin:
            raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="Python runtime unavailable")
        if cmd == "pytest":
            return ([[py_bin, "-m", "pytest", "-q"]], "python -m pytest -q")
        return ([[py_bin, "-m", "unittest", "discover", "-v"]], "python -m unittest discover -v")
    if cmd in ("node", "run_node", "javascript", "typescript"):
        node_bin = require_bin("node", "Node.js")
        t = target or "index.js"
        return ([[node_bin, t]], f"node {t}")
    if cmd == "node_test":
        node_bin = require_bin("node", "Node.js")
        return ([[node_bin, "--test"]], "node --test")
    if cmd == "c":
        gcc_bin = require_bin("gcc", "C (gcc)")
        t = target or "main.c"
        out_bin = str(root / ("app.exe" if os.name == "nt" else "app"))
        return ([[gcc_bin, t, "-o", out_bin], [out_bin]], f"gcc {t} && ./app")
    if cmd in ("cpp", "c++"):
        gpp_bin = require_bin("g++", "C++ (g++)")
        t = target or "main.cpp"
        out_bin = str(root / ("app.exe" if os.name == "nt" else "app"))
        return ([[gpp_bin, "-std=c++17", t, "-o", out_bin], [out_bin]], f"g++ -std=c++17 {t} && ./app")
    if cmd == "java":
        javac_bin = require_bin("javac", "Java compiler")
        java_bin = require_bin("java", "Java runtime")
        t = target or "Main.java"
        cls = Path(t).stem
        return ([[javac_bin, t], [java_bin, "-cp", ".", cls]], f"javac {t} && java {cls}")
    if cmd == "go":
        go_bin = require_bin("go", "Go")
        t = target or "main.go"
        return ([[go_bin, "run", t]], f"go run {t}")
    if cmd in ("rust", "rs"):
        rustc_bin = require_bin("rustc", "Rust (rustc)")
        t = target or "src/main.rs"
        out_bin = str(root / ("app.exe" if os.name == "nt" else "app"))
        return ([[rustc_bin, t, "-o", out_bin], [out_bin]], f"rustc {t} && ./app")
    if cmd in ("ruby", "rb"):
        rb_bin = require_bin("ruby", "Ruby")
        t = target or "main.rb"
        return ([[rb_bin, t]], f"ruby {t}")
    if cmd == "php":
        php_bin = require_bin("php", "PHP")
        t = target or "index.php"
        return ([[php_bin, t]], f"php {t}")
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"Unsupported execution runtime '{cmd}'. Allowed: python, pytest, unittest, node, node_test, c, cpp, java, go, rust, ruby, php.",
    )


def execute_in_sandbox(files: dict[str, str], command: str, language: str, entry_point: str = "", stdin: str = "") -> dict:
    """Execute a whitelisted run/test command in an isolated temp directory with stripped env."""
    safe_env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONNOUSERSITE": "1"}
    if os.environ.get("SystemRoot"):
        safe_env["SystemRoot"] = os.environ["SystemRoot"]
    start = time.perf_counter()
    timed_out = False
    stdout_parts: list[str] = []
    stderr_parts: list[str] = []
    exit_code = 0
    display_cmd = ""

    with tempfile.TemporaryDirectory(prefix="devsim_exec_") as tmpdir:
        root = Path(tmpdir).resolve()
        for rel_path, content in files.items():
            norm = normalize_project_path(rel_path)
            dest = (root / norm).resolve()
            if not str(dest).startswith(str(root)):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Sandbox escape blocked")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(content or "", encoding="utf-8")

        steps, display_cmd = _build_execution_plan(command, language, entry_point, root)
        for idx, argv in enumerate(steps):
            step_input = stdin if (stdin and idx == len(steps) - 1) else None
            try:
                proc = subprocess.run(
                    argv,
                    cwd=str(root),
                    env=safe_env,
                    input=step_input,
                    capture_output=True,
                    text=True,
                    timeout=EXEC_TIMEOUT_SECONDS,
                )
                if proc.stdout:
                    stdout_parts.append(proc.stdout)
                if proc.stderr:
                    stderr_parts.append(proc.stderr)
                exit_code = proc.returncode
                if exit_code != 0:
                    break
            except subprocess.TimeoutExpired as exc:
                timed_out = True
                exit_code = 124
                if exc.stdout:
                    stdout_parts.append(exc.stdout.decode("utf-8", errors="replace") if isinstance(exc.stdout, bytes) else exc.stdout)
                stderr_parts.append(f"Execution timed out after {EXEC_TIMEOUT_SECONDS}s limit.")
                break

    duration_ms = max(1, int((time.perf_counter() - start) * 1000))
    return {
        "command": display_cmd,
        "exit_code": exit_code,
        "stdout": "\n".join(stdout_parts)[:MAX_OUTPUT_CHARS],
        "stderr": "\n".join(stderr_parts)[:MAX_OUTPUT_CHARS],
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
