"""The pull request comment (Step 12, FR-18): a short markdown summary of a stored report.

A hidden marker names the project, so a re-run finds and edits the same comment instead of adding a new one.
"""

from app.reports.readiness_export import SEVERITY_LABELS, STATUS_LABELS, range_text
from app.schemas.reports import ReportOut

TOP_FINDINGS = 5
VERDICT_ICONS = {"not_ready": "🔴", "needs_attention": "🟠", "ready_to_review": "🟢"}


def marker(project_id: int) -> str:
    return f"<!-- reqguard-report project:{project_id} -->"


def _cell(text: str | None) -> str:
    """Text for one markdown table cell: one line, no pipes, no HTML."""
    clean = " ".join((text or "").split()).replace("|", "\\|").replace("<", "&lt;").replace(">", "&gt;")
    return clean[:200] + ("…" if len(clean) > 200 else "")


def build_comment(report: ReportOut, link: str) -> str:
    c = report.content
    s = c.summary
    open_ = s.findings.open
    req = s.requirement_findings
    req_cell = f"{req.open.get('high', 0)} / {req.open.get('medium', 0)} / {req.open.get('low', 0)}" if req else "-"
    lines = [
        marker(c.project.id),
        f"### {VERDICT_ICONS[report.verdict]} ReqGuard release readiness: {report.verdict_label}",
        "",
        f"**{_cell(c.project.name)}** · `{range_text(report)}`",
        "",
    ]
    for reason in report.reasons:
        lines.append(f"- {_cell(reason.text)}")
    if not report.reasons:
        lines.append("- No verdict rule fired.")
    lines += [
        "",
        "| Approved requirements | Without tests | Code findings (H / M / L) | Requirement findings (H / M / L) "
        "| Unanswered questions |",
        "|---|---|---|---|---|",
        f"| {s.requirements.approved} | {len(c.without_tests)} | "
        f"{open_.get('high', 0)} / {open_.get('medium', 0)} / {open_.get('low', 0)} | {req_cell} | "
        f"{s.clarifications.unanswered} |",
        "",
    ]
    top = c.findings[:TOP_FINDINGS]
    if top:
        lines += [
            "**Top code findings**",
            "",
            "| Severity | Finding | Requirement | Recommended check |",
            "|---|---|---|---|",
        ]
        for f in top:
            lines.append(
                f"| {SEVERITY_LABELS[f.severity]} ({STATUS_LABELS[f.status].lower()}) | {_cell(f.title)} | "
                f"{_cell(f.requirement_code or '-')} | {_cell(f.recommended_check)} |"
            )
        if len(c.findings) > TOP_FINDINGS:
            lines.append(f"\n…and {len(c.findings) - TOP_FINDINGS} more in the full report.")
        lines.append("")
    lines += [
        f"[Open the full report in ReqGuard]({link})",
        "",
        f"<sub>{report.disclaimer} Updated on each run.</sub>",
    ]
    return "\n".join(lines)
