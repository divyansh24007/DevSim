"""Pydantic v2 contracts for DevSim Code Lab multi-project IDE, execution, Git, import & AI assist."""

from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field

TemplateKind = Literal[
    "python-api",
    "node-cli",
    "ts-pagination",
    "cpp-starter",
    "c-starter",
    "java-starter",
    "go-starter",
    "rust-starter",
    "ruby-starter",
    "php-starter",
    "sql-starter",
    "web-starter",
    "prob-pagination",
    "prob-rate-limiter",
    "prob-lru-cache",
    "prob-log-parser",
    "prob-webhook-hmac",
    "blank",
]
AiAssistMode = Literal["learning", "developer", "challenge"]
AiActionType = Literal[
    "explain", "debug", "review", "tests", "optimize",
    "errors", "docs", "refactor", "architecture", "ask",
]


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=500)
    template: TemplateKind = "python-api"


class GithubImportRequest(BaseModel):
    repo: str = Field(min_length=3, max_length=200)
    branch: str = Field(default="main", min_length=1, max_length=80)


class ZipImportRequest(BaseModel):
    filename: str = Field(default="project.zip", max_length=140)
    content_base64: str = Field(min_length=8)


class FileUpsertRequest(BaseModel):
    path: str = Field(min_length=1, max_length=300)
    content: str = Field(default="")


class FileRenameRequest(BaseModel):
    old_path: str = Field(min_length=1, max_length=300)
    new_path: str = Field(min_length=1, max_length=300)


class ExecuteProjectRequest(BaseModel):
    command: str = Field(default="python", max_length=80)
    entry_point: str = Field(default="", max_length=300)
    stdin: str = Field(default="", max_length=8192)


class GitCommitRequest(BaseModel):
    message: str = Field(min_length=3, max_length=240)
    paths: list[str] | None = None


class GitPathActionRequest(BaseModel):
    path: str = Field(min_length=1, max_length=300)


class GitRevertRequest(BaseModel):
    commit_sha: str = Field(min_length=4, max_length=40)


class ProjectReplaceRequest(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    replace: str = Field(default="", max_length=1000)
    case_sensitive: bool = False
    whole_word: bool = False
    use_regex: bool = False
    include_glob: str = Field(default="", max_length=120)
    exclude_glob: str = Field(default="", max_length=120)


class GitBranchRequest(BaseModel):
    branch: str = Field(min_length=1, max_length=80)


class WorkspaceSettingsPatch(BaseModel):
    font_size: int | None = Field(default=None, ge=11, le=22)
    tab_size: int | None = Field(default=None, ge=2, le=8)
    word_wrap: bool | None = None
    minimap: bool | None = None
    theme: Literal["devsim-dark", "devsim-light", "devsim-teal", "vs-dark", "vs", "hc-black"] | None = None
    auto_save: bool | None = None
    ai_mode: AiAssistMode | None = None
    open_tabs: list[str] | None = None
    active_project_id: str | None = None


class ProjectAiAssistRequest(BaseModel):
    action: AiActionType = "ask"
    mode: AiAssistMode = "learning"
    agent_role: str = Field(default="ai_technical_mentor", max_length=48)
    active_file: str = Field(default="", max_length=300)
    selected_code: str = Field(default="", max_length=4000)
    question: str = Field(default="", max_length=1000)
    last_error: str = Field(default="", max_length=2000)
    diagnostics: str = Field(default="", max_length=1500)
    diff_snippet: str = Field(default="", max_length=2000)


class ProjectFileOut(BaseModel):
    path: str
    content: str
    language: str
    updated_at: datetime


class ProjectSummaryOut(BaseModel):
    id: str
    name: str
    description: str
    source_kind: str
    source_ref: str
    primary_language: str
    active_branch: str
    file_count: int
    updated_at: datetime
