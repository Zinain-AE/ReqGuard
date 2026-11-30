"""The GitHub Actions call (Step 12, FR-18): report on a pull request and post the comment.

Signed in with the project's CI key (header X-ReqGuard-Key), not a user login, so the workflow keeps working. The
key can only do this one thing. It is looked up by its SHA-256 hash; the key itself is never stored. The workflow
example is docs/examples/reqguard-pr.yml.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, status
from sqlalchemy import select

from app.api.deps import DbSession, OptionalLLM
from app.api.reports import hash_key, post_to_pull_request
from app.api.repos import project_repo
from app.code.github import parse_repo_name
from app.models import CiKey, Project
from app.reports.pull_request import report_link
from app.reports.verdict import VERDICT_LABELS
from app.schemas.reports import CiPullRequestIn, CiPullRequestOut

router = APIRouter(prefix="/ci", tags=["ci"])

INVALID_KEY = "Missing or unknown ReqGuard CI key. Create one on the Reports page and store it as a secret."


@router.post("/pull-request")
def ci_pull_request(
    body: CiPullRequestIn,
    db: DbSession,
    llm: OptionalLLM,
    x_reqguard_key: Annotated[str | None, Header()] = None,
) -> CiPullRequestOut:
    key = db.scalar(select(CiKey).where(CiKey.key_hash == hash_key(x_reqguard_key))) if x_reqguard_key else None
    if key is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, INVALID_KEY)
    project = db.get(Project, key.project_id)
    repo = project_repo(db, project)
    if repo is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Connect the GitHub repository in ReqGuard first.")
    if body.repository:
        try:
            owner, name = parse_repo_name(body.repository)
        except ValueError:
            owner, name = "", ""
        if (owner.lower(), name.lower()) != (repo.owner.lower(), repo.name.lower()):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"This key belongs to a project connected to {repo.full_name}, not {body.repository}.",
            )
    key.last_used_at = datetime.now(UTC)
    result = post_to_pull_request(db, project, repo, body.pr_number, trigger="ci", user_id=None, llm=llm)
    return CiPullRequestOut(
        report_id=result.report.id,
        verdict=result.report.verdict,
        verdict_label=VERDICT_LABELS[result.report.verdict],
        report_url=report_link(project.id, result.report.id),
        comment_url=result.comment_url,
        updated=result.updated,
    )
