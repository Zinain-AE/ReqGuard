"""The verdict of a release readiness report (Step 12, FR-17): fixed rules over stored data, no AI.

Three levels: "not_ready", "needs_attention", "ready_to_review". The worst rule that fires sets the verdict; every
rule that fires is listed as a reason. Low and dismissed findings do not change the verdict. Rule 7: the wording
stays cautious, and every verdict carries DISCLAIMER: "ready to review" means no rule fired, not that the release
is safe.
"""

from dataclasses import dataclass, field

NOT_READY = "not_ready"
NEEDS_ATTENTION = "needs_attention"
READY = "ready_to_review"
VERDICT_LABELS = {NOT_READY: "Not ready", NEEDS_ATTENTION: "Needs attention", READY: "Ready to review"}
DISCLAIMER = "This verdict comes from fixed rules over stored data. It is not proof that the release is safe."


@dataclass(frozen=True)
class VerdictRule:
    id: str
    level: str
    fires_when: str


VERDICT_RULES = (
    VerdictRule("NR-1", NOT_READY, "An open high-severity code finding in the compared range."),
    VerdictRule("NR-2", NOT_READY, "An approved requirement has an open high-severity requirement finding."),
    VerdictRule("NA-1", NEEDS_ATTENTION, "A high-severity code finding is acknowledged but not dismissed."),
    VerdictRule("NA-2", NEEDS_ATTENTION, "An open medium-severity code finding."),
    VerdictRule("NA-3", NEEDS_ATTENTION, "An approved requirement has no linked tests (Not started or Code only)."),
    VerdictRule("NA-4", NEEDS_ATTENTION, "Clarification questions have no answer yet."),
    VerdictRule("NA-5", NEEDS_ATTENTION, "No change detection run for the report (no repository or not analysed)."),
    VerdictRule("NA-6", NEEDS_ATTENTION, "The report's head commit is not the repository's analysed head."),
    VerdictRule("NA-7", NEEDS_ATTENTION, "No requirement is approved yet."),
)
RULES_BY_ID = {rule.id: rule for rule in VERDICT_RULES}


@dataclass
class VerdictFacts:
    open_high: int = 0
    acknowledged_high: int = 0
    open_medium: int = 0
    approved: int = 0
    # Codes of approved requirements with an open high validation finding / without tests
    approved_open_high: list[str] = field(default_factory=list)
    approved_without_tests: list[str] = field(default_factory=list)
    unanswered_questions: int = 0
    has_run: bool = False
    stale_head: bool = False


@dataclass(frozen=True)
class Reason:
    rule: str
    level: str
    text: str

    def to_dict(self) -> dict:
        return {"rule": self.rule, "level": self.level, "text": self.text}


def _codes(codes: list[str], limit: int = 5) -> str:
    shown = ", ".join(codes[:limit])
    return f"{shown} and {len(codes) - limit} more" if len(codes) > limit else shown


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def evaluate(facts: VerdictFacts) -> tuple[str, list[Reason]]:
    """(verdict, reasons). Reasons are in rule order: the Not ready ones first."""
    reasons: list[Reason] = []

    def add(rule: str, text: str) -> None:
        reasons.append(Reason(rule, RULES_BY_ID[rule].level, text))

    if facts.open_high:
        add("NR-1", f"{_plural(facts.open_high, 'open high-severity code finding')} in this range to check.")
    if facts.approved_open_high:
        add(
            "NR-2",
            f"Approved requirement(s) with an open high-severity requirement finding: "
            f"{_codes(facts.approved_open_high)}.",
        )
    if facts.acknowledged_high:
        add(
            "NA-1", f"{_plural(facts.acknowledged_high, 'high-severity code finding')} acknowledged but not resolved."
        )
    if facts.open_medium:
        add("NA-2", f"{_plural(facts.open_medium, 'open medium-severity code finding')}.")
    if facts.approved_without_tests:
        add("NA-3", f"Potential test gap: no linked tests for {_codes(facts.approved_without_tests)}.")
    if facts.unanswered_questions:
        add("NA-4", f"{_plural(facts.unanswered_questions, 'clarification question')} without an answer.")
    if not facts.has_run:
        add("NA-5", "No change detection run: connect and analyse the repository to compare commits.")
    if facts.stale_head:
        add("NA-6", "The compared head is not the latest analysed commit; the report may be out of date.")
    if not facts.approved:
        add("NA-7", "No requirement is approved yet, so there is little to check against.")

    if any(r.level == NOT_READY for r in reasons):
        return NOT_READY, reasons
    if reasons:
        return NEEDS_ATTENTION, reasons
    return READY, reasons
