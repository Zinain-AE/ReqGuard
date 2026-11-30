"""Release readiness report builder (Step 12, FR-17).

Reuses Step 10's coverage (app/trace/matrix.py) and Step 11's change detection run (impact and findings). Nothing
is computed by AI except the optional plain-language summary (app/ai/report_summary.py), which only rewords what
is stored here.

`generate_report()` stores the whole content as a snapshot (ReleaseReport.content), so an earlier report reads the
same later even after requirements, links or findings change.
"""

from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.llm import LLMClient
from app.ai.report_summary import summarize
from app.code.analyze import approved_requirements
from app.models import (
    AnalysisFinding,
    AnalysisRun,
    ClarificationAnswer,
    ClarificationQuestion,
    Project,
    ReleaseReport,
    RepoCommit,
    Repository,
    Requirement,
    Task,
)
from app.models.analysis import SEVERITIES
from app.models.requirement import REQUIREMENT_STATUSES
from app.models.task import TASK_STATUSES
from app.reports.verdict import DISCLAIMER, VERDICT_LABELS, VerdictFacts, evaluate
from app.schemas.reports import (
    ClarificationCounts,
    CoverageCounts,
    CoverageRow,
    FindingCounts,
    ImpactRequirementRef,
    ImpactSummary,
    ReportContent,
    ReportFinding,
    ReportListItem,
    ReportOut,
    ReportProject,
    ReportRange,
    ReportRepository,
    ReportSummary,
    RequirementCounts,
    RequirementFindingCounts,
    TaskCounts,
    UntestedRequirement,
)
from app.trace.matrix import build_matrix

UNTESTED = ("not_started", "code_only")
CLOSED = ("rejected", "merged")
# Changed files listed in the stored impact summary (the counts cover all of them)
MAX_IMPACT_FILES = 50
_SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}
_STATUS_RANK = {"open": 0, "acknowledged": 1}


# ---------- counts ----------


def _requirement_counts(db: Session, project_id: int, approved: int) -> RequirementCounts:
    rows = db.execute(
        select(Requirement.status, func.count()).where(Requirement.project_id == project_id).group_by(Requirement.status)
    ).all()
    by_status = {status: 0 for status in REQUIREMENT_STATUSES}
    by_status.update({status: n for status, n in rows})
    return RequirementCounts(total=sum(by_status.values()), by_status=by_status, approved=approved)


def _requirement_finding_counts(approved: list[Requirement]) -> RequirementFindingCounts:
    counts = RequirementFindingCounts(open={s: 0 for s in SEVERITIES})
    for r in approved:
        for f in r.findings:
            if f.status != "rejected":
                counts.open[f.severity] += 1
        if r.open_high:
            counts.high_requirements.append(r.code)
    return counts


def _clarification_counts(db: Session, project_id: int) -> ClarificationCounts:
    """Questions that are not rejected, on requirements that are still open (not rejected or merged)."""
    answered = select(ClarificationAnswer.question_id).where(ClarificationAnswer.question_id == ClarificationQuestion.id)
    rows = db.execute(
        select(answered.exists(), func.count())
        .select_from(ClarificationQuestion)
        .join(Requirement, Requirement.id == ClarificationQuestion.requirement_id)
        .where(
            Requirement.project_id == project_id,
            Requirement.status.not_in(CLOSED),
            ClarificationQuestion.status != "rejected",
        )
        .group_by(answered.exists())
    ).all()
    counts = {bool(has_answer): n for has_answer, n in rows}
    total = sum(counts.values())
    return ClarificationCounts(total=total, answered=counts.get(True, 0), unanswered=counts.get(False, 0))


def _task_counts(db: Session, project_id: int) -> TaskCounts:
    rows = db.execute(
        select(Task.status, func.count()).where(Task.project_id == project_id).group_by(Task.status)
    ).all()
    by_status = {status: 0 for status in TASK_STATUSES}
    by_status.update({status: n for status, n in rows})
    return TaskCounts(total=sum(by_status.values()), by_status=by_status)


def _finding_counts(findings: list[AnalysisFinding]) -> FindingCounts:
    counts = FindingCounts(open={s: 0 for s in SEVERITIES}, acknowledged={s: 0 for s in SEVERITIES})
    for f in findings:
        if f.status == "dismissed":
            counts.dismissed += 1
        else:
            getattr(counts, f.status)[f.severity] += 1
    return counts


# ---------- details ----------


def _report_finding(f: AnalysisFinding) -> ReportFinding:
    evidence = f.evidence or {}
    requirement = evidence.get("requirement") or {}
    return ReportFinding(
        id=f.id,
        severity=f.severity,
        status=f.status,
        category=f.category,
        rule=f.rule,
        title=f.title,
        message=f.message,
        recommended_check=f.recommended_check,
        requirement_code=requirement.get("code"),
        files=evidence.get("files") or [],
        functions=evidence.get("functions") or [],
        tests=evidence.get("tests") or [],
        note=f.note,
    )


def _impact(run: AnalysisRun) -> ImpactSummary:
    impact = run.impact or {}
    files = impact.get("files") or []
    return ImpactSummary(
        counts=impact.get("counts") or {},
        files=files[:MAX_IMPACT_FILES],
        files_total=len(files),
        requirements=[
            ImpactRequirementRef(code=r["code"], direct=bool(r.get("direct"))) for r in impact.get("requirements") or []
        ],
        dependency_files=impact.get("dependency_files") or [],
    )


def _commit_titles(db: Session, repo: Repository, shas: list[str | None]) -> dict[str, str]:
    wanted = [s for s in shas if s]
    if not wanted:
        return {}
    commits = db.scalars(select(RepoCommit).where(RepoCommit.repository_id == repo.id, RepoCommit.sha.in_(wanted)))
    return {c.sha: c.title for c in commits}


# ---------- the report ----------


@dataclass
class PullInfo:
    """What a pull request report adds to the range (read from GitHub by app/reports/pull_request.py)."""

    number: int
    title: str
    url: str


def report_content(
    db: Session,
    project: Project,
    repo: Repository | None,
    run: AnalysisRun | None,
    pull: PullInfo | None = None,
) -> tuple[ReportContent, VerdictFacts]:
    approved = approved_requirements(db, project.id)
    matrix = build_matrix(db, repo, approved)
    rows = {row.requirement.id: row for row in matrix.rows}
    findings = (
        list(db.scalars(select(AnalysisFinding).where(AnalysisFinding.run_id == run.id))) if run is not None else []
    )
    notices: list[str] = []

    coverage = []
    without_tests = []
    for r in approved:
        row = rows[r.id]
        tests = sorted({link.target_label for link in row.verifies if link.live})
        coverage.append(
            CoverageRow(
                code=r.code,
                statement=r.current.statement,
                module=r.module_name,
                coverage=row.coverage,
                reason=row.coverage_reason,
                tests=tests,
                criteria_covered=sum(1 for c in row.criteria if c.covered),
                criteria_total=len(row.criteria),
            )
        )
        if row.coverage in UNTESTED:
            without_tests.append(
                UntestedRequirement(
                    code=r.code, statement=r.current.statement, coverage=row.coverage, reason=row.coverage_reason
                )
            )

    shown = sorted(
        (f for f in findings if f.status != "dismissed"),
        key=lambda f: (_SEVERITY_RANK[f.severity], _STATUS_RANK[f.status], f.id),
    )
    finding_counts = _finding_counts(findings)
    requirement_findings = _requirement_finding_counts(approved)

    report_range = ReportRange()
    if run is not None and repo is not None:
        titles = _commit_titles(db, repo, [run.base_sha, run.head_sha])
        report_range = ReportRange(
            run_id=run.id,
            base_sha=run.base_sha,
            head_sha=run.head_sha,
            base_title=titles.get(run.base_sha or ""),
            head_title=titles.get(run.head_sha),
        )
        notices += list(run.notices or [])
    if pull is not None:
        report_range.pr_number, report_range.pr_title, report_range.pr_url = pull.number, pull.title, pull.url
        notices.append(
            f"Coverage uses the trace links from the latest analysis of {repo.default_branch}, "
            "not the pull request's branch."
        )
    if repo is None:
        notices.append("No GitHub repository is connected, so there is no coverage or change detection.")
    elif run is None:
        notices.append("The repository has not been analysed yet, so nothing was compared.")

    content = ReportContent(
        project=ReportProject(id=project.id, name=project.name),
        repository=ReportRepository(full_name=repo.full_name, url=repo.html_url, default_branch=repo.default_branch)
        if repo
        else None,
        range=report_range,
        summary=ReportSummary(
            requirements=_requirement_counts(db, project.id, len(approved)),
            coverage=CoverageCounts(total=matrix.summary.total, counts=matrix.summary.counts),
            findings=finding_counts,
            requirement_findings=requirement_findings,
            clarifications=_clarification_counts(db, project.id),
            tasks=_task_counts(db, project.id),
        ),
        without_tests=without_tests,
        findings=[_report_finding(f) for f in shown],
        coverage=coverage,
        impact=_impact(run) if run is not None else None,
        notices=notices,
    )
    facts = VerdictFacts(
        open_high=finding_counts.open["high"],
        acknowledged_high=finding_counts.acknowledged["high"],
        open_medium=finding_counts.open["medium"],
        approved=len(approved),
        approved_open_high=list(requirement_findings.high_requirements),
        approved_without_tests=[u.code for u in without_tests],
        unanswered_questions=content.summary.clarifications.unanswered,
        has_run=run is not None,
        stale_head=run is not None and pull is None and repo is not None and run.head_sha != repo.head_sha,
    )
    return content, facts


def generate_report(
    db: Session,
    project: Project,
    repo: Repository | None,
    run: AnalysisRun | None,
    *,
    trigger: str,
    user_id: int | None,
    pull: PullInfo | None = None,
    llm: LLMClient | None = None,
) -> ReleaseReport:
    """Build, judge, optionally summarise (AI) and store a report. The caller commits."""
    content, facts = report_content(db, project, repo, run, pull)
    verdict, reasons = evaluate(facts)
    report = ReleaseReport(
        project_id=project.id,
        repository_id=repo.id if repo else None,
        run_id=run.id if run else None,
        base_sha=run.base_sha if run else None,
        head_sha=run.head_sha if run else None,
        pr_number=pull.number if pull else None,
        trigger=trigger,
        verdict=verdict,
        reasons=[r.to_dict() for r in reasons],
        created_by_id=user_id,
    )
    if llm is not None:
        result = summarize(llm, content, verdict, reasons)
        if result.notice:
            content.notices.append(result.notice)
        if result.text:
            report.summary_text = result.text
            report.summary_origin = "ai"
            report.summary_status = "suggested"
            report.summary_model = result.model
    report.content = content.model_dump(mode="json")
    db.add(report)
    db.flush()
    return report


# ---------- output ----------


def report_out(report: ReleaseReport) -> ReportOut:
    return ReportOut(
        id=report.id,
        created_at=report.created_at or datetime.now(UTC),
        created_by=report.created_by.name if report.created_by else None,
        trigger=report.trigger,
        verdict=report.verdict,
        verdict_label=VERDICT_LABELS[report.verdict],
        reasons=report.reasons or [],
        disclaimer=DISCLAIMER,
        summary_text=report.summary_text,
        summary_origin=report.summary_origin,
        summary_status=report.summary_status,
        content=ReportContent.model_validate(report.content),
    )


def report_list_item(report: ReleaseReport) -> ReportListItem:
    content = report.content or {}
    summary = content.get("summary") or {}
    open_counts = (summary.get("findings") or {}).get("open") or {}
    requirement_findings = summary.get("requirement_findings")
    return ReportListItem(
        id=report.id,
        created_at=report.created_at,
        trigger=report.trigger,
        verdict=report.verdict,
        verdict_label=VERDICT_LABELS[report.verdict],
        base_sha=report.base_sha,
        head_sha=report.head_sha,
        pr_number=report.pr_number,
        open_high=open_counts.get("high", 0),
        open_medium=open_counts.get("medium", 0),
        requirement_high=(requirement_findings.get("open") or {}).get("high", 0) if requirement_findings else None,
        approved=(summary.get("requirements") or {}).get("approved", 0),
    )
