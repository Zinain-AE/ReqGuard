"""indexes for columns the page loads filter or join on

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-02 10:00:00.000000

Page loads filter or join on these columns, and none of them had an index of its own:
- clarification_link_questions.question_id: the primary key is (link_id, question_id), so loading the links of
  questions (requirement panel, Home attention counts) could not use it.
- requirements.merged_into_id: what was merged into a requirement; also SET NULL when that one is deleted.
- release_reports (project_id, created_at): the reports list, newest first.
- analysis_runs (repository_id, head_sha): the current run of the analysed head (Analysis and Reports pages).
- tasks.jira_issue_key: the Messages list hides the Jira issues pushed for tasks (a subquery on this column).

No new tables, so no ENABLE ROW LEVEL SECURITY here.
"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDEXES = (
    ("ix_clarification_link_questions_question_id", "clarification_link_questions", ["question_id"]),
    ("ix_requirements_merged_into_id", "requirements", ["merged_into_id"]),
    ("ix_release_reports_project_id_created_at", "release_reports", ["project_id", "created_at"]),
    ("ix_analysis_runs_repository_id_head_sha", "analysis_runs", ["repository_id", "head_sha"]),
    ("ix_tasks_jira_issue_key", "tasks", ["jira_issue_key"]),
)


def upgrade() -> None:
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns)


def downgrade() -> None:
    for name, table, _ in reversed(INDEXES):
        op.drop_index(name, table_name=table)
