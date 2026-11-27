"""System Design architecture trade-off validation and readiness evidence endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from src.backend.core.rate_limit import enforce_rate_limit
from src.backend.core.security import get_current_user
from src.backend.db.models import AuditLog, SkillMetric, Ticket, User
from src.backend.db.session import get_db
from src.backend.schemas.sysdesign import (
    SysDesignChallengeResult,
    SysDesignEvaluateResponse,
    SysDesignSubmitRequest,
)
from src.backend.services.scoring import recompute_readiness_score

router = APIRouter(tags=["system design studio"])

SYSDESIGN_RUBRIC = {
    "pagination_scale": {
        "title": "Deep Pagination Scaling (BUG-101 Trade-off)",
        "expected": "keyset_indexed",
        "explanation": "Keyset (cursor) pagination using an indexed (created_at, id) tuple stays O(log N) even at deep pages, unlike OFFSET which scans and discards N rows.",
    },
    "n_plus_one": {
        "title": "Eliminating N+1 Order Queries (BUG-103)",
        "expected": "eager_join_replica",
        "explanation": "Batching with an indexed JOIN / WHERE order_id IN (...) removes per-row round trips, and routing read-heavy order history to a read replica isolates checkout writes.",
    },
    "webhook_reliability": {
        "title": "Payment Webhook Reliability (BUG-102)",
        "expected": "idempotent_outbox_dlq",
        "explanation": "Idempotency keys prevent duplicate ledger charges across webhook retries, while the transactional outbox + exponential backoff DLQ handles transient gateway outages cleanly.",
    },
    "cache_stampede": {
        "title": "Hot-Key Cache Stampede Protection",
        "expected": "cache_aside_singleflight",
        "explanation": "Cache-aside with jittered TTLs plus request coalescing (singleflight) stops thousands of concurrent misses from overwhelming PostgreSQL when a key expires.",
    },
}


@router.post("/sysdesign/evaluate", response_model=SysDesignEvaluateResponse)
def evaluate_system_design(
    body: SysDesignSubmitRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SysDesignEvaluateResponse:
    """Grade learner architecture decisions and record observed System Design skill evidence."""
    enforce_rate_limit(f"sysdesign:{user.id}")

    results: list[SysDesignChallengeResult] = []
    correct_count = 0
    for cid, spec in SYSDESIGN_RUBRIC.items():
        picked = body.choices.get(cid, "")
        is_ok = picked == spec["expected"]
        if is_ok:
            correct_count += 1
        results.append(
            SysDesignChallengeResult(
                challenge_id=cid,
                title=spec["title"],
                selected=picked,
                correct=is_ok,
                expected=spec["expected"],
                explanation=spec["explanation"],
            )
        )

    total = len(SYSDESIGN_RUBRIC)
    score_pct = round((correct_count / total) * 100.0, 1)

    ticket = db.scalar(select(Ticket).where(Ticket.code == "BUG-103")) or db.scalar(select(Ticket))
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Seed sprint ticket not found")

    db.execute(
        delete(SkillMetric).where(SkillMetric.user_id == user.id, SkillMetric.dimension == "System design")
    )
    db.add(
        SkillMetric(
            user_id=user.id,
            ticket_id=ticket.id,
            dimension="System design",
            observed=True,
            score=score_pct,
            evidence_source=f"NovaCart System Design Studio ({correct_count}/{total} trade-offs verified)",
        )
    )
    db.add(
        AuditLog(
            actor_id=user.id,
            action="sysdesign_evaluated",
            resource_type="ticket",
            resource_id=ticket.code,
            metadata_json={"correct_count": correct_count, "score_pct": score_pct},
        )
    )
    db.flush()
    readiness = recompute_readiness_score(db, user.id)
    db.commit()

    return SysDesignEvaluateResponse(
        score_pct=score_pct,
        correct_count=correct_count,
        total_challenges=total,
        results=results,
        composite_score=readiness.composite_score,
        assessed_dimensions=readiness.assessed_count,
    )


@router.post("/sysdesign/reset")
def reset_system_design_evidence(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Clear System Design challenge skill evidence and recompute readiness."""
    db.execute(
        delete(SkillMetric).where(SkillMetric.user_id == user.id, SkillMetric.dimension == "System design")
    )
    db.flush()
    readiness = recompute_readiness_score(db, user.id)
    db.commit()
    return {"reset": True, "composite_score": readiness.composite_score, "assessed_dimensions": readiness.assessed_count}
