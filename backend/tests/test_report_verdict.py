"""Step 12 (FR-17): the release readiness verdict rules (app/reports/verdict.py). Pure functions, no database."""

import pytest

from app.reports.verdict import (
    DISCLAIMER,
    NEEDS_ATTENTION,
    NOT_READY,
    READY,
    VERDICT_LABELS,
    VERDICT_RULES,
    VerdictFacts,
    evaluate,
)


def clean(**changes) -> VerdictFacts:
    """Facts where no rule fires, with `changes` applied."""
    facts = VerdictFacts(approved=3, has_run=True)
    for name, value in changes.items():
        setattr(facts, name, value)
    return facts


def rules(reasons) -> list[str]:
    return [r.rule for r in reasons]


def test_nothing_fires_gives_ready_to_review():
    verdict, reasons = evaluate(clean())
    assert verdict == READY and reasons == []
    assert VERDICT_LABELS[verdict] == "Ready to review"


@pytest.mark.parametrize(
    ("changes", "rule", "verdict"),
    [
        ({"open_high": 1}, "NR-1", NOT_READY),
        ({"approved_open_high": ["REQ-004"]}, "NR-2", NOT_READY),
        ({"acknowledged_high": 2}, "NA-1", NEEDS_ATTENTION),
        ({"open_medium": 1}, "NA-2", NEEDS_ATTENTION),
        ({"approved_without_tests": ["REQ-003"]}, "NA-3", NEEDS_ATTENTION),
        ({"unanswered_questions": 4}, "NA-4", NEEDS_ATTENTION),
        ({"has_run": False}, "NA-5", NEEDS_ATTENTION),
        ({"stale_head": True}, "NA-6", NEEDS_ATTENTION),
        ({"approved": 0}, "NA-7", NEEDS_ATTENTION),
    ],
)
def test_each_rule(changes, rule, verdict):
    got, reasons = evaluate(clean(**changes))
    assert got == verdict
    assert rules(reasons) == [rule]
    assert reasons[0].level == verdict


def test_every_rule_is_documented_and_tested():
    assert [r.id for r in VERDICT_RULES] == ["NR-1", "NR-2", "NA-1", "NA-2", "NA-3", "NA-4", "NA-5", "NA-6", "NA-7"]


def test_acknowledged_high_is_needs_attention_not_not_ready():
    verdict, reasons = evaluate(clean(acknowledged_high=1, open_medium=0))
    assert verdict == NEEDS_ATTENTION and rules(reasons) == ["NA-1"]


def test_low_findings_do_not_change_the_verdict():
    # Low and dismissed findings are not facts at all: only high and medium are counted
    assert evaluate(clean())[0] == READY


def test_worst_rule_wins_and_all_reasons_are_listed_in_rule_order():
    verdict, reasons = evaluate(
        clean(open_medium=2, open_high=1, unanswered_questions=1, approved_without_tests=["REQ-001", "REQ-002"])
    )
    assert verdict == NOT_READY
    assert rules(reasons) == ["NR-1", "NA-2", "NA-3", "NA-4"]
    assert reasons[2].text == "Potential test gap: no linked tests for REQ-001, REQ-002."


def test_long_code_lists_are_shortened():
    codes = [f"REQ-{n:03d}" for n in range(1, 9)]
    _, reasons = evaluate(clean(approved_without_tests=codes))
    assert reasons[0].text.endswith("REQ-005 and 3 more.")


def test_wording_is_cautious():
    _, reasons = evaluate(
        VerdictFacts(open_high=1, approved_open_high=["REQ-001"], acknowledged_high=1, open_medium=1,
                     approved_without_tests=["REQ-002"], unanswered_questions=1, stale_head=True)
    )
    text = " ".join(r.text for r in reasons).lower()
    for word in ("safe", "guarantee", "bug-free", "will fail"):
        assert word not in text
    assert "not proof that the release is safe" in DISCLAIMER
