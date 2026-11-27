"""Deterministic static AST/structural exercise checker, snapshot hasher, and path guards.

Strictly prohibits eval(), exec(), or dynamic runtime execution of untrusted learner code.
"""

import difflib
import hashlib
import re
from fastapi import HTTPException, status

CHECKER_VERSION = "static-ast-2.0.0"


def compute_content_hash(files: dict[str, str]) -> str:
    """Compute a deterministic SHA-256 content hash over all sorted workspace file paths."""
    parts = [f"{path}:{files[path]}" for path in sorted(files)]
    digest = hashlib.sha256("\n---\n".join(parts).encode("utf-8")).hexdigest()
    return f"sha256-{digest[:12]}"


def compute_unified_diff(before_files: dict[str, str], after_files: dict[str, str]) -> str:
    """Render a clean unified diff across all changed files."""
    diffs: list[str] = []
    for path in sorted(set(before_files) | set(after_files)):
        before = before_files.get(path, "").splitlines(keepends=True)
        after = after_files.get(path, "").splitlines(keepends=True)
        if before != after:
            diffs.extend(difflib.unified_diff(before, after, fromfile=f"a/{path}", tofile=f"b/{path}"))
    return "".join(diffs) or "No line differences detected."


def validate_snapshot_updates(
    incoming_files: dict[str, str],
    editable_paths: list[str],
    readonly_paths: list[str],
    baseline_files: dict[str, str],
) -> dict[str, str]:
    """Validate path safety and enforce read-only bounds before persisting a snapshot."""
    allowed = set(editable_paths) | set(readonly_paths)
    merged = dict(baseline_files)
    for path, content in incoming_files.items():
        if ".." in path or path.startswith("/") or "\\" in path:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Invalid path detected: {path}")
        if path in readonly_paths and content != baseline_files.get(path):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Cannot modify read-only specification/test file: {path}",
            )
        if path not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Unsupported workspace path outside ticket boundaries: {path}",
            )
        if path in editable_paths:
            merged[path] = content
    return merged


def strip_ts_comments_and_check_balance(src: str) -> tuple[bool, str]:
    """Lex TypeScript comments/strings and verify balanced braces and parentheses safely."""
    out: list[str] = []
    in_single = in_double = in_template = in_line = in_block = False
    braces = parens = 0
    i = 0
    n = len(src)

    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if in_line:
            if ch == "\n":
                in_line = False
                out.append(ch)
            i += 1
            continue
        if in_block:
            if ch == "*" and nxt == "/":
                in_block = False
                i += 2
            else:
                i += 1
            continue
        if in_single or in_double or in_template:
            quote = "'" if in_single else ('"' if in_double else "`")
            out.append(ch)
            if ch == "\\" and nxt:
                out.append(nxt)
                i += 2
                continue
            if ch == quote:
                in_single = in_double = in_template = False
            i += 1
            continue

        if ch == "/" and nxt == "/":
            in_line = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block = True
            i += 2
            continue
        if ch == "'":
            in_single = True
            out.append(ch)
            i += 1
            continue
        if ch == '"':
            in_double = True
            out.append(ch)
            i += 1
            continue
        if ch == "`":
            in_template = True
            out.append(ch)
            i += 1
            continue
        if ch == "{":
            braces += 1
        elif ch == "}":
            braces -= 1
        elif ch == "(":
            parens += 1
        elif ch == ")":
            parens -= 1
        if braces < 0 or parens < 0:
            return False, "Unbalanced brackets or parentheses."
        out.append(ch)
        i += 1

    if in_single or in_double or in_template or in_block or braces != 0 or parens != 0:
        return False, "Syntax error: unterminated string/comment or mismatched braces."
    return True, "".join(out)


def run_bug_101_static_checks(files: dict[str, str], seed_files: dict[str, str]) -> dict:
    """Evaluate visible + hidden structural rules for BUG-101 without executing code."""
    src = files.get("src/services/pagination.ts", "")
    ok, stripped_or_reason = strip_ts_comments_and_check_balance(src)
    fn_declared = ok and bool(
        re.search(r"function\s+calculatePaginationOffset\s*\([^)]*\)|(?:const|let)\s+calculatePaginationOffset\s*=", stripped_or_reason)
    )
    if not ok or not fn_declared:
        return {
            "status": "error",
            "error_message": stripped_or_reason if not ok else "Expected exported calculatePaginationOffset(page, pageSize).",
            "checks": [],
            "passed_count": 0,
            "failed_count": 0,
        }

    code = stripped_or_reason
    unsafe_ops = re.search(r"\b(eval|Function|require|child_process)\b", code)
    if unsafe_ops:
        return {
            "status": "error",
            "error_message": f"Disallowed dynamic execution construct detected: {unsafe_ops.group(1)}",
            "checks": [],
            "passed_count": 0,
            "failed_count": 0,
        }

    has_floor = bool(re.search(r"Math\.(?:floor|trunc)\s*\(\s*page\s*\)|parseInt\s*\(\s*String\(\s*page\s*\)", code)) and not bool(
        re.search(r"Math\.(?:round|ceil)\s*\(\s*page\s*\)", code)
    )
    has_clamp = bool(
        re.search(
            r"Math\.max\s*\(\s*1\s*,|Math\.max\s*\([^,]+,\s*1\s*\)|<\s*1\s*\?\s*1\s*:|<=\s*0\s*\?\s*1\s*:",
            code,
        )
    )
    safe_var_match = re.search(r"(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*[^;\n]*(?:Math\.max|<\s*1|<=\s*0)", code)
    safe_var = safe_var_match.group(1) if safe_var_match else "safePage"
    offset_minus_one = bool(
        re.search(rf"\(\s*{re.escape(safe_var)}\s*-\s*1\s*\)\s*\*\s*pageSize", code)
        or re.search(rf"pageSize\s*\*\s*\(\s*{re.escape(safe_var)}\s*-\s*1\s*\)", code)
        or re.search(rf"{re.escape(safe_var)}\s*\*\s*pageSize\s*-\s*pageSize", code)
        or re.search(r"\(\s*page\s*-\s*1\s*\)\s*\*\s*pageSize", code)
    )
    readonly_intact = (
        files.get("src/services/pagination.test.ts") == seed_files.get("src/services/pagination.test.ts")
        and files.get("README.md") == seed_files.get("README.md")
        and (seed_files.get("src/routes/ordersController.ts") is None or files.get("src/routes/ordersController.ts") == seed_files.get("src/routes/ordersController.ts"))
    )

    checks = [
        {
            "id": "normalizes_page_to_integer",
            "name": "normalizes_page_to_integer",
            "status": "passed" if has_floor else "failed",
            "explanation": "Integer normalization matched (Math.floor / Math.trunc)." if has_floor else "Expected fractional pages floored prior to clamping.",
        },
        {
            "id": "clamps_page_to_minimum_one",
            "name": "clamps_page_to_minimum_one",
            "status": "passed" if has_clamp else "failed",
            "explanation": "Lower-bound clamp ensures safePage >= 1." if has_clamp else "Expected values < 1 clamped safely to 1.",
        },
        {
            "id": "uses_one_based_page_offset",
            "name": "uses_one_based_page_offset",
            "status": "passed" if offset_minus_one else "failed",
            "explanation": "Formula computes (safePage - 1) * pageSize." if offset_minus_one else "Expected (safePage - 1) * pageSize offset calculation.",
        },
        {
            "id": "handles_page_one_as_zero_offset",
            "name": "handles_page_one_as_zero_offset",
            "status": "passed" if (offset_minus_one and has_clamp) else "failed",
            "explanation": "Page 1 evaluates structurally to offset 0." if (offset_minus_one and has_clamp) else "Starter formula multiplies page directly without clamp and -1 shift.",
        },
        {
            "id": "advances_page_two_by_page_size",
            "name": "advances_page_two_by_page_size",
            "status": "passed" if (offset_minus_one and has_floor) else "failed",
            "explanation": "Normalized page 2 advances offset by exactly pageSize." if (offset_minus_one and has_floor) else "Requires floored page and (safePage - 1) * pageSize.",
        },
        {
            "id": "does_not_modify_unrelated_files",
            "name": "does_not_modify_unrelated_files",
            "status": "passed" if readonly_intact else "failed",
            "explanation": "Read-only test suite and README preserved." if readonly_intact else "Unexpected edit to read-only file.",
        },
    ]
    passed = sum(1 for c in checks if c["status"] == "passed")
    failed = len(checks) - passed
    return {
        "status": "passed" if failed == 0 else "failed",
        "error_message": "",
        "checks": checks,
        "passed_count": passed,
        "failed_count": failed,
    }
