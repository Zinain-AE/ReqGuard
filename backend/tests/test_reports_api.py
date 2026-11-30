"""Step 12 (FR-17): release readiness reports end to end: content, verdict, stored snapshots, ranges, the AI summary
and the PDF/CSV exports. GitHub is faked with respx; no network.

The sample repo's explicit links: REQ-001 and REQ-002 -> app/auth.py with one test function each; REQ-003 ->
app/broken.py with no test (so it is "Code only", a potential test gap).
"""

import io
from datetime import timedelta

import pytest
import respx
from pypdf import PdfReader
from sqlalchemy import select, update

from app.ai.llm import LLMError
from app.models import (
    ClarificationAnswer,
    ClarificationQuestion,
    ReleaseReport,
    RequirementApproval,
    RequirementVersion,
)
from tests.case_helpers import call
from tests.clarify_helpers import make_project, use_llm
from tests.report_helpers import UNTESTED_CHANGE, FakePullRequests, generate, reasons
from tests.trace_helpers import T0, analyze, connect, embed_by_topic, requirements


@pytest.fixture
def github():
    with respx.mock(assert_all_called=False) as router:
        yield FakePullRequests(router)


@pytest.fixture
def project(client, make_user):
    return make_project(client, make_user)


@pytest.fixture
def llm():
    return use_llm()


@pytest.fixture
def setup(client, project, github, db_session_factory, fake_models, llm):
    """Three approved requirements, the repo connected and analysed once (no findings yet)."""
    embed_by_topic(fake_models)
    ids = requirements(client, project, db_session_factory)
    with db_session_factory() as db:
        db.execute(update(RequirementApproval).values(approved_at=T0 - timedelta(days=1)))
        db.execute(update(RequirementVersion).values(created_at=T0 - timedelta(days=2)))
        db.commit()
    connect(client, project)
    analyze(client, project)
    return {"ids": ids}


def high_finding(client, project, github) -> dict:
    """Push an untested change to REQ-003's code and analyse: one open high finding."""
    github.push("Finish the export (REQ-003)", ["app/broken.py"], extra=UNTESTED_CHANGE)
    result = analyze(client, project)
    assert result["drift_high"] == 1
    return next(f for f in call(client, project, "GET", "/analysis").json()["run"]["findings"] if f["severity"] == "high")


def decide(client, project, finding_id: int, action: str) -> None:
    res = call(client, project, "POST", f"/analysis/findings/{finding_id}/{action}", {"note": "checked"})
    assert res.status_code == 200, res.text


# ---------- content and verdict ----------


def test_no_repository_needs_attention(client, project):
    report = generate(client, project)
    assert report["verdict"] == "needs_attention" and report["verdict_label"] == "Needs attention"
    assert reasons(report) == ["NA-5", "NA-7"]
    assert "not proof that the release is safe" in report["disclaimer"]
    content = report["content"]
    assert content["repository"] is None and content["impact"] is None and content["range"]["head_sha"] is None
    assert any("No GitHub repository is connected" in n for n in content["notices"])
    assert report["summary_text"] is None  # no LLM configured: no summary, no notice
    assert not any("AI summary" in n for n in content["notices"])


def test_report_content_after_analysis(client, project, setup, github):
    report = generate(client, project)
    assert report["trigger"] == "manual" and report["created_by"]
    assert report["verdict"] == "needs_attention"
    assert reasons(report) == ["NA-3"]
    assert report["reasons"][0]["text"] == "Potential test gap: no linked tests for REQ-003."

    content = report["content"]
    assert content["project"]["name"] == "Acme Shop"
    assert content["repository"] == {
        "full_name": "acme/shop",
        "url": "https://github.com/acme/shop",
        "default_branch": "main",
    }
    assert content["range"]["head_sha"] == github.c3 and content["range"]["base_sha"] is None
    assert content["range"]["head_title"] == "Add password reset email (REQ-002)"

    summary = content["summary"]
    assert summary["requirements"]["total"] == 3 and summary["requirements"]["approved"] == 3
    assert summary["requirements"]["by_status"]["accepted"] == 3
    assert summary["coverage"]["total"] == 3
    assert summary["coverage"]["counts"]["code_and_tests"] == 2 and summary["coverage"]["counts"]["code_only"] == 1
    assert summary["findings"]["open"] == {"low": 0, "medium": 0, "high": 0}
    assert summary["clarifications"] == {"total": 0, "answered": 0, "unanswered": 0}
    assert summary["tasks"]["total"] == 0 and set(summary["tasks"]["by_status"]) == {
        "suggested",
        "assigned",
        "in_progress",
        "done",
    }

    assert [(u["code"], u["coverage"]) for u in content["without_tests"]] == [("REQ-003", "code_only")]
    coverage = {row["code"]: row for row in content["coverage"]}
    assert coverage["REQ-001"]["coverage"] == "code_and_tests"
    assert coverage["REQ-001"]["tests"] == ["tests/test_auth.py::test_req_001_login_with_valid_password"]
    assert coverage["REQ-003"]["tests"] == []
    assert content["findings"] == []
    assert content["impact"]["counts"].get("modified", 0) == 0


def test_open_high_finding_is_not_ready_with_evidence(client, project, setup, github):
    finding = high_finding(client, project, github)
    report = generate(client, project)
    assert report["verdict"] == "not_ready"
    assert reasons(report) == ["NR-1", "NA-3"]

    content = report["content"]
    assert content["summary"]["findings"]["open"]["high"] == 1
    top = content["findings"][0]
    assert top["id"] == finding["id"] and top["severity"] == "high" and top["status"] == "open"
    assert top["category"] == "test_gap" and top["requirement_code"] == "REQ-003"
    assert "possible test gap" in top["title"] and top["recommended_check"]
    assert [f["path"] for f in top["files"]] == ["app/broken.py"]
    assert [(f["qualname"], f["change"]) for f in top["functions"]] == [("ok", "added")]
    assert content["impact"]["counts"]["modified"] == 1
    assert [r["code"] for r in content["impact"]["requirements"]] == ["REQ-003"]
    assert content["range"]["base_sha"] == github.c3 and content["range"]["head_sha"] == github.head


def test_acknowledged_high_needs_attention_and_dismissed_is_left_out(client, project, setup, github):
    finding = high_finding(client, project, github)
    decide(client, project, finding["id"], "acknowledge")
    acknowledged = generate(client, project)
    assert acknowledged["verdict"] == "needs_attention"
    assert reasons(acknowledged)[0] == "NA-1"
    assert acknowledged["content"]["findings"][0]["status"] == "acknowledged"
    assert acknowledged["content"]["findings"][0]["note"] == "checked"

    decide(client, project, finding["id"], "dismiss")
    dismissed = generate(client, project)
    assert "NA-1" not in reasons(dismissed) and "NR-1" not in reasons(dismissed)
    assert dismissed["content"]["findings"] == []
    assert dismissed["content"]["summary"]["findings"]["dismissed"] == 1


def test_reports_are_stored_snapshots(client, project, setup, github):
    finding = high_finding(client, project, github)
    first = generate(client, project)
    decide(client, project, finding["id"], "dismiss")
    second = generate(client, project)
    assert second["verdict"] != first["verdict"]

    # The first report still reads as it did
    again = call(client, project, "GET", f"/reports/{first['id']}").json()
    assert again["verdict"] == "not_ready" and again["content"] == first["content"]

    listed = call(client, project, "GET", "/reports").json()
    assert [r["id"] for r in listed] == [second["id"], first["id"]]
    assert listed[1]["open_high"] == 1 and listed[1]["verdict_label"] == "Not ready"
    assert listed[0]["approved"] == 3 and listed[0]["head_sha"] == github.head


def test_report_for_a_chosen_range(client, project, setup, github):
    old_head = github.c3
    new_head = github.push("Finish the export (REQ-003)", ["app/broken.py"], extra=UNTESTED_CHANGE)
    analyze(client, project)

    ranged = generate(client, project, {"base_sha": old_head, "head_sha": new_head})
    assert (ranged["content"]["range"]["base_sha"], ranged["content"]["range"]["head_sha"]) == (old_head, new_head)
    assert ranged["verdict"] == "not_ready"

    # An older head than the analysed one: the report says it may be out of date
    stale = generate(client, project, {"head_sha": old_head})
    assert stale["content"]["range"]["head_sha"] == old_head
    assert "NA-6" in reasons(stale)

    bad = call(client, project, "POST", "/reports", {"base_sha": "a" * 40, "head_sha": new_head})
    assert bad.status_code == 422
    assert call(client, project, "POST", "/reports", {"head_sha": "not-a-sha"}).status_code == 422


def test_unanswered_clarifications_are_counted(client, project, setup, db_session_factory):
    rid = setup["ids"][0]
    with db_session_factory() as db:
        open_q = ClarificationQuestion(requirement_id=rid, text="Which email providers?", origin="ai", status="accepted")
        answered = ClarificationQuestion(requirement_id=rid, text="Max length?", origin="ai", status="accepted")
        rejected = ClarificationQuestion(requirement_id=rid, text="Colour?", origin="ai", status="rejected")
        db.add_all([open_q, answered, rejected])
        db.flush()
        db.add(ClarificationAnswer(question_id=answered.id, requirement_id=rid, text="100 characters"))
        db.commit()
    report = generate(client, project)
    assert report["content"]["summary"]["clarifications"] == {"total": 2, "answered": 1, "unanswered": 1}
    assert "NA-4" in reasons(report)


def test_other_users_cannot_read_reports(client, project, setup, make_user):
    report = generate(client, project)
    _, other = make_user()
    assert client.get(f"/projects/{project[2]}/reports/{report['id']}", headers=other).status_code == 404
    assert client.get(f"/projects/{project[2]}/reports", headers=other).status_code == 404
    assert call(client, project, "GET", "/reports/999999").status_code == 404


# ---------- AI summary ----------


def test_ai_summary_is_a_stored_suggestion(client, project, setup, github, llm):
    high_finding(client, project, github)
    report = generate(client, project)
    assert report["summary_text"] == "Fake summary: the rules flag possible gaps."
    assert (report["summary_origin"], report["summary_status"]) == ("ai", "suggested")
    sent = llm.report_summary_calls[-1]
    assert sent["verdict"] == "Not ready"
    assert sent["counts"]["open_code_findings_by_severity"]["high"] == 1
    assert sent["findings"][0]["requirement"] == "REQ-003"
    assert sent["without_tests"] == ["REQ-003"]


def test_failed_or_empty_ai_summary_does_not_block_the_report(client, project, setup, llm):
    llm.report_summary_fail = LLMError("The AI returned an invalid answer twice. Try again.")
    failed = generate(client, project)
    assert failed["summary_text"] is None and failed["verdict"] == "needs_attention"
    assert any(n.startswith("No AI summary this time") for n in failed["content"]["notices"])

    llm.report_summary_fail = None
    llm.report_summary = {"summary": "", "not_enough_information": True}
    empty = generate(client, project)
    assert empty["summary_text"] is None
    assert "No AI summary: not enough information in the report." in empty["content"]["notices"]


# ---------- exports ----------


def test_csv_export_has_the_tables(client, project, setup, github):
    high_finding(client, project, github)
    report = generate(client, project)
    res = call(client, project, "GET", f"/reports/{report['id']}/export.csv")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    assert f"release-report-{report['id']}" in res.headers["content-disposition"]
    text = res.content.decode("utf-8-sig")
    lines = text.splitlines()
    assert lines[0] == "Project,Acme Shop"
    assert "Verdict,Not ready" in lines
    for header in ("Summary", "Code findings", "Coverage"):
        assert header in lines
    assert "Approved requirements,3" in lines
    assert any(line.startswith("High,Open,test_gap,") and "REQ-003" in line for line in lines)
    assert any(line.startswith("REQ-003,") and "Code only" in line for line in lines)


def test_pdf_export_has_the_key_text(client, project, setup, github):
    high_finding(client, project, github)
    report = generate(client, project)
    res = call(client, project, "GET", f"/reports/{report['id']}/export.pdf")
    assert res.status_code == 200 and res.headers["content-type"] == "application/pdf"
    assert res.headers["content-disposition"].endswith('.pdf"')
    assert res.content.startswith(b"%PDF") and len(res.content) > 2000
    text = " ".join(" ".join(page.extract_text().split()) for page in PdfReader(io.BytesIO(res.content)).pages)
    for expected in (
        "Release readiness report",
        "Acme Shop",
        "acme/shop",
        "Verdict: Not ready",
        "not proof that the release is safe",
        "Summary (AI suggestion)",
        "Code findings",
        "possible test gap",
        "Approved requirements without tests",
        "REQ-003",
        "Coverage",
        "Change impact",
        github.head[:7],
    ):
        assert expected in text, expected


def test_pdf_handles_non_latin_text(client, make_user, db_session_factory):
    project = make_project(client, make_user, name="দোকান & <Shop>")
    report = generate(client, project)
    res = call(client, project, "GET", f"/reports/{report['id']}/export.pdf")
    assert res.status_code == 200 and res.content.startswith(b"%PDF")
    with db_session_factory() as db:
        assert db.scalar(select(ReleaseReport.content).where(ReleaseReport.id == report["id"]))["project"]["name"] == (
            "দোকান & <Shop>"
        )


# ---------- code findings vs requirement findings ----------


def test_requirement_findings_are_counted_apart_from_code_findings(client, project, setup, github, db_session_factory):
    """A high validation finding on an approved requirement gives Not ready (NR-2) with no code finding: the counts
    must show it as a requirement finding, so the reason matches the numbers."""
    from tests.clarify_helpers import add_conflict

    add_conflict(db_session_factory, setup["ids"][0], setup["ids"][1])  # REQ-001, high
    add_conflict(db_session_factory, setup["ids"][2], setup["ids"][1], severity="medium")  # REQ-003, medium
    report = generate(client, project)
    assert report["verdict"] == "not_ready"
    assert reasons(report)[0] == "NR-2"
    assert report["reasons"][0]["text"] == "Approved requirement(s) with an open high-severity requirement finding: REQ-001."

    summary = report["content"]["summary"]
    assert summary["findings"]["open"] == {"low": 0, "medium": 0, "high": 0}  # code findings
    assert summary["requirement_findings"] == {"open": {"low": 0, "medium": 1, "high": 1}, "high_requirements": ["REQ-001"]}
    listed = call(client, project, "GET", "/reports").json()[0]
    assert (listed["open_high"], listed["requirement_high"]) == (0, 1)

    lines = call(client, project, "GET", f"/reports/{report['id']}/export.csv").content.decode("utf-8-sig").splitlines()
    assert "Code findings open: High,0" in lines
    assert "Requirement findings open: High,1" in lines
    assert "Approved requirements with a high requirement finding,REQ-001" in lines
    assert "Code findings" in lines

    pdf = call(client, project, "GET", f"/reports/{report['id']}/export.pdf").content
    text = " ".join(" ".join(page.extract_text().split()) for page in PdfReader(io.BytesIO(pdf)).pages)
    assert "Code findings open: High 0" in text
    assert "Requirement findings open: High 1" in text
    assert "Open validation findings on approved requirements (high / medium / low): 1 / 1 / 0." in text
    assert "With a high one: REQ-001." in text


def test_rejected_requirement_findings_are_not_counted(client, project, setup, db_session_factory):
    from app.models import ValidationFinding
    from tests.clarify_helpers import add_conflict

    finding_id = add_conflict(db_session_factory, setup["ids"][0], setup["ids"][1])
    with db_session_factory() as db:
        db.get(ValidationFinding, finding_id).status = "rejected"
        db.commit()
    report = generate(client, project)
    assert "NR-2" not in reasons(report)
    assert report["content"]["summary"]["requirement_findings"]["open"]["high"] == 0


def test_older_reports_without_requirement_counts_still_open(client, project, setup, db_session_factory):
    report = generate(client, project)
    with db_session_factory() as db:
        row = db.get(ReleaseReport, report["id"])
        content = dict(row.content)
        content["summary"] = {k: v for k, v in content["summary"].items() if k != "requirement_findings"}
        row.content = content
        db.commit()
    again = call(client, project, "GET", f"/reports/{report['id']}").json()
    assert again["content"]["summary"]["requirement_findings"] is None
    assert call(client, project, "GET", "/reports").json()[0]["requirement_high"] is None
    lines = call(client, project, "GET", f"/reports/{report['id']}/export.csv").content.decode("utf-8-sig").splitlines()
    assert "Requirement findings open,not counted in this report" in lines
    assert call(client, project, "GET", f"/reports/{report['id']}/export.pdf").status_code == 200
