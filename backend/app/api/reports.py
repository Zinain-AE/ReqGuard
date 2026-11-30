"""Release readiness reports (Step 12, FR-17/FR-18). Owner only (the owner is the team lead).

A report is generated on demand (for the current change detection run, or for a chosen base..head range), stored
as a snapshot, exported as PDF or CSV, and can be posted as a comment on a GitHub pull request. The CI key lets a
GitHub Actions workflow do the last step (app/api/ci.py).
"""

import hashlib
import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.analysis import compare_commits
from app.api.deps import CurrentUser, DbSession, OptionalLLM, OwnedProject
from app.api.repos import _bad_gateway, github_client, project_repo, require_repo, token_configured
from app.ai.llm import LLMClient
from app.code.github import GitHubPermissionError
from app.connectors.http import ConnectorError
from app.models import CiKey, Project, ReleaseReport, Repository
from app.reports.pull_request import PullRequestResult, report_pull_request
from app.reports.readiness import generate_report, report_list_item, report_out
from app.reports.readiness_export import build_csv, build_pdf
from app.reports.test_case_export import export_filename
from app.rules.detect import current_run
from app.schemas.reports import (
    CiKeyCreated,
    CiKeyOut,
    PullRequestReportIn,
    PullRequestReportOut,
    ReportListItem,
    ReportOut,
    ReportRequest,
)

router = APIRouter(prefix="/projects/{project_id}/reports", tags=["reports"])

KEY_PREFIX = "rgk_"
NO_TOKEN = "Set GITHUB_TOKEN in backend/.env (with write access to pull requests) to post a comment."


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _report(db: Session, project: Project, report_id: int) -> ReleaseReport:
    report = db.scalar(
        select(ReleaseReport)
        .where(ReleaseReport.id == report_id, ReleaseReport.project_id == project.id)
        .options(selectinload(ReleaseReport.created_by))
    )
    if report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Report not found")
    return report


def post_to_pull_request(
    db: Session,
    project: Project,
    repo: Repository,
    number: int,
    *,
    trigger: str,
    user_id: int | None,
    llm: LLMClient | None,
) -> PullRequestResult:
    """Shared by the Reports page and the CI endpoint. Commits; GitHub errors become clear HTTP errors."""
    if not token_configured():
        raise HTTPException(status.HTTP_409_CONFLICT, NO_TOKEN)
    try:
        with github_client(repo.owner, repo.name) as gh:
            result = report_pull_request(db, project, repo, gh, number, trigger=trigger, user_id=user_id, llm=llm)
    except GitHubPermissionError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(exc)) from None
    except ConnectorError as exc:
        db.rollback()
        raise _bad_gateway(exc) from None
    db.commit()
    return result


# ---------- reports ----------


@router.get("")
def list_reports(project: OwnedProject, db: DbSession) -> list[ReportListItem]:
    """Earlier reports, newest first."""
    reports = db.scalars(
        select(ReleaseReport)
        .where(ReleaseReport.project_id == project.id)
        .order_by(ReleaseReport.created_at.desc(), ReleaseReport.id.desc())
        .limit(100)
    )
    return [report_list_item(r) for r in reports]


@router.post("")
def create_report(
    body: ReportRequest, project: OwnedProject, db: DbSession, user: CurrentUser, llm: OptionalLLM
) -> ReportOut:
    """For the current change detection run, or for base..head (compared again so the findings are fresh)."""
    if body.base_sha or body.head_sha:
        repo = require_repo(db, project)
        run = compare_commits(db, project, repo, body.base_sha, body.head_sha, user.id)
    else:
        repo = project_repo(db, project)
        run = current_run(db, repo)
    report = generate_report(db, project, repo, run, trigger="manual", user_id=user.id, llm=llm)
    db.commit()
    return report_out(_report(db, project, report.id))


@router.get("/ci-key")
def get_ci_key(project: OwnedProject, db: DbSession) -> CiKeyOut:
    key = db.scalar(select(CiKey).where(CiKey.project_id == project.id))
    if key is None:
        return CiKeyOut(exists=False)
    return CiKeyOut(exists=True, hint=key.hint, created_at=key.created_at, last_used_at=key.last_used_at)


@router.post("/ci-key")
def create_ci_key(project: OwnedProject, db: DbSession, user: CurrentUser) -> CiKeyCreated:
    """A new key (the old one stops working). Shown once; only its hash is stored."""
    value = KEY_PREFIX + secrets.token_urlsafe(32)
    key = db.scalar(select(CiKey).where(CiKey.project_id == project.id))
    if key is None:
        key = CiKey(project_id=project.id)
        db.add(key)
    key.key_hash = hash_key(value)
    key.hint = value[-4:]
    key.created_by_id = user.id
    key.created_at = datetime.now(UTC)
    key.last_used_at = None
    db.commit()
    return CiKeyCreated(exists=True, key=value, hint=key.hint, created_at=key.created_at, last_used_at=None)


@router.delete("/ci-key", status_code=status.HTTP_204_NO_CONTENT)
def delete_ci_key(project: OwnedProject, db: DbSession) -> Response:
    key = db.scalar(select(CiKey).where(CiKey.project_id == project.id))
    if key is not None:
        db.delete(key)
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/pull-request")
def create_pull_request_report(
    body: PullRequestReportIn, project: OwnedProject, db: DbSession, user: CurrentUser, llm: OptionalLLM
) -> PullRequestReportOut:
    """Analyse the pull request's base..head, store a report and post (or edit) the comment on it."""
    repo = require_repo(db, project)
    result = post_to_pull_request(db, project, repo, body.pr_number, trigger="pr", user_id=user.id, llm=llm)
    return PullRequestReportOut(
        report=report_out(_report(db, project, result.report.id)),
        pr_url=result.pr_url,
        comment_url=result.comment_url,
        updated=result.updated,
    )


@router.get("/{report_id}")
def get_report(report_id: int, project: OwnedProject, db: DbSession) -> ReportOut:
    return report_out(_report(db, project, report_id))


@router.get("/{report_id}/export.pdf")
def export_pdf(report_id: int, project: OwnedProject, db: DbSession) -> Response:
    at = datetime.now(UTC)
    content = build_pdf(report_out(_report(db, project, report_id)), at)
    name = export_filename(project.name, at, "pdf", kind=f"release-report-{report_id}")
    return Response(
        content, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{name}"'}
    )


@router.get("/{report_id}/export.csv")
def export_csv(report_id: int, project: OwnedProject, db: DbSession) -> Response:
    at = datetime.now(UTC)
    content = build_csv(report_out(_report(db, project, report_id)), at)
    name = export_filename(project.name, at, "csv", kind=f"release-report-{report_id}")
    return Response(
        content, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'}
    )
