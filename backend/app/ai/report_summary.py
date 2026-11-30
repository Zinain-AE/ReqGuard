"""Plain-language summary of a release readiness report (Step 12, prompt "report_summary").

The LLM only rewords stored facts: the verdict, the rules that fired, the counts and the top findings. Its text is
an AI suggestion (origin "ai", status "suggested"). When no LLM is set up, or it fails or says "not enough
information", the report is stored without a summary; this never blocks a report.
"""

from dataclasses import dataclass

from app.ai.llm import LLMClient, LLMError, now
from app.reports.verdict import VERDICT_LABELS, Reason
from app.schemas.reports import ReportContent, ReportSummaryAnswer

LLM_SECONDS = 60.0
MAX_FINDINGS = 10
MAX_UNTESTED = 10


@dataclass
class SummaryResult:
    text: str | None = None
    model: str | None = None
    notice: str | None = None


def summary_variables(content: ReportContent, verdict: str, reasons: list[Reason]) -> dict:
    s = content.summary
    return {
        "verdict": VERDICT_LABELS[verdict],
        "reasons": [r.text for r in reasons] or "(no rule fired)",
        "counts": {
            "approved_requirements": s.requirements.approved,
            "coverage_of_approved": s.coverage.counts,
            "open_code_findings_by_severity": s.findings.open,
            "acknowledged_code_findings_by_severity": s.findings.acknowledged,
            "open_requirement_findings_on_approved_requirements": (
                s.requirement_findings.open if s.requirement_findings else "(not counted)"
            ),
            "unanswered_clarification_questions": s.clarifications.unanswered,
            "tasks_by_status": s.tasks.by_status,
        },
        "findings": [
            {
                "severity": f.severity,
                "status": f.status,
                "title": f.title,
                "requirement": f.requirement_code,
                "recommended_check": f.recommended_check,
            }
            for f in content.findings[:MAX_FINDINGS]
        ]
        or "(none)",
        "without_tests": [u.code for u in content.without_tests[:MAX_UNTESTED]] or "(none)",
    }


def summarize(llm: LLMClient, content: ReportContent, verdict: str, reasons: list[Reason]) -> SummaryResult:
    try:
        answer = llm.complete_json(
            "report_summary",
            summary_variables(content, verdict, reasons),
            ReportSummaryAnswer,
            deadline=now() + LLM_SECONDS,
        )
    except LLMError as exc:
        return SummaryResult(notice=f"No AI summary this time: {exc}")
    if answer.not_enough_information or not answer.summary:
        return SummaryResult(notice="No AI summary: not enough information in the report.")
    return SummaryResult(text=answer.summary, model=getattr(llm, "last_model", None))
