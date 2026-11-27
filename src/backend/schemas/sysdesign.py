"""Pydantic schemas for System Design architecture trade-off evaluation."""

from pydantic import BaseModel, Field


class SysDesignSubmitRequest(BaseModel):
    choices: dict[str, str] = Field(min_length=1, max_length=8)


class SysDesignChallengeResult(BaseModel):
    challenge_id: str
    title: str
    selected: str
    correct: bool
    expected: str
    explanation: str


class SysDesignEvaluateResponse(BaseModel):
    score_pct: float
    correct_count: int
    total_challenges: int
    results: list[SysDesignChallengeResult]
    composite_score: float | None
    assessed_dimensions: int
