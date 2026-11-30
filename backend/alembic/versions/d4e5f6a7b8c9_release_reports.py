"""release readiness reports, pull request comments and CI keys

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-11-30 18:00:00.000000

Step 12: release_reports (a stored snapshot of each generated report), report_pr_comments (the one GitHub comment
per pull request that a re-run updates) and ci_keys (one hashed key per project for the GitHub Actions call).
analysis_runs.trigger also allows "pr" (change detection for a pull request's base..head). Rule 12: the three new
tables get row level security (PostgreSQL only).
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("release_reports", "report_pr_comments", "ci_keys")

JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")

OLD_TRIGGERS = "trigger IN ('analyze', 'manual')"
NEW_TRIGGERS = "trigger IN ('analyze', 'manual', 'pr')"


def _fk(table: str, column: str, target: str, ondelete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{target}.id"], name=op.f(f"fk_{table}_{column}_{target}"), ondelete=ondelete
    )


def upgrade() -> None:
    with op.batch_alter_table("analysis_runs") as batch:
        batch.drop_constraint(op.f("ck_analysis_runs_trigger"), type_="check")
        batch.create_check_constraint(op.f("ck_analysis_runs_trigger"), NEW_TRIGGERS)

    t = "release_reports"
    op.create_table(
        t,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("repository_id", sa.Integer(), nullable=True),
        sa.Column("run_id", sa.Integer(), nullable=True),
        sa.Column("base_sha", sa.String(length=40), nullable=True),
        sa.Column("head_sha", sa.String(length=40), nullable=True),
        sa.Column("pr_number", sa.Integer(), nullable=True),
        sa.Column("trigger", sa.String(length=10), nullable=False),
        sa.Column("verdict", sa.String(length=20), nullable=False),
        sa.Column("reasons", JSON, server_default="[]", nullable=False),
        sa.Column("content", JSON, server_default="{}", nullable=False),
        sa.Column("summary_text", sa.Text(), nullable=True),
        sa.Column("summary_origin", sa.String(length=10), nullable=True),
        sa.Column("summary_status", sa.String(length=20), nullable=True),
        sa.Column("summary_model", sa.String(length=100), nullable=True),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("trigger IN ('manual', 'pr', 'ci')", name=op.f(f"ck_{t}_trigger")),
        sa.CheckConstraint(
            "verdict IN ('ready_to_review', 'needs_attention', 'not_ready')", name=op.f(f"ck_{t}_verdict")
        ),
        _fk(t, "project_id", "projects", "CASCADE"),
        _fk(t, "repository_id", "repositories", "SET NULL"),
        _fk(t, "run_id", "analysis_runs", "SET NULL"),
        _fk(t, "created_by_id", "users", "SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
    )
    op.create_index(op.f(f"ix_{t}_project_id"), t, ["project_id"])

    t = "report_pr_comments"
    op.create_table(
        t,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("repository_id", sa.Integer(), nullable=False),
        sa.Column("pr_number", sa.Integer(), nullable=False),
        sa.Column("github_comment_id", sa.BigInteger(), nullable=False),
        sa.Column("html_url", sa.Text(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        _fk(t, "project_id", "projects", "CASCADE"),
        _fk(t, "repository_id", "repositories", "CASCADE"),
        _fk(t, "report_id", "release_reports", "SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("repository_id", "pr_number", name=op.f(f"uq_{t}_repository_id_pr_number")),
    )
    op.create_index(op.f(f"ix_{t}_project_id"), t, ["project_id"])

    t = "ci_keys"
    op.create_table(
        t,
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("key_hash", sa.String(length=64), nullable=False),
        sa.Column("hint", sa.String(length=8), nullable=False),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        _fk(t, "project_id", "projects", "CASCADE"),
        _fk(t, "created_by_id", "users", "SET NULL"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("project_id", name=op.f(f"uq_{t}_project_id")),
        sa.UniqueConstraint("key_hash", name=op.f(f"uq_{t}_key_hash")),
    )

    if op.get_bind().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DELETE FROM analysis_runs WHERE trigger = 'pr'")
    with op.batch_alter_table("analysis_runs") as batch:
        batch.drop_constraint(op.f("ck_analysis_runs_trigger"), type_="check")
        batch.create_check_constraint(op.f("ck_analysis_runs_trigger"), OLD_TRIGGERS)
