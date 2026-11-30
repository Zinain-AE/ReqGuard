"""Step 12 (FR-18): the report on a pull request, its GitHub comment (created once, then edited) and the CI key
endpoint for GitHub Actions. GitHub is faked with respx; no network."""

from datetime import timedelta

import pytest
import respx
from sqlalchemy import delete, select, update

from app.core.config import settings
from app.models import CiKey, ReleaseReport, ReportPrComment, RequirementApproval, RequirementVersion
from app.reports.pr_comment import build_comment, marker
from app.reports.readiness import report_out
from tests.case_helpers import call
from tests.clarify_helpers import make_project, use_llm
from tests.report_helpers import UNTESTED_CHANGE, FakePullRequests, post_pull
from tests.trace_helpers import T0, analyze, connect, embed_by_topic, requirements

TOKEN = "ghp_test_token"


@pytest.fixture
def github():
    with respx.mock(assert_all_called=False) as router:
        yield FakePullRequests(router)


@pytest.fixture
def project(client, make_user):
    return make_project(client, make_user)


@pytest.fixture
def token(monkeypatch):
    monkeypatch.setattr(settings, "github_token", TOKEN)
    monkeypatch.setattr(settings, "frontend_url", "https://reqguard.example/")


@pytest.fixture
def setup(client, project, github, db_session_factory, fake_models, token):
    """Three approved requirements, the repo analysed once, and pull request #7 with an untested change."""
    embed_by_topic(fake_models)
    use_llm()
    requirements(client, project, db_session_factory)
    with db_session_factory() as db:
        db.execute(update(RequirementApproval).values(approved_at=T0 - timedelta(days=1)))
        db.execute(update(RequirementVersion).values(created_at=T0 - timedelta(days=2)))
        db.commit()
    connect(client, project)
    analyze(client, project)
    head = github.open_pull(7, UNTESTED_CHANGE)
    return {"head": head}


def ok(res) -> dict:
    assert res.status_code == 200, res.text
    return res.json()


# ---------- the comment ----------


def test_first_post_creates_the_comment(client, project, setup, github, db_session_factory):
    analysis_before = call(client, project, "GET", "/analysis").json()["run"]
    result = ok(post_pull(client, project, 7))

    assert result["updated"] is False
    assert result["pr_url"] == "https://github.com/acme/shop/pull/7"
    report = result["report"]
    assert report["trigger"] == "pr" and report["verdict"] == "not_ready"
    rng = report["content"]["range"]
    assert (rng["base_sha"], rng["head_sha"], rng["pr_number"]) == (github.c3, setup["head"], 7)
    assert rng["pr_title"] == "Finish the export" and rng["pr_url"] == result["pr_url"]
    assert any("not the pull request's branch" in n for n in report["content"]["notices"])

    assert github.create_route.call_count == 1 and github.update_route.call_count == 0
    (comment_id,) = github.comments
    assert result["comment_url"].endswith(f"#issuecomment-{comment_id}")
    body = github.comments[comment_id]["body"]
    assert body.startswith(marker(project[2]))
    assert "ReqGuard release readiness: Not ready" in body
    assert "REQ-003" in body and "possible test gap" in body
    assert f"https://reqguard.example/reports?project={project[2]}&report={report['id']}" in body
    assert "not proof that the release is safe" in body

    # The default branch's analysis is untouched: same current run, same analysed head
    after = call(client, project, "GET", "/analysis").json()
    assert after["run"]["id"] == analysis_before["id"] and after["repo"]["head_sha"] == github.c3
    assert setup["head"] in [s["sha"] for s in after["snapshots"]]
    with db_session_factory() as db:
        stored = db.scalar(select(ReportPrComment))
        assert (stored.pr_number, stored.github_comment_id, stored.report_id) == (7, comment_id, report["id"])


def test_rerun_edits_the_same_comment(client, project, setup, github, db_session_factory):
    first = ok(post_pull(client, project, 7))
    second = ok(post_pull(client, project, 7))
    assert second["updated"] is True and second["comment_url"] == first["comment_url"]
    assert github.create_route.call_count == 1 and github.update_route.call_count == 1
    assert len(github.bodies(7)) == 1
    assert f"report={second['report']['id']}" in github.bodies(7)[0]
    with db_session_factory() as db:
        assert db.scalar(select(ReportPrComment.report_id)) == second["report"]["id"]
        assert len(db.scalars(select(ReleaseReport)).all()) == 2


def test_deleted_comment_is_posted_again(client, project, setup, github):
    ok(post_pull(client, project, 7))
    github.comments.clear()
    again = ok(post_pull(client, project, 7))
    assert again["updated"] is False
    assert github.create_route.call_count == 2 and len(github.bodies(7)) == 1


def test_comment_found_by_its_marker_is_edited(client, project, setup, github, db_session_factory):
    ok(post_pull(client, project, 7))
    with db_session_factory() as db:
        db.execute(delete(ReportPrComment))
        db.commit()
    again = ok(post_pull(client, project, 7))
    assert again["updated"] is True
    # Both runs searched for a marked comment (the first found none and created one)
    assert github.create_route.call_count == 1 and github.list_comments_route.call_count == 2
    assert len(github.bodies(7)) == 1


def test_read_only_token_gives_a_clear_error(client, project, setup, github, db_session_factory):
    github.deny_write = True
    res = post_pull(client, project, 7)
    assert res.status_code == 403
    detail = res.json()["detail"]
    assert "cannot write comments on acme/shop" in detail and "Pull requests: Read and write" in detail
    assert TOKEN not in detail
    with db_session_factory() as db:
        assert db.scalars(select(ReleaseReport)).all() == []


def test_missing_token_and_unknown_pull_request(client, project, setup, github, monkeypatch):
    assert post_pull(client, project, 99).status_code == 502
    assert "could not find pull request #99" in post_pull(client, project, 99).json()["detail"]
    monkeypatch.setattr(settings, "github_token", "")
    res = post_pull(client, project, 7)
    assert res.status_code == 409 and "GITHUB_TOKEN" in res.json()["detail"]
    assert call(client, project, "POST", "/reports/pull-request", {"pr_number": 0}).status_code == 422


def test_comment_markdown_is_safe_and_short(client, project, setup, github, db_session_factory):
    ok(post_pull(client, project, 7))
    with db_session_factory() as db:
        report = report_out(db.scalar(select(ReleaseReport)))
    report.content.project.name = "Shop | <script>"
    body = build_comment(report, "https://reqguard.example/reports")
    assert "<script>" not in body and "Shop \\| &lt;script&gt;" in body
    assert len(body) < 65536


# ---------- CI key ----------


def ci(client, key: str | None, body: dict):
    headers = {"X-ReqGuard-Key": key} if key else {}
    return client.post("/ci/pull-request", json=body, headers=headers)


def test_ci_key_lifecycle_and_call(client, project, setup, github, db_session_factory):
    assert ok(call(client, project, "GET", "/reports/ci-key")) == {
        "exists": False,
        "hint": None,
        "created_at": None,
        "last_used_at": None,
    }
    created = ok(call(client, project, "POST", "/reports/ci-key"))
    key = created["key"]
    assert key.startswith("rgk_") and created["hint"] == key[-4:]
    status = ok(call(client, project, "GET", "/reports/ci-key"))
    assert status["exists"] and status["hint"] == key[-4:] and "key" not in status
    with db_session_factory() as db:
        stored = db.scalar(select(CiKey))
        assert stored.key_hash != key and key not in stored.key_hash and len(stored.key_hash) == 64

    assert ci(client, None, {"pr_number": 7}).status_code == 401
    assert ci(client, "rgk_wrong", {"pr_number": 7}).status_code == 401
    mismatch = ci(client, key, {"pr_number": 7, "repository": "acme/other"})
    assert mismatch.status_code == 422 and "acme/shop" in mismatch.json()["detail"]

    result = ok(ci(client, key, {"pr_number": 7, "repository": "acme/shop"}))
    assert result["verdict"] == "not_ready" and result["verdict_label"] == "Not ready"
    assert result["report_url"].startswith("https://reqguard.example/reports?project=")
    assert result["comment_url"].endswith("#issuecomment-9001") and result["updated"] is False
    with db_session_factory() as db:
        report = db.get(ReleaseReport, result["report_id"])
        assert report.trigger == "ci" and report.created_by_id is None and report.pr_number == 7
    assert ok(call(client, project, "GET", "/reports/ci-key"))["last_used_at"] is not None

    # A second run edits the same comment
    assert ok(ci(client, key, {"pr_number": 7}))["updated"] is True

    # Rotating stops the old key; deleting stops the new one
    new_key = ok(call(client, project, "POST", "/reports/ci-key"))["key"]
    assert ci(client, key, {"pr_number": 7}).status_code == 401
    assert call(client, project, "DELETE", "/reports/ci-key").status_code == 204
    assert ci(client, new_key, {"pr_number": 7}).status_code == 401


def test_ci_key_is_owner_only(client, project, setup, make_user):
    _, other = make_user()
    assert client.post(f"/projects/{project[2]}/reports/ci-key", headers=other).status_code == 404


def test_comment_shows_code_and_requirement_findings_apart(client, project, setup, github, db_session_factory):
    from tests.clarify_helpers import add_conflict

    rids = [r for (r,) in db_session_factory().execute(select(RequirementVersion.requirement_id).distinct())]
    add_conflict(db_session_factory, min(rids), max(rids))  # REQ-001: high requirement finding
    ok(post_pull(client, project, 7))
    body = github.bodies(7)[0]
    assert "| Code findings (H / M / L) | Requirement findings (H / M / L) |" in body
    # The PR's untested change is one high code finding; REQ-001 has one high requirement finding
    assert "| 1 / 0 / 0 | 1 / 0 / 0 |" in body
    assert "open high-severity requirement finding: REQ-001" in body
    assert "**Top code findings**" in body

    with db_session_factory() as db:
        report = report_out(db.scalar(select(ReleaseReport)))
    report.content.summary.requirement_findings = None  # an older report
    assert "| 1 / 0 / 0 | - |" in build_comment(report, "https://reqguard.example/reports")
