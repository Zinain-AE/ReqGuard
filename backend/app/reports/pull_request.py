"""Report for a pull request and its GitHub comment (Step 12, FR-18).

1. Read the pull request from GitHub (base and head commits).
2. Analyse both commits when needed and compare them (app/code/analyze.py analyze_range; the default branch's
   analysis stays as it is).
3. Generate and store the report.
4. Post the comment, or edit ReqGuard's earlier comment on that pull request: first the one stored here, else one
   found by its hidden marker (e.g. after the database was reset). A deleted comment is posted again.

The comment is written with the backend's GITHUB_TOKEN, which needs write access to pull requests.
"""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.llm import LLMClient
from app.code.analyze import analyze_range
from app.code.github import GitHubClient
from app.core.config import settings
from app.models import Project, ReleaseReport, ReportPrComment, Repository
from app.reports.pr_comment import build_comment, marker
from app.reports.readiness import PullInfo, generate_report, report_out


@dataclass
class PullRequestResult:
    report: ReleaseReport
    pr_url: str
    comment_url: str
    updated: bool


def report_link(project_id: int, report_id: int) -> str:
    return f"{settings.frontend_url.rstrip('/')}/reports?project={project_id}&report={report_id}"


def report_pull_request(
    db: Session,
    project: Project,
    repo: Repository,
    gh: GitHubClient,
    number: int,
    *,
    trigger: str,
    user_id: int | None,
    llm: LLMClient | None,
) -> PullRequestResult:
    """Steps 1-4 above. Raises ConnectorError (GitHubPermissionError for a token that may not comment).
    The caller commits."""
    pull = gh.get_pull(number)
    run = analyze_range(db, project.id, repo, gh, pull.base_sha, pull.head_sha)
    report = generate_report(
        db,
        project,
        repo,
        run,
        trigger=trigger,
        user_id=user_id,
        pull=PullInfo(number=pull.number, title=pull.title, url=pull.html_url),
        llm=llm,
    )
    body = build_comment(report_out(report), report_link(project.id, report.id))

    stored = db.scalar(
        select(ReportPrComment).where(ReportPrComment.repository_id == repo.id, ReportPrComment.pr_number == number)
    )
    comment = gh.update_comment(stored.github_comment_id, body) if stored is not None else None
    if comment is None:
        found = gh.find_comment(number, marker(project.id))
        comment = gh.update_comment(found.id, body) if found is not None else None
    updated = comment is not None
    if comment is None:
        comment = gh.create_comment(number, body)

    if stored is None:
        stored = ReportPrComment(project_id=project.id, repository_id=repo.id, pr_number=number)
        db.add(stored)
    stored.github_comment_id = comment.id
    stored.html_url = comment.html_url or pull.html_url
    stored.report_id = report.id
    db.flush()
    return PullRequestResult(report=report, pr_url=pull.html_url, comment_url=stored.html_url, updated=updated)
