"""Project CRUD. Every endpoint only sees projects owned by the current user."""

from datetime import UTC, datetime

from fastapi import APIRouter, Response, status
from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.ai.clarify import link_state, utcnow
from app.api.deps import CurrentUser, DbSession, OwnedProject
from app.models import (
    ClarificationAnswer,
    ClarificationLink,
    ClarificationQuestion,
    Message,
    Project,
    Requirement,
    Task,
    TaskGroup,
    TestCase,
    TraceLink,
    ValidationFinding,
)
from app.models.clarification import link_questions
from app.models.queries import approved_clause
from app.schemas.project import ProjectAttention, ProjectCreate, ProjectOut, ProjectSummary, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(db: DbSession, user: CurrentUser) -> list[Project]:
    return list(db.scalars(select(Project).where(Project.owner_id == user.id).order_by(Project.id.desc())))


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectCreate, db: DbSession, user: CurrentUser) -> Project:
    project = Project(**body.model_dump(), owner_id=user.id)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project: OwnedProject) -> Project:
    return project


@router.get("/{project_id}/summary", response_model=ProjectSummary)
def project_summary(project: OwnedProject, db: DbSession) -> ProjectSummary:
    return build_summary(db, project)


def _aware(value: datetime | None) -> datetime | None:
    # SQLite gives naive datetimes; they are stored as UTC
    return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


def build_summary(db: Session, project: Project) -> ProjectSummary:
    """Read-only counts along the lifecycle: messages, requirements, approved, tasks, traced.

    Two queries (every page shows these counts, and each round trip to the database costs time)."""
    pid = project.id
    live_link = exists().where(
        TraceLink.requirement_id == Requirement.id,
        TraceLink.project_id == pid,
        or_(
            TraceLink.status == "accepted",
            (TraceLink.origin == "explicit") & (TraceLink.status == "suggested"),
        ),
    )
    rows = db.execute(
        select(Requirement.status, approved_clause(), live_link).where(Requirement.project_id == pid)
    ).all()

    def scalar(query):
        return query.scalar_subquery()

    totals = db.execute(
        select(
            scalar(select(func.count()).select_from(Message).where(Message.project_id == pid)),
            scalar(select(func.count()).select_from(Task).where(Task.project_id == pid)),
            scalar(select(func.max(Message.imported_at)).where(Message.project_id == pid)),
            scalar(select(func.max(Requirement.updated_at)).where(Requirement.project_id == pid)),
            scalar(select(func.max(Task.updated_at)).where(Task.project_id == pid)),
            scalar(select(func.max(TraceLink.updated_at)).where(TraceLink.project_id == pid)),
        )
    ).one()
    messages, tasks, *latest = totals
    moments = [_aware(project.updated_at), *(_aware(m) for m in latest)]
    return ProjectSummary(
        project_id=pid,
        messages=messages or 0,
        requirements=sum(1 for status, _, _ in rows if status not in ("rejected", "merged")),
        approved=sum(1 for _, approved, _ in rows if approved),
        tasks=tasks or 0,
        traced=sum(1 for _, approved, linked in rows if approved and linked),
        last_activity=max(m for m in moments if m is not None),
    )


@router.get("/{project_id}/attention", response_model=ProjectAttention)
def project_attention(project: OwnedProject, db: DbSession) -> ProjectAttention:
    """What needs a person in this project, for the Home page (counts only, instead of four full lists)."""
    return build_attention(db, project)


def build_attention(db: Session, project: Project) -> ProjectAttention:
    pid = project.id
    open_requirement = Requirement.status.not_in(("rejected", "merged"))
    conflicts = db.scalar(
        select(func.count())
        .select_from(ValidationFinding)
        .join(ValidationFinding.requirement)
        .where(
            Requirement.project_id == pid,
            open_requirement,
            ValidationFinding.category == "conflict",
            ValidationFinding.status != "rejected",
        )
    )
    tasks = db.scalar(
        select(func.count())
        .select_from(Task)
        .join(TaskGroup, Task.group_id == TaskGroup.id)
        .where(TaskGroup.project_id == pid, Task.needs_review.is_(True))
    )
    live_test_case = exists().where(TestCase.requirement_id == Requirement.id, TestCase.status != "rejected")
    untested = db.scalar(
        select(func.count()).select_from(Requirement).where(Requirement.project_id == pid, approved_clause(), ~live_test_case)
    )
    # A question is shared while it has no answer and is in an active link (app/ai/clarify.py question_state).
    # Expiry is compared in Python, as question_state does (SQLite keeps naive datetimes).
    at = utcnow()
    unanswered_links = db.execute(
        select(ClarificationQuestion.id, ClarificationLink)
        .join(ClarificationQuestion.requirement)
        .join(link_questions, link_questions.c.question_id == ClarificationQuestion.id)
        .join(ClarificationLink, ClarificationLink.id == link_questions.c.link_id)
        .where(
            Requirement.project_id == pid,
            ~exists().where(ClarificationAnswer.question_id == ClarificationQuestion.id),
        )
    ).all()
    shared = {qid for qid, link in unanswered_links if link_state(link, at) == "active"}
    return ProjectAttention(
        project_id=pid,
        conflicts=conflicts or 0,
        questions_shared=len(shared),
        tasks_need_review=tasks or 0,
        approved_untested=untested or 0,
    )


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(body: ProjectUpdate, project: OwnedProject, db: DbSession) -> Project:
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        if field == "jira_task_project_key" and value == "":
            value = None
        setattr(project, field, value)
    db.commit()
    db.refresh(project)
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project: OwnedProject, db: DbSession) -> Response:
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
