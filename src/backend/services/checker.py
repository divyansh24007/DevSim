"""Deterministic static AST + safe behavioral exercise checker, snapshot hasher, and path guards.

Strictly prohibits eval(), exec(), or dynamic runtime execution of untrusted learner code.
"""

import ast
import difflib
import hashlib
import math
import operator
import re
from fastapi import HTTPException, status

CHECKER_VERSION = "ast-behavioral-2.1.0"

_SAFE_BINOPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}
_SAFE_UNARY = {ast.UAdd: operator.pos, ast.USub: operator.neg, ast.Not: operator.not_}
_SAFE_CMP = {
    ast.Lt: operator.lt,
    ast.LtE: operator.le,
    ast.Gt: operator.gt,
    ast.GtE: operator.ge,
    ast.Eq: operator.eq,
    ast.NotEq: operator.ne,
}
_SAFE_FUNCS = {
    "__floor": math.floor,
    "__trunc": math.trunc,
    "__ceil": math.ceil,
    "__round": round,
    "__max": max,
    "__min": min,
}


def _ts_expr_to_py(expr: str) -> str:
    """Translate simple TS math/ternary expressions into Python syntax for AST evaluation."""
    s = expr.strip()
    s = re.sub(r"\bMath\.floor\b", "__floor", s)
    s = re.sub(r"\bMath\.trunc\b", "__trunc", s)
    s = re.sub(r"\bMath\.ceil\b", "__ceil", s)
    s = re.sub(r"\bMath\.round\b", "__round", s)
    s = re.sub(r"\bMath\.max\b", "__max", s)
    s = re.sub(r"\bMath\.min\b", "__min", s)
    s = s.replace("===", "==").replace("!==", "!=").replace("&&", " and ").replace("||", " or ")
    if "?" in s and ":" in s:
        m = re.match(r"^(.+?)\?(.+?):(.+)$", s)
        if m:
            s = f"({m.group(2).strip()}) if ({m.group(1).strip()}) else ({m.group(3).strip()})"
    return s


def _eval_safe_ast(node: ast.AST, env: dict[str, float]) -> float | bool:
    if isinstance(node, ast.Expression):
        return _eval_safe_ast(node.body, env)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float, bool)):
        return node.value
    if isinstance(node, ast.Name):
        if node.id in env:
            return env[node.id]
        raise ValueError(f"Unknown identifier: {node.id}")
    if isinstance(node, ast.UnaryOp) and type(node.op) in _SAFE_UNARY:
        return _SAFE_UNARY[type(node.op)](_eval_safe_ast(node.operand, env))
    if isinstance(node, ast.BinOp) and type(node.op) in _SAFE_BINOPS:
        return _SAFE_BINOPS[type(node.op)](_eval_safe_ast(node.left, env), _eval_safe_ast(node.right, env))
    if isinstance(node, ast.BoolOp):
        vals = [_eval_safe_ast(v, env) for v in node.values]
        return all(vals) if isinstance(node.op, ast.And) else any(vals)
    if isinstance(node, ast.Compare) and len(node.ops) == 1 and type(node.ops[0]) in _SAFE_CMP:
        return _SAFE_CMP[type(node.ops[0])](_eval_safe_ast(node.left, env), _eval_safe_ast(node.comparators[0], env))
    if isinstance(node, ast.IfExp):
        return _eval_safe_ast(node.body, env) if _eval_safe_ast(node.test, env) else _eval_safe_ast(node.orelse, env)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _SAFE_FUNCS:
        args = [_eval_safe_ast(a, env) for a in node.args]
        return _SAFE_FUNCS[node.func.id](*args)
    raise ValueError("Unsupported AST node")


def _simulate_ts_pagination(code: str, page: float, page_size: float) -> dict[str, float] | None:
    """Safely simulate calculatePaginationOffset(page, pageSize) via whitelisted Python AST."""
    fn_match = re.search(r"function\s+calculatePaginationOffset\s*\([^)]*\)[^{]*\{([\s\S]*)\}", code)
    if not fn_match:
        return None
    body = fn_match.group(1)
    env: dict[str, float] = {"page": float(page), "pageSize": float(page_size)}
    try:
        for raw_stmt in body.split(";"):
            stmt = raw_stmt.strip()
            if not stmt or stmt.startswith("if"):
                continue
            assign_m = re.match(r"^(?:const|let|var)\s+([a-zA-Z_$][\w$]*)(?:\s*:\s*[^=]+)?\s*=\s*(.+)$", stmt)
            if assign_m:
                var_name, rhs = assign_m.group(1), assign_m.group(2)
                tree = ast.parse(_ts_expr_to_py(rhs), mode="eval")
                env[var_name] = float(_eval_safe_ast(tree, env))
                continue
            ret_m = re.match(r"^return\s*\{([\s\S]+)\}$", stmt)
            if ret_m:
                out: dict[str, float] = {}
                for part in ret_m.group(1).split(","):
                    p = part.strip()
                    if not p:
                        continue
                    if ":" in p:
                        k, v = p.split(":", 1)
                        tree = ast.parse(_ts_expr_to_py(v), mode="eval")
                        out[k.strip()] = float(_eval_safe_ast(tree, env))
                    elif p in env:
                        out[p] = env[p]
                return out
    except Exception:
        return None
    return None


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

    sim_1 = _simulate_ts_pagination(code, 1, 10)
    sim_2 = _simulate_ts_pagination(code, 2, 10)
    sim_frac = _simulate_ts_pagination(code, 2.9, 10)
    sim_zero = _simulate_ts_pagination(code, 0, 10)
    sim_neg = _simulate_ts_pagination(code, -3, 10)
    sim_neg_frac = _simulate_ts_pagination(code, -0.5, 10)
    beh_ok = all(s is not None and "offset" in s and "safePage" in s for s in (sim_1, sim_2, sim_frac, sim_zero, sim_neg, sim_neg_frac))

    has_floor = (
        sim_frac["safePage"] == 2 and sim_frac["offset"] == 10 and sim_neg_frac["safePage"] == 1
        if beh_ok
        else bool(re.search(r"Math\.(?:floor|trunc)\s*\(\s*page\s*\)|parseInt\s*\(\s*String\(\s*page\s*\)", code))
        and not bool(re.search(r"Math\.(?:round|ceil)\s*\(\s*page\s*\)", code))
    )
    has_clamp = (
        sim_zero["safePage"] == 1 and sim_zero["offset"] == 0 and sim_neg["safePage"] == 1 and sim_neg["offset"] == 0
        if beh_ok
        else bool(re.search(r"Math\.max\s*\(\s*1\s*,|Math\.max\s*\([^,]+,\s*1\s*\)|<\s*1\s*\?\s*1\s*:|<=\s*0\s*\?\s*1\s*:", code))
    )
    safe_var_match = re.search(r"(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*[^;\n]*(?:Math\.max|<\s*1|<=\s*0)", code)
    safe_var = safe_var_match.group(1) if safe_var_match else "safePage"
    offset_minus_one = (
        sim_1["offset"] == 0 and sim_2["offset"] == 10
        if beh_ok
        else bool(
            re.search(rf"\(\s*{re.escape(safe_var)}\s*-\s*1\s*\)\s*\*\s*pageSize", code)
            or re.search(rf"pageSize\s*\*\s*\(\s*{re.escape(safe_var)}\s*-\s*1\s*\)", code)
            or re.search(rf"{re.escape(safe_var)}\s*\*\s*pageSize\s*-\s*pageSize", code)
            or re.search(r"\(\s*page\s*-\s*1\s*\)\s*\*\s*pageSize", code)
        )
    )
    readonly_intact = (
        files.get("src/services/pagination.test.ts") == seed_files.get("src/services/pagination.test.ts")
        and files.get("README.md") == seed_files.get("README.md")
        and (seed_files.get("src/routes/ordersController.ts") is None or files.get("src/routes/ordersController.ts") == seed_files.get("src/routes/ordersController.ts"))
    )

    frac_detail = f" (got safePage={sim_frac['safePage']}, offset={sim_frac['offset']} for page=2.9)" if beh_ok and not has_floor else ""
    clamp_detail = f" (got safePage={sim_neg['safePage']}, offset={sim_neg['offset']} for page=-3)" if beh_ok and not has_clamp else ""
    p1_detail = f" (got offset={sim_1['offset']} for page=1)" if beh_ok and sim_1["offset"] != 0 else ""

    checks = [
        {
            "id": "normalizes_page_to_integer",
            "name": "normalizes_page_to_integer",
            "status": "passed" if has_floor else "failed",
            "explanation": ("Behavioral + AST check passed: page=2.9 -> safePage=2, page=-0.5 -> safePage=1." if beh_ok else "Integer normalization matched (Math.floor / Math.trunc).") if has_floor else f"Expected fractional pages floored prior to clamping{frac_detail}.",
        },
        {
            "id": "clamps_page_to_minimum_one",
            "name": "clamps_page_to_minimum_one",
            "status": "passed" if has_clamp else "failed",
            "explanation": ("Behavioral + AST check passed: page=0 and page=-3 clamp to safePage=1." if beh_ok else "Lower-bound clamp ensures safePage >= 1.") if has_clamp else f"Expected values < 1 clamped safely to 1{clamp_detail}.",
        },
        {
            "id": "uses_one_based_page_offset",
            "name": "uses_one_based_page_offset",
            "status": "passed" if offset_minus_one else "failed",
            "explanation": "Formula computes 1-based offset (safePage - 1) * pageSize." if offset_minus_one else "Expected (safePage - 1) * pageSize offset calculation.",
        },
        {
            "id": "handles_page_one_as_zero_offset",
            "name": "handles_page_one_as_zero_offset",
            "status": "passed" if (offset_minus_one and has_clamp) else "failed",
            "explanation": "Page 1 evaluates to offset 0." if (offset_minus_one and has_clamp) else f"Starter formula multiplies page directly without clamp and -1 shift{p1_detail}.",
        },
        {
            "id": "advances_page_two_by_page_size",
            "name": "advances_page_two_by_page_size",
            "status": "passed" if (offset_minus_one and has_floor) else "failed",
            "explanation": "Normalized page 2 advances offset by exactly pageSize (10)." if (offset_minus_one and has_floor) else "Requires floored page and (safePage - 1) * pageSize.",
        },
        {
            "id": "does_not_modify_unrelated_files",
            "name": "does_not_modify_unrelated_files",
            "status": "passed" if readonly_intact else "failed",
            "explanation": "Read-only test suite, caller route, and README preserved." if readonly_intact else "Unexpected edit to read-only file.",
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
