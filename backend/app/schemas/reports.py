"""Schemas for release readiness reports, the pull request comment and the CI key (Step 12)."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.analysis import (
    EvidenceFile,
    EvidenceFunction,
    EvidenceTest,
    FindingCategory,
    FindingStatus,
    Severity,
    Sha,
)
from app.schemas.common import UtcDatetime
from app.schemas.trace import Coverage

Verdict = Literal["ready_to_review", "needs_attention", "not_ready"]
ReportTrigger = Literal["manual", "pr", "ci"]


# ---------- the stored snapshot (ReleaseReport.content) ----------


class ReportProject(BaseModel):
    id: int
    name: str


class ReportRepository(BaseModel):
    full_name: str
    url: str
    default_branch: str


class ReportRange(BaseModel):
    run_id: int | None = None
    base_sha: str | None = None
    head_sha: str | None = None
    base_title: str | None = None
    head_title: str | None = None
    pr_number: int | None = None
    pr_title: str | None = None
    pr_url: str | None = None


class RequirementCounts(BaseModel):
    total: int = 0
    by_status: dict[str, int] = Field(default_factory=dict)
    approved: int = 0


class CoverageCounts(BaseModel):
    total: int = 0
    counts: dict[str, int] = Field(default_factory=dict)


class FindingCounts(BaseModel):
    open: dict[str, int] = Field(default_factory=dict)
    acknowledged: dict[str, int] = Field(default_factory=dict)
    dismissed: int = 0


class RequirementFindingCounts(BaseModel):
    """Open validation findings (vague, missing information, conflict...) on approved requirements: the findings
    verdict rule NR-2 looks at. Kept apart from the code findings of change detection."""

    open: dict[str, int] = Field(default_factory=dict)
    # Approved requirements with an open high-severity one
    high_requirements: list[str] = Field(default_factory=list)


class ClarificationCounts(BaseModel):
    total: int = 0
    answered: int = 0
    unanswered: int = 0


class TaskCounts(BaseModel):
    total: int = 0
    by_status: dict[str, int] = Field(default_factory=dict)


class ReportSummary(BaseModel):
    requirements: RequirementCounts = Field(default_factory=RequirementCounts)
    coverage: CoverageCounts = Field(default_factory=CoverageCounts)
    # Code findings from change detection (Step 11)
    findings: FindingCounts = Field(default_factory=FindingCounts)
    # None in reports made before these were counted
    requirement_findings: RequirementFindingCounts | None = None
    clarifications: ClarificationCounts = Field(default_factory=ClarificationCounts)
    tasks: TaskCounts = Field(default_factory=TaskCounts)


class UntestedRequirement(BaseModel):
    code: str
    statement: str
    coverage: Coverage
    reason: str


class ReportFinding(BaseModel):
    id: int
    severity: Severity
    status: FindingStatus
    category: FindingCategory
    rule: str
    title: str
    message: str
    recommended_check: str
    requirement_code: str | None = None
    files: list[EvidenceFile] = Field(default_factory=list)
    functions: list[EvidenceFunction] = Field(default_factory=list)
    tests: list[EvidenceTest] = Field(default_factory=list)
    note: str | None = None


class CoverageRow(BaseModel):
    code: str
    statement: str
    module: str | None = None
    coverage: Coverage
    reason: str
    tests: list[str] = Field(default_factory=list)
    criteria_covered: int = 0
    criteria_total: int = 0


class ImpactRequirementRef(BaseModel):
    code: str
    direct: bool


class ImpactSummary(BaseModel):
    counts: dict[str, int] = Field(default_factory=dict)
    files: list[EvidenceFile] = Field(default_factory=list)
    files_total: int = 0
    requirements: list[ImpactRequirementRef] = Field(default_factory=list)
    dependency_files: list[str] = Field(default_factory=list)


class ReportContent(BaseModel):
    project: ReportProject
    repository: ReportRepository | None = None
    range: ReportRange = Field(default_factory=ReportRange)
    summary: ReportSummary = Field(default_factory=ReportSummary)
    without_tests: list[UntestedRequirement] = Field(default_factory=list)
    findings: list[ReportFinding] = Field(default_factory=list)
    coverage: list[CoverageRow] = Field(default_factory=list)
    impact: ImpactSummary | None = None
    notices: list[str] = Field(default_factory=list)


# ---------- API ----------


class VerdictReason(BaseModel):
    rule: str
    level: Verdict
    text: str


class ReportOut(BaseModel):
    id: int
    created_at: UtcDatetime
    created_by: str | None
    trigger: ReportTrigger
    verdict: Verdict
    verdict_label: str
    reasons: list[VerdictReason]
    disclaimer: str
    # AI suggestion (rule 2): written from the stored findings only
    summary_text: str | None
    summary_origin: str | None
    summary_status: str | None
    content: ReportContent


class ReportListItem(BaseModel):
    id: int
    created_at: UtcDatetime
    trigger: ReportTrigger
    verdict: Verdict
    verdict_label: str
    base_sha: str | None
    head_sha: str | None
    pr_number: int | None
    open_high: int
    open_medium: int
    # Open high requirement (validation) findings on approved requirements; None in older reports
    requirement_high: int | None = None
    approved: int


class ReportRequest(BaseModel):
    base_sha: Sha | None = None
    head_sha: Sha | None = None


class PullRequestReportIn(BaseModel):
    pr_number: int = Field(ge=1, le=10_000_000)


class PullRequestReportOut(BaseModel):
    report: ReportOut
    pr_url: str
    comment_url: str
    # True when an earlier comment was edited instead of a new one being added
    updated: bool


class CiKeyOut(BaseModel):
    exists: bool
    hint: str | None = None
    created_at: UtcDatetime | None = None
    last_used_at: UtcDatetime | None = None


class CiKeyCreated(CiKeyOut):
    # Shown once; only its hash is stored
    key: str


class CiPullRequestIn(PullRequestReportIn):
    # "owner/name" from the workflow (github.repository); checked against the connected repository
    repository: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


class CiPullRequestOut(BaseModel):
    report_id: int
    verdict: Verdict
    verdict_label: str
    report_url: str
    comment_url: str
    updated: bool


# ---------- LLM answer ("report_summary") ----------


class ReportSummaryAnswer(BaseModel):
    not_enough_information: bool = False
    summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)] = ""
