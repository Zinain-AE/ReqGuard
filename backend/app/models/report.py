"""Release readiness reports (Step 12, FR-17/FR-18).

`ReleaseReport`: a stored snapshot of one generated report. `content` holds everything the page, the PDF and the CSV
show (app/schemas/reports.py ReportContent), so an earlier report still reads the same after the data changes.
The verdict comes from fixed rules (app/reports/verdict.py); the optional plain-language summary is an AI
suggestion (`summary_origin` "ai", `summary_status` "suggested").

`ReportPrComment`: the one GitHub comment per pull request; a re-run edits it instead of adding a new one.

`CiKey`: one key per project for the GitHub Actions call. Only its SHA-256 hash and last four characters are kept;
the key is shown once when it is made.
"""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, JsonType

REPORT_TRIGGERS = ("manual", "pr", "ci")
VERDICTS = ("ready_to_review", "needs_attention", "not_ready")


class ReleaseReport(Base):
    __tablename__ = "release_reports"
    __table_args__ = (
        CheckConstraint(f"trigger IN {REPORT_TRIGGERS}", name="trigger"),
        CheckConstraint(f"verdict IN {VERDICTS}", name="verdict"),
        Index("ix_release_reports_project_id_created_at", "project_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    repository_id: Mapped[int | None] = mapped_column(ForeignKey("repositories.id", ondelete="SET NULL"))
    run_id: Mapped[int | None] = mapped_column(ForeignKey("analysis_runs.id", ondelete="SET NULL"))
    base_sha: Mapped[str | None] = mapped_column(String(40))
    head_sha: Mapped[str | None] = mapped_column(String(40))
    pr_number: Mapped[int | None] = mapped_column(Integer)
    trigger: Mapped[str] = mapped_column(String(10))
    verdict: Mapped[str] = mapped_column(String(20))
    # [{rule, level, text}] (app/reports/verdict.py)
    reasons: Mapped[list[dict]] = mapped_column(JsonType, default=list, server_default="[]")
    content: Mapped[dict] = mapped_column(JsonType, default=dict, server_default="{}")
    summary_text: Mapped[str | None] = mapped_column(Text)
    summary_origin: Mapped[str | None] = mapped_column(String(10))
    summary_status: Mapped[str | None] = mapped_column(String(20))
    summary_model: Mapped[str | None] = mapped_column(String(100))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    created_by: Mapped["User | None"] = relationship()  # noqa: F821


class ReportPrComment(Base):
    __tablename__ = "report_pr_comments"
    __table_args__ = (UniqueConstraint("repository_id", "pr_number"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    repository_id: Mapped[int] = mapped_column(ForeignKey("repositories.id", ondelete="CASCADE"))
    pr_number: Mapped[int] = mapped_column(Integer)
    github_comment_id: Mapped[int] = mapped_column(BigInteger)
    html_url: Mapped[str] = mapped_column(Text)
    report_id: Mapped[int | None] = mapped_column(ForeignKey("release_reports.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class CiKey(Base):
    __tablename__ = "ci_keys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True)
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    hint: Mapped[str] = mapped_column(String(8))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
