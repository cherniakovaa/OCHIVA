import re
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user
from app.db.session import get_db
from app.models.project import Project
from app.models.project_member import ProjectMember
from app.models.tester_checklist import TesterChecklist
from app.models.user import User
from app.models.workspace_member import WorkspaceMember

router = APIRouter(prefix="/api", tags=["tester checklists"])
ChecklistName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Markdown = Annotated[str, StringConstraints(min_length=1, max_length=20000)]
PositiveId = Annotated[int, Field(gt=0)]
CHECKLIST_ITEM = re.compile(r"^[ \t]*[-*+]\s+\[[ xX]\][ \t]+\S", re.MULTILINE)


class ChecklistUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: PositiveId | None = None
    name: ChecklistName | None = None
    description: Description | None = None
    platform: ShortText | None = None
    checklist_type: ShortText | None = None
    content_markdown: Markdown | None = None

    @model_validator(mode="after")
    def validate_required_fields(self):
        for field in ("name", "checklist_type", "content_markdown"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        if self.content_markdown is not None and not CHECKLIST_ITEM.search(self.content_markdown):
            raise ValueError("Add at least one Markdown checklist item, such as - [ ] Check login.")
        return self


class ChecklistCreate(ChecklistUpdate):
    workspace_id: PositiveId
    name: ChecklistName
    checklist_type: ShortText
    content_markdown: Markdown


class ChecklistResponse(ChecklistCreate):
    model_config = ConfigDict(from_attributes=True, extra="ignore")

    id: int
    owner_id: int
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class ChecklistList(BaseModel):
    checklists: list[ChecklistResponse]
    total: int
    platforms: list[str]
    checklist_types: list[str]


class TestingProject(BaseModel):
    id: int
    name: str


class TestingContext(BaseModel):
    can_use_testing_hub: bool
    projects: list[TestingProject]


def workspace_membership(db: Session, user_id: int, workspace_id: int):
    return db.scalar(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id,
    ))


def tester_projects(user_id: int, workspace_id: int):
    return select(Project).join(ProjectMember, ProjectMember.project_id == Project.id).where(
        Project.workspace_id == workspace_id, ProjectMember.user_id == user_id, ProjectMember.role == "Tester",
    )


def require_tester_context(db: Session, user_id: int, workspace_id: int, project_id: int | None = None):
    member = workspace_membership(db, user_id, workspace_id)
    if member is None:
        raise HTTPException(404, "Workspace not found")
    projects = tester_projects(user_id, workspace_id)
    if project_id is not None and db.scalar(projects.where(Project.id == project_id).limit(1)) is None:
        raise HTTPException(404, "Testing project not found")
    if project_id is None and member.role.lower() != "tester" and db.scalar(projects.limit(1)) is None:
        raise HTTPException(403, "Tester access required")


def owned_checklist(db: Session, user_id: int, checklist_id: int, *, for_update: bool = False):
    query = select(TesterChecklist).where(TesterChecklist.id == checklist_id, TesterChecklist.owner_id == user_id)
    checklist = db.scalar(query.with_for_update() if for_update else query)
    if checklist is None:
        raise HTTPException(404, "Checklist not found")
    require_tester_context(db, user_id, checklist.workspace_id, checklist.project_id)
    return checklist


@router.get("/me/testing-context", response_model=TestingContext)
def get_testing_context(
    workspace_id: Annotated[int, Query(gt=0)],
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    member = workspace_membership(db, user.id, workspace_id)
    if member is None:
        raise HTTPException(404, "Workspace not found")
    projects = db.scalars(tester_projects(user.id, workspace_id).order_by(Project.name, Project.id)).all()
    return TestingContext(
        can_use_testing_hub=bool(projects) or member.role.lower() == "tester",
        projects=[TestingProject(id=project.id, name=project.name) for project in projects],
    )


@router.get("/me/tester-checklists", response_model=ChecklistList)
def list_checklists(
    workspace_id: Annotated[int, Query(gt=0)],
    archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    project_id: Annotated[int | None, Query(gt=0)] = None,
    platform: Annotated[str | None, Query(max_length=60)] = None,
    checklist_type: Annotated[str | None, Query(max_length=60)] = None,
    compatible_project_id: Annotated[int | None, Query(gt=0)] = None,
):
    require_tester_context(db, user.id, workspace_id)
    if compatible_project_id is not None:
        require_tester_context(db, user.id, workspace_id, compatible_project_id)
    query = select(TesterChecklist).where(
        TesterChecklist.owner_id == user.id,
        TesterChecklist.workspace_id == workspace_id,
        TesterChecklist.is_archived == archived,
        TesterChecklist.project_id.is_(None) | TesterChecklist.project_id.in_(
            tester_projects(user.id, workspace_id).with_only_columns(Project.id)
        ),
    )
    platforms = db.scalars(query.with_only_columns(TesterChecklist.platform).where(
        TesterChecklist.platform.is_not(None),
    ).distinct().order_by(TesterChecklist.platform)).all()
    checklist_types = db.scalars(query.with_only_columns(TesterChecklist.checklist_type).distinct().order_by(
        TesterChecklist.checklist_type,
    )).all()
    if project_id is not None:
        query = query.where(TesterChecklist.project_id == project_id)
    if compatible_project_id is not None:
        query = query.where(TesterChecklist.project_id.is_(None) | (TesterChecklist.project_id == compatible_project_id))
    if platform:
        query = query.where(TesterChecklist.platform == platform)
    if checklist_type:
        query = query.where(TesterChecklist.checklist_type == checklist_type)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(TesterChecklist.updated_at.desc(), TesterChecklist.id.desc()).limit(limit).offset(offset))
    return ChecklistList(
        checklists=[ChecklistResponse.model_validate(row) for row in rows], total=total,
        platforms=platforms, checklist_types=checklist_types,
    )


@router.post("/me/tester-checklists", response_model=ChecklistResponse, status_code=201)
def create_checklist(payload: ChecklistCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_tester_context(db, user.id, payload.workspace_id, payload.project_id)
    checklist = TesterChecklist(owner_id=user.id, **payload.model_dump())
    db.add(checklist)
    db.commit()
    db.refresh(checklist)
    return checklist


@router.get("/tester-checklists/{checklist_id}", response_model=ChecklistResponse)
def read_checklist(checklist_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return owned_checklist(db, user.id, checklist_id)


@router.patch("/tester-checklists/{checklist_id}", response_model=ChecklistResponse)
def update_checklist(
    checklist_id: int, payload: ChecklistUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    checklist = owned_checklist(db, user.id, checklist_id, for_update=True)
    if checklist.is_archived:
        raise HTTPException(409, "Archived checklists cannot be edited")
    changes = payload.model_dump(exclude_unset=True)
    if "project_id" in changes:
        require_tester_context(db, user.id, checklist.workspace_id, payload.project_id)
    for field, value in changes.items():
        setattr(checklist, field, value)
    db.commit()
    db.refresh(checklist)
    return checklist


@router.delete("/tester-checklists/{checklist_id}", status_code=204)
def archive_checklist(checklist_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    checklist = owned_checklist(db, user.id, checklist_id, for_update=True)
    checklist.is_archived = True
    db.commit()
