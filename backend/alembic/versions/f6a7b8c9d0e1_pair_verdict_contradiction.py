"""keep the NLI contradiction score with each pair verdict

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-02 11:00:00.000000

NFR-01: requirement_pair_verdicts.contradiction keeps the NLI score a pair had when the LLM judged it. The same two
versions always get the same score, so a pair with a stored score skips NLI the next time it is checked. Existing
verdicts keep None and are run through NLI as before (the score is then filled in).

No new tables, so no ENABLE ROW LEVEL SECURITY here.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("requirement_pair_verdicts") as batch:
        batch.add_column(sa.Column("contradiction", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("requirement_pair_verdicts") as batch:
        batch.drop_column("contradiction")
