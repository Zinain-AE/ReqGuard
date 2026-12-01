"""SQL versions of model properties, for queries that count or filter without loading the rows."""

from sqlalchemy import ColumnElement, exists, func, select

from app.models.clarification import RequirementApproval
from app.models.requirement import Requirement, RequirementVersion


def approved_clause() -> ColumnElement[bool]:
    """Requirement.approval is set: the requirement's last approval is not revoked and is for its current
    (highest) version. Correlated to the Requirement of the outer query."""
    last_id = (
        select(func.max(RequirementApproval.id))
        .where(RequirementApproval.requirement_id == Requirement.id)
        .correlate(Requirement)
        .scalar_subquery()
    )
    current_version = (
        select(func.max(RequirementVersion.version))
        .where(RequirementVersion.requirement_id == Requirement.id)
        .correlate(Requirement)
        .scalar_subquery()
    )
    return exists().where(
        RequirementApproval.id == last_id,
        RequirementApproval.revoked_at.is_(None),
        RequirementApproval.version == current_version,
    )
