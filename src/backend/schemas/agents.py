"""Pydantic v2 schemas for the 7 Specialized AI Engineering Agents."""

from typing import Literal
from pydantic import BaseModel, Field


AgentRole = Literal[
    "ai_project_manager",
    "ai_technical_mentor",
    "ai_debugging_assistant",
    "ai_senior_reviewer",
    "ai_qa_engineer",
    "ai_security_reviewer",
    "ai_career_evaluator",
]


class AgentConsultRequest(BaseModel):
    question: str = Field(default="", max_length=1200)
    hint_stage: int = Field(default=1, ge=1, le=4)
    snapshot_id: str | None = None


class AgentConsultResponse(BaseModel):
    interaction_id: str
    agent_role: AgentRole
    mode: Literal["gemini_live", "socratic_deterministic"]
    headline: str
    guidance: str
    questions: list[str] = []
    findings: list[dict] = []
