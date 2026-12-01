"""GET /projects/{id}/attention: the Home page's "Needs attention" counts in one call. They must equal what the page
used to compute from four full lists (findings, questions, the task board and the requirements)."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import ClarificationLink, Task, ValidationFinding
from tests.case_helpers import approve, call, case_body
from tests.clarify_helpers import CLEAN, add_conflict, make_project, seed_requirement, seed_slow_report, use_llm
from tests.test_project_summary import add_task


@pytest.fixture
def project(client, make_user):
    return make_project(client, make_user)


def from_lists(client, project) -> dict:
    """The old computation of frontend/app/(dashboard)/home/page.tsx attentionFor, from the list endpoints."""

    def get(path):
        res = call(client, project, "GET", path)
        assert res.status_code == 200, res.text
        return res.json()

    requirements = get("/requirements")
    open_ids = {r["id"] for r in requirements if r["status"] not in ("rejected", "merged")}
    board = get("/tasks?needs_review=true")
    return {
        "conflicts": sum(
            1
            for f in get("/requirements/findings")
            if f["category"] == "conflict" and f["status"] != "rejected" and f["requirement_id"] in open_ids
        ),
        "questions_shared": sum(1 for q in get("/clarifications/questions") if q["state"] == "shared"),
        "tasks_need_review": sum(1 for g in board["groups"] for t in g["tasks"] if t["needs_review"]),
        "approved_untested": sum(1 for r in requirements if r["approval"] and r["test_case_count"] == 0),
    }


def attention(client, project) -> dict:
    res = call(client, project, "GET", "/attention")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data.pop("project_id") == project[2]
    return data


def test_empty_project(client, project):
    assert attention(client, project) == from_lists(client, project) == {
        "conflicts": 0,
        "questions_shared": 0,
        "tasks_need_review": 0,
        "approved_untested": 0,
    }


def test_counts_match_the_lists(client, project, db_session_factory):
    headers, base, pid = project
    untested = seed_requirement(db_session_factory, pid, CLEAN)
    tested = seed_requirement(db_session_factory, pid, "The admin shall export the monthly sales report.")
    revised = seed_requirement(db_session_factory, pid, "The customer shall reset the password by email.")
    approve(client, project, untested)
    approve(client, project, tested)
    approve(client, project, revised)
    res = call(client, project, "POST", f"/requirements/{tested}/test-cases", case_body())
    assert res.status_code in (200, 201), res.text
    # A new version ends the approval, so this one no longer counts as approved
    res = call(client, project, "PATCH", f"/requirements/{revised}", {"statement": "The customer shall sign in by phone."})
    assert res.status_code == 200, res.text

    # Conflicts: an open one counts; a rejected one, and one on a merged requirement, do not
    newer = seed_requirement(db_session_factory, pid, "The admin shall export the order list as PDF.")
    merged = seed_requirement(db_session_factory, pid, "The admin shall export orders as XML.", status="merged")
    add_conflict(db_session_factory, newer, untested)
    add_conflict(db_session_factory, merged, untested)
    rejected = add_conflict(db_session_factory, newer, tested)
    with db_session_factory() as db:
        db.get(ValidationFinding, rejected).status = "rejected"
        db.commit()

    # Tasks: one needs review, one does not
    add_task(db_session_factory, pid, untested, 1)
    add_task(db_session_factory, pid, tested, 2)
    with db_session_factory() as db:
        db.scalar(select(Task).where(Task.requirement_id == untested)).needs_review = True
        db.commit()

    # Questions: three generated; two shared in one link, then that link expires and one is shared again
    rid = seed_slow_report(db_session_factory, pid)
    use_llm()
    assert client.post(f"{base}/requirements/{rid}/questions/generate", headers=headers).json()["created"] == 3
    asked = [q["id"] for q in client.get(f"{base}/clarifications/questions", headers=headers).json()]
    assert client.post(f"{base}/clarifications/links", json={"question_ids": asked[:2]}, headers=headers).status_code == 201
    with db_session_factory() as db:
        db.scalar(select(ClarificationLink)).expires_at = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert client.post(f"{base}/clarifications/links", json={"question_ids": asked[:1]}, headers=headers).status_code == 201

    expected = from_lists(client, project)
    assert expected == {"conflicts": 1, "questions_shared": 1, "tasks_need_review": 1, "approved_untested": 1}
    assert attention(client, project) == expected


def test_other_user_cannot_read_attention(client, make_user, project):
    _, bob = make_user()
    assert client.get(f"{project[1]}/attention", headers=bob).status_code == 404
    assert client.get(f"{project[1]}/attention").status_code == 401
