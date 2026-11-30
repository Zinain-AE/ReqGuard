"""Release readiness report as PDF and CSV (Step 12, FR-17), built from the stored snapshot.

PDF: project, repository and commit range, the verdict with its reasons and the disclaimer, the AI summary (marked
as a suggestion), the summary table, findings, approved requirements without tests, the coverage table and the
change impact. CSV: the same tables in blank-row separated sections (Summary, Findings, Coverage).
"""

import csv
import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.reports.test_case_export import _latin, csv_cell, stamp
from app.reports.trace_export import COVERAGE_LABELS
from app.schemas.reports import ReportOut

SEVERITY_LABELS = {"high": "High", "medium": "Medium", "low": "Low"}
STATUS_LABELS = {"open": "Open", "acknowledged": "Acknowledged", "dismissed": "Dismissed"}
REQUIREMENT_STATUS_LABELS = {
    "suggested": "Suggested",
    "accepted": "Accepted",
    "edited": "Edited",
    "rejected": "Rejected",
    "merged": "Merged",
}
TASK_STATUS_LABELS = {"suggested": "Not assigned", "assigned": "Assigned", "in_progress": "In progress", "done": "Done"}
VERDICT_COLORS = {"not_ready": "#B42318", "needs_attention": "#B54708", "ready_to_review": "#067647"}
TRIGGER_LABELS = {"manual": "Reports page", "pr": "Pull request", "ci": "GitHub Actions"}


def short(sha: str | None) -> str:
    return sha[:7] if sha else "-"


def range_text(report: ReportOut) -> str:
    r = report.content.range
    if not r.head_sha:
        return "No commits compared"
    head = short(r.head_sha)
    text = f"{short(r.base_sha)}..{head}" if r.base_sha else f"{head} (first analysed commit)"
    if r.pr_number:
        text += f" - pull request #{r.pr_number}"
    return text


def requirement_finding_rows(report: ReportOut) -> list[tuple[str, str]]:
    """Open validation findings on approved requirements (what verdict rule NR-2 looks at)."""
    counts = report.content.summary.requirement_findings
    if counts is None:
        return [("Requirement findings open", "not counted in this report")]
    rows = [
        (f"Requirement findings open: {SEVERITY_LABELS[k]}", str(counts.open.get(k, 0)))
        for k in ("high", "medium", "low")
    ]
    if counts.high_requirements:
        rows.append(("Approved requirements with a high requirement finding", ", ".join(counts.high_requirements)))
    return rows


def summary_rows(report: ReportOut) -> list[tuple[str, str]]:
    """(label, value) rows shared by the PDF and the CSV."""
    s = report.content.summary
    req = s.requirements
    rows: list[tuple[str, str]] = [
        ("Requirements", str(req.total)),
        *[
            (f"Requirements: {REQUIREMENT_STATUS_LABELS.get(k, k)}", str(v))
            for k, v in req.by_status.items()
            if v
        ],
        ("Approved requirements", str(req.approved)),
        *[(f"Coverage: {COVERAGE_LABELS.get(k, k)}", str(v)) for k, v in s.coverage.counts.items()],
        *[
            (f"Code findings open: {SEVERITY_LABELS[k]}", str(s.findings.open.get(k, 0)))
            for k in ("high", "medium", "low")
        ],
        *[
            (f"Code findings acknowledged: {SEVERITY_LABELS[k]}", str(s.findings.acknowledged.get(k, 0)))
            for k in ("high", "medium", "low")
        ],
        ("Code findings dismissed", str(s.findings.dismissed)),
        *requirement_finding_rows(report),
        ("Clarification questions without an answer", str(s.clarifications.unanswered)),
        ("Tasks", str(s.tasks.total)),
        *[(f"Tasks: {TASK_STATUS_LABELS.get(k, k)}", str(v)) for k, v in s.tasks.by_status.items() if v],
    ]
    return rows


# ---------- CSV ----------


def build_csv(report: ReportOut, at: datetime) -> bytes:
    """UTF-8 with a byte order mark, so spreadsheet programs show every language correctly."""
    c = report.content
    out = io.StringIO()
    writer = csv.writer(out)

    def row(*cells: object) -> None:
        writer.writerow([csv_cell(v) for v in cells])

    row("Project", c.project.name)
    row("Repository", c.repository.full_name if c.repository else "not connected")
    row("Range", range_text(report))
    row("Base commit", c.range.base_sha or "")
    row("Head commit", c.range.head_sha or "")
    row("Report", f"#{report.id} generated {stamp(report.created_at)}")
    row("Exported", stamp(at))
    row("Verdict", report.verdict_label)
    for reason in report.reasons:
        row("Reason", f"{reason.rule}: {reason.text}")
    row("Note", report.disclaimer)
    writer.writerow([])

    row("Summary")
    row("Item", "Count")
    for label, value in summary_rows(report):
        row(label, value)
    writer.writerow([])

    row("Code findings")
    row("Severity", "Status", "Category", "Title", "Requirement", "Files", "Recommended check", "Note")
    for f in c.findings:
        row(
            SEVERITY_LABELS[f.severity],
            STATUS_LABELS[f.status],
            f.category,
            f.title,
            f.requirement_code or "",
            "; ".join(file.path for file in f.files),
            f.recommended_check,
            f.note or "",
        )
    writer.writerow([])

    row("Coverage")
    row("Requirement", "Statement", "Module", "Coverage", "Reason", "Tests", "Criteria with a linked test")
    for r in c.coverage:
        row(
            r.code,
            r.statement,
            r.module or "",
            COVERAGE_LABELS[r.coverage],
            r.reason,
            "; ".join(r.tests),
            f"{r.criteria_covered}/{r.criteria_total}" if r.criteria_total else "",
        )
    return ("﻿" + out.getvalue()).encode("utf-8")


# ---------- PDF ----------

GRID = TableStyle(
    [
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#BBBBBB")),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEEEEE")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]
)


def build_pdf(report: ReportOut, at: datetime) -> bytes:
    c = report.content
    styles = getSampleStyleSheet()
    body = styles["BodyText"]
    small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=11)
    note = ParagraphStyle("note", parent=small, textColor=colors.HexColor("#555555"))
    heading = styles["Heading3"]
    verdict_style = ParagraphStyle(
        "verdict", parent=styles["Heading2"], textColor=colors.HexColor(VERDICT_COLORS[report.verdict])
    )

    def p(text: str, style: ParagraphStyle = small) -> Paragraph:
        return Paragraph(text, style)

    def table(header: list[str], rows: list[list[str]], widths: list[float]) -> Table:
        data = [[p(f"<b>{h}</b>") for h in header]] + [[p(cell) for cell in r] for r in rows]
        grid = Table(data, colWidths=[w * mm for w in widths], repeatRows=1)
        grid.setStyle(GRID)
        return grid

    story: list = [
        Paragraph("Release readiness report", styles["Title"]),
        p(f"<b>Project:</b> {_latin(c.project.name)}", body),
        p(f"<b>Repository:</b> {_latin(c.repository.full_name) if c.repository else 'not connected'}", body),
        p(f"<b>Commit range:</b> {_latin(range_text(report))}", body),
    ]
    if c.range.head_title:
        story.append(p(f"<b>Head:</b> {_latin(c.range.head_title)}", body))
    if c.range.pr_title:
        story.append(p(f"<b>Pull request:</b> {_latin(c.range.pr_title)}", body))
    story += [
        p(f"<b>Generated:</b> {stamp(report.created_at)} ({TRIGGER_LABELS[report.trigger]}); exported {stamp(at)}", body),
        Spacer(1, 3 * mm),
        Paragraph(f"Verdict: {report.verdict_label}", verdict_style),
    ]
    for reason in report.reasons:
        story.append(p(f"&bull; {_latin(reason.text)} <font color='#777777'>({reason.rule})</font>"))
    if not report.reasons:
        story.append(p("No verdict rule fired."))
    story += [Spacer(1, 2 * mm), p(_latin(report.disclaimer), note), Spacer(1, 3 * mm)]

    if report.summary_text:
        story += [
            Paragraph("Summary (AI suggestion)", heading),
            p(_latin(report.summary_text), body),
            p("Written by AI from the stored findings only; check it against the tables below.", note),
            Spacer(1, 2 * mm),
        ]

    story += [
        Paragraph("Summary", heading),
        table(["Item", "Count"], [[_latin(label), value] for label, value in summary_rows(report)], [120, 30]),
        Spacer(1, 4 * mm),
        Paragraph("Code findings", heading),
    ]
    if c.findings:
        rows = [
            [
                f"{SEVERITY_LABELS[f.severity]}<br/>{STATUS_LABELS[f.status]}",
                f"<b>{_latin(f.title)}</b><br/>{_latin(f.message)}",
                _latin(f.requirement_code or "-"),
                _latin(f.recommended_check),
            ]
            for f in c.findings
        ]
        story.append(table(["Severity", "Finding", "Req.", "Recommended check"], rows, [22, 70, 18, 60]))
    else:
        story.append(p("No open or acknowledged code findings in this range."))
    req_counts = c.summary.requirement_findings
    if req_counts is not None:
        high = req_counts.high_requirements
        story += [
            Spacer(1, 4 * mm),
            Paragraph("Requirement findings", heading),
            p(
                "Open validation findings on approved requirements (high / medium / low): "
                f"{req_counts.open.get('high', 0)} / {req_counts.open.get('medium', 0)} / "
                f"{req_counts.open.get('low', 0)}."
                + (f" With a high one: {_latin(', '.join(high))}. See the Requirements page." if high else "")
            ),
        ]

    story += [Spacer(1, 4 * mm), Paragraph("Approved requirements without tests", heading)]
    if c.without_tests:
        rows = [[u.code, _latin(u.statement), COVERAGE_LABELS[u.coverage]] for u in c.without_tests]
        story.append(table(["Req.", "Statement", "Coverage"], rows, [20, 125, 25]))
    else:
        story.append(p("Every approved requirement has at least one linked test."))

    story += [Spacer(1, 4 * mm), Paragraph("Coverage", heading)]
    if c.coverage:
        rows = [
            [
                r.code,
                _latin(r.statement),
                COVERAGE_LABELS[r.coverage],
                "<br/>".join(_latin(t) for t in r.tests) or "-",
            ]
            for r in c.coverage
        ]
        story.append(table(["Req.", "Statement", "Coverage", "Tests"], rows, [18, 82, 22, 48]))
    else:
        story.append(p("No approved requirements yet."))

    if c.impact is not None:
        counts = c.impact.counts
        story += [
            Spacer(1, 4 * mm),
            Paragraph("Change impact", heading),
            p(
                f"Files: {counts.get('added', 0)} added, {counts.get('modified', 0)} modified, "
                f"{counts.get('deleted', 0)} deleted, {counts.get('renamed', 0)} renamed. "
                f"Functions changed: {counts.get('functions', 0)}. Components affected: {counts.get('affected', 0)}. "
                f"Requirements affected: {counts.get('requirements', 0)}."
            ),
        ]
        if c.impact.requirements:
            codes = ", ".join(f"{r.code}{'' if r.direct else ' (indirect)'}" for r in c.impact.requirements)
            story.append(p(f"Affected requirements: {_latin(codes)}"))
        if c.impact.dependency_files:
            story.append(p(f"Dependency files changed: {_latin(', '.join(c.impact.dependency_files))}"))

    if c.notices:
        story += [Spacer(1, 4 * mm), Paragraph("Notes", heading)]
        story += [p(f"&bull; {_latin(n)}", note) for n in c.notices]

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"Release readiness - {c.project.name.encode('cp1252', 'replace').decode('cp1252')}",
    )
    doc.build(story)
    return buffer.getvalue()
