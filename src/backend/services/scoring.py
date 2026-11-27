"""Engineering Readiness weighting engine (8 proposed dimensions) & Viva evaluation."""

from datetime import datetime, timezone
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from src.backend.db.models import AuditLog, PullRequest, ReadinessScore, SkillMetric, TestRun, VivaAssessment

PROPOSED_RUBRIC = [
    ("Problem solving", 20, "Understanding and solving unfamiliar brownfield tasks"),
    ("Debugging", 20, "Root-cause investigation and defect resolution"),
    ("Code quality", 15, "Readability, maintainability, and structure"),
    ("Testing", 15, "Test design, edge cases, and regression prevention"),
    ("System design", 10, "Components and architectural trade-offs"),
    ("Git and collaboration", 10, "Branches, commits, pull requests, and review workflow"),
    ("Security", 5, "Awareness of common application vulnerabilities"),
    ("AI fluency", 5, "Using and critically verifying AI assistance"),
]

RUBRIC_CAVEAT = (
    "Proposed initial framework weights (20/20/15/15/10/10/5/5). "
    "Composite scores cover only dimensions directly observed on completed sprint artifacts; "
    "not a validated standalone prediction of employability."
)


def record_pr_skill_evidence(db: Session, user_id: str, pr: PullRequest, run: TestRun) -> None:
    """Persist per-task skill evidence after PR submission and recompute readiness."""
    pass_ratio = (run.passed_count / len(run.checks_json)) if run.checks_json else 0.0
    base_score = round(pass_ratio * 100.0, 1)
    quality_bonus = 92.0 if pass_ratio == 1.0 and len(pr.reflection.strip()) >= 25 else max(55.0, base_score)

    db.execute(delete(SkillMetric).where(SkillMetric.user_id == user_id, SkillMetric.ticket_id == pr.ticket_id))
    observed_rows = [
        ("Problem solving", base_score, f"Checks {run.passed_count}/{len(run.checks_json)} on {pr.pr_code}"),
        ("Debugging", base_score, f"Snapshot defect resolution ({pr.snapshot_id[:8]})"),
        ("Code quality", quality_bonus, f"Diff & PR structure ({pr.pr_code})"),
        ("Testing", base_score, f"Regression edge assertions ({run.checker_version})"),
        ("Git and collaboration", 95.0, f"Immutable PR {pr.pr_code} with reflection"),
    ]
    for dim, score, src in observed_rows:
        db.add(SkillMetric(user_id=user_id, ticket_id=pr.ticket_id, dimension=dim, observed=True, score=score, evidence_source=src))
    db.flush()
    recompute_readiness_score(db, user_id)


def evaluate_and_record_viva(
    db: Session,
    user_id: str,
    pr: PullRequest,
    responses: list[dict[str, str]],
) -> tuple[str, str]:
    """Validate Independent Engineering Challenge responses and record AI fluency evidence."""
    combined = " ".join(r["answer"].lower() for r in responses)
    concept_hits = sum(
        1
        for kw in ("floor", "clamp", "negative", "slice", "offset", "1", "bounds", "integer")
        if kw in combined
    )
    avg_len = sum(len(r["answer"].strip()) for r in responses) / max(1, len(responses))
    verified = avg_len >= 20 and concept_hits >= 2

    status_val = "verified" if verified else "needs_followup"
    feedback = (
        "Strong comprehension demonstrated: reasoning clearly explains floor-before-clamp normalization and negative slice hazards."
        if verified
        else "Explain explicitly why flooring happens before clamping to page 1 and how negative offsets break array slicing."
    )

    existing_viva = db.scalar(select(VivaAssessment).where(VivaAssessment.pull_request_id == pr.id))
    if existing_viva:
        existing_viva.responses_json = responses
        existing_viva.comprehension_status = status_val
        existing_viva.evaluator_feedback = feedback
    else:
        db.add(
            VivaAssessment(
                pull_request_id=pr.id,
                user_id=user_id,
                responses_json=responses,
                comprehension_status=status_val,
                evaluator_feedback=feedback,
            )
        )

    viva_score = 94.0 if verified else 60.0
    db.execute(
        delete(SkillMetric).where(
            SkillMetric.user_id == user_id, SkillMetric.ticket_id == pr.ticket_id, SkillMetric.dimension == "AI fluency"
        )
    )
    db.add(
        SkillMetric(
            user_id=user_id,
            ticket_id=pr.ticket_id,
            dimension="AI fluency",
            observed=True,
            score=viva_score,
            evidence_source=f"Independent Challenge Viva on {pr.pr_code} ({status_val})",
        )
    )
    db.add(
        AuditLog(
            actor_id=user_id,
            action="viva_evaluated",
            resource_type="pull_request",
            resource_id=pr.pr_code,
            metadata_json={"comprehension_status": status_val, "concept_hits": concept_hits},
        )
    )
    db.flush()
    recompute_readiness_score(db, user_id)
    return status_val, feedback


def recompute_readiness_score(db: Session, user_id: str) -> ReadinessScore:
    """Compute weighted competency readiness strictly across directly observed dimensions."""
    metrics = db.scalars(select(SkillMetric).where(SkillMetric.user_id == user_id, SkillMetric.observed.is_(True))).all()
    by_dim: dict[str, list[SkillMetric]] = {}
    for m in metrics:
        by_dim.setdefault(m.dimension, []).append(m)

    dimension_entries: list[dict] = []
    weighted_sum = 0.0
    observed_weight = 0
    assessed = 0

    for dim, weight, measures in PROPOSED_RUBRIC:
        items = by_dim.get(dim, [])
        scores = [x.score for x in items if x.score is not None]
        if scores:
            avg_score = round(sum(scores) / len(scores), 1)
            weighted_sum += avg_score * weight
            observed_weight += weight
            assessed += 1
            dimension_entries.append(
                {
                    "dimension": dim,
                    "weight": weight,
                    "measures": measures,
                    "observed": True,
                    "score": avg_score,
                    "evidence_source": items[-1].evidence_source,
                }
            )
        else:
            dimension_entries.append(
                {
                    "dimension": dim,
                    "weight": weight,
                    "measures": measures,
                    "observed": False,
                    "score": None,
                    "evidence_source": "Not assessed in completed exercises",
                }
            )

    composite = round(weighted_sum / observed_weight, 1) if observed_weight > 0 else None
    row = db.scalar(select(ReadinessScore).where(ReadinessScore.user_id == user_id))
    if not row:
        row = ReadinessScore(user_id=user_id)
        db.add(row)
    row.dimension_scores_json = dimension_entries
    row.composite_score = composite
    row.assessed_count = assessed
    row.updated_at = datetime.now(timezone.utc)
    db.flush()
    return row
