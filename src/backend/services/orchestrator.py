"""Multi-Agent AI Engineering Orchestrator for all 7 specialized DevSim roles.

Treats learner source buffers inside XML fences strictly as untrusted data and pairs
advisory outputs cleanly with deterministic static/test results.
"""

import json
import httpx
from sqlalchemy.orm import Session

from src.backend.core.config import get_settings
from src.backend.db.models import AiInteraction, TestRun, Ticket, WorkspaceSnapshot

ROLE_SYSTEM_GUIDELINES = {
    "ai_project_manager": "Clarify NovaCart Sprint 14 context, business impact, and ticket acceptance criteria.",
    "ai_technical_mentor": "Use strictly Socratic pedagogy: ask targeted questions and give incremental nudges. NEVER give copy-paste final solution blocks.",
    "ai_debugging_assistant": "Analyze logs, failing assertions, and numerical edge inputs like 0, -3, and 2.9.",
    "ai_senior_reviewer": "Review diffs for boundary guards, clarity, edge-case coverage, and maintainability.",
    "ai_qa_engineer": "Evaluate edge-case unit test coverage and identify missing boundary assertions.",
    "ai_security_reviewer": "Flag input validation gaps, coercion hazards, unsafe dynamic calls, and DoS bounds risks.",
    "ai_career_evaluator": "Summarize demonstrated task strengths and suggest next brownfield sprint tickets.",
}


def _call_gemini_advisory(role: str, ticket: Ticket, code_src: str, question: str) -> dict | None:
    """Optionally call Google Gemini API server-side when DEVSIM_GEMINI_API_KEY is configured."""
    cfg = get_settings()
    if not cfg.gemini_api_key:
        return None
    prompt = (
        f"You are {role} inside DevSim. Guideline: {ROLE_SYSTEM_GUIDELINES[role]}\n"
        f"Ticket: {ticket.code} - {ticket.title}\nCriteria: {json.dumps(ticket.acceptance_criteria_json)}\n"
        f"<untrusted_learner_code>\n{code_src[:4000]}\n</untrusted_learner_code>\n"
        f"Learner question: {question[:500]}\n"
        'Respond strictly as compact JSON: {"headline": str, "guidance": str, "questions": [str], "findings": []}'
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{cfg.gemini_model}:generateContent?key={cfg.gemini_api_key}"
    try:
        resp = httpx.post(
            url,
            json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}},
            timeout=15.0,
        )
        resp.raise_for_status()
        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        if isinstance(parsed, dict) and "guidance" in parsed:
            return parsed
    except Exception:
        return None
    return None


def _build_deterministic_response(role: str, ticket: Ticket, code_src: str, run: TestRun | None, hint_stage: int, question: str = "") -> dict:
    """Produce grounded, non-copy-paste Socratic/review feedback from snapshot static state."""
    failed_names = {c["id"] for c in (run.checks_json if run else []) if c.get("status") != "passed"}
    q_clean = " ".join(question.strip().split())[:140]
    q_prefix = f'Regarding "{q_clean}": ' if q_clean else ""

    if role == "ai_technical_mentor":
        stage_notes = {
            1: ("Inspect offset on page 1", "Notice starter calculatePaginationOffset(1, 10) yields offset = 10 instead of 0. Why must 1-indexed pages shift by -1 before multiplying?", ["What value does (1 - 1) * pageSize produce?"]),
            2: ("Order of floor vs clamp", "Think carefully about negative fractions such as page = -0.4: does clamping before flooring differ from flooring before clamping?", ["What happens to Math.floor(Math.max(1, -0.4)) vs Math.max(1, Math.floor(-0.4))?"]),
            3: ("Normalize into safePage", "Bind your integer-normalized bounded page into a clear variable like safePage, then return safePage alongside the shifted offset and limit.", ["Does return { safePage, offset, limit } keep safePage equal to page or normalized?"]),
            4: ("Verify all 4 boundary cases", "Walk mentally through page = 2.9, page = 0, page = -3, and page = 1 against your saved buffer and re-run static checks.", ["Are read-only test specs left completely untouched?"]),
        }
        headline, guidance, questions = stage_notes.get(hint_stage, stage_notes[1])
        return {"headline": headline, "guidance": f"{q_prefix}{guidance}", "questions": questions, "findings": []}

    if role == "ai_project_manager":
        return {
            "headline": f"{ticket.code} Sprint Context ({ticket.service_name})",
            "guidance": f"{q_prefix}Checkout product listings in NovaCart break on negative query parameters and show duplicate items on page 2. Satisfy all 4 acceptance criteria before submitting PR.",
            "questions": ["Have you checked how both orders-api and consumer pagination tests consume PaginationResult?"],
            "findings": [],
        }

    if role == "ai_debugging_assistant":
        issues = []
        if "normalizes_page_to_integer" in failed_names:
            issues.append("Fractional inputs like 2.9 remain unfloored.")
        if "clamps_page_to_minimum_one" in failed_names:
            issues.append("Zero/negative page parameters pass straight through without lower-bound clamp.")
        if "uses_one_based_page_offset" in failed_names:
            issues.append("Line multiplying page directly skips 0-based shift.")
        summary = " ".join(issues) if issues else "All structural pagination invariants currently pass on your saved snapshot."
        return {
            "headline": f"Diagnostics across {len(failed_names)} failing invariant(s)",
            "guidance": f"{q_prefix}{summary}",
            "questions": ["Trace calculatePaginationOffset(-3, 10) line by line right now."],
            "findings": [{"check": c} for c in sorted(failed_names)],
        }

    if role == "ai_senior_reviewer":
        findings = []
        if failed_names:
            findings.append({"file_path": "src/services/pagination.ts", "line_number": 12, "severity": "warning", "body": f"Pending static failures remain: {', '.join(sorted(failed_names))}."})
        else:
            findings.append({"file_path": "src/services/pagination.ts", "line_number": 10, "severity": "praise", "body": "Clean single-responsibility boundary normalization; safePage clamping and offset math are explicit and readable."})
        return {
            "headline": "PR & Maintainability Review",
            "guidance": f"{q_prefix}{findings[0]['body']}",
            "questions": ["Consider adding a concise PR reflection covering why floor precedes clamp."],
            "findings": findings,
        }

    if role == "ai_qa_engineer":
        return {
            "headline": "Boundary & Regression Checklist",
            "guidance": f"{q_prefix}Verify five core edge vectors: page=1 (first page), page=2.9 (fraction), page=0 (zero), page=-3 (negative), and unaltered readonly regression specs.",
            "questions": ["What happens if a consumer passes NaN or pageSize <= 0 in later sprints?"],
            "findings": [],
        }

    if role == "ai_security_reviewer":
        has_guard = "Math.max" in code_src
        finding = {
            "file_path": "src/services/pagination.ts",
            "line_number": 12,
            "severity": "suggestion" if has_guard else "critical",
            "body": "Lower-bound clamp present; pair in Sprint 15 with upper limit cap (limit <= 100) to prevent oversized SQL OFFSET/LIMIT queries." if has_guard else "Unclamped negative page yields negative SQL offsets or array slice bugs.",
        }
        return {"headline": "Input Validation & DoS Audit", "guidance": f"{q_prefix}{finding['body']}", "questions": [], "findings": [finding]}

    return {
        "headline": "Engineering Readiness Synthesis",
        "guidance": f"{q_prefix}Resolving BUG-101 with clean snapshot discipline and thoughtful Viva answers strengthens Problem Solving (20%), Debugging (20%), Testing (15%), and AI Fluency (5%).",
        "questions": ["Next recommended tasks in Sprint 14: BUG-102 (async webhook error) and BUG-103 (N+1 SQL optimization)."],
        "findings": [],
    }


def consult_agent(
    db: Session,
    user_id: str,
    ticket: Ticket,
    role: str,
    snapshot: WorkspaceSnapshot | None,
    latest_run: TestRun | None,
    question: str = "",
    hint_stage: int = 1,
) -> AiInteraction:
    """Route ticket context safely to one of 7 AI roles and log the interaction."""
    code_src = (snapshot.files_json if snapshot else ticket.seed_files_json).get("src/services/pagination.ts", "")
    live = _call_gemini_advisory(role, ticket, code_src, question)
    if live:
        mode = "gemini_live"
        payload = live
    else:
        mode = "socratic_deterministic"
        payload = _build_deterministic_response(role, ticket, code_src, latest_run, hint_stage, question)

    row = AiInteraction(
        user_id=user_id,
        ticket_id=ticket.id,
        snapshot_id=snapshot.id if snapshot else None,
        agent_role=role,
        learner_question=question,
        response_json={"mode": mode, **payload},
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def generate_automated_pr_reviews(ticket: Ticket, snapshot: WorkspaceSnapshot, run: TestRun) -> list[dict]:
    """Generate automated advisory senior engineering & security review findings for a PR."""
    src = snapshot.files_json.get("src/services/pagination.ts", "")
    senior = _build_deterministic_response("ai_senior_reviewer", ticket, src, run, 1)
    sec = _build_deterministic_response("ai_security_reviewer", ticket, src, run, 1)
    reviews: list[dict] = []
    for author_role, block in [("AI Senior Engineer / Reviewer", senior), ("AI Security Reviewer", sec)]:
        for item in block.get("findings", []):
            reviews.append({"author_role": author_role, **item})
    return reviews
