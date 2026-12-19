"""Pydantic request/response models for the HTTP API."""

from datetime import timedelta
from typing import Annotated, ClassVar, Self

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from huose.models import (
    DEFAULT_ACTIVE_DURATION,
    PRIORITY_DEFAULT,
    PRIORITY_HIGHEST,
    PRIORITY_LOWEST,
    EventStatus,
    UserRole,
    validate_cron,
    validate_timezone,
)

Priority = Annotated[int, Field(ge=PRIORITY_HIGHEST, le=PRIORITY_LOWEST)]
CronExpression = Annotated[str, Field(max_length=100), AfterValidator(validate_cron)]
Timezone = Annotated[str, Field(max_length=64), AfterValidator(validate_timezone)]
Duration = Annotated[timedelta, Field(gt=timedelta(0))]
UserName = Annotated[str, Field(min_length=1, max_length=100)]
ItemName = Annotated[str, Field(min_length=1, max_length=200)]


class _Update(BaseModel):
    """Base for PATCH bodies: only fields explicitly sent are applied, and fields listed in
    `non_nullable` may be omitted but not set to null."""

    non_nullable: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="after")
    def _reject_null_for_required(self) -> Self:
        sent = self.model_fields_set & self.non_nullable
        bad = sorted(f for f in sent if getattr(self, f) is None)
        if bad:
            raise ValueError(f"fields cannot be null: {', '.join(bad)}")
        return self

    def changes(self) -> dict:
        return self.model_dump(exclude_unset=True)


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: AwareDatetime
    updated_at: AwareDatetime


# --- Users -------------------------------------------------------------------------------


class UserCreate(BaseModel):
    name: UserName
    role: UserRole = UserRole.MEMBER


class UserUpdate(_Update):
    non_nullable = frozenset({"name", "role"})

    name: UserName | None = None
    role: UserRole | None = None


class UserRead(_Read):
    name: str
    role: UserRole
    image_version: int | None = None  # set when the user has a picture; changes with it


# --- Board -------------------------------------------------------------------------------


class Board(BaseModel):
    """The shared board's columns: user ids, left to right."""

    user_ids: list[int] = Field(max_length=200)

    @model_validator(mode="after")
    def _no_duplicates(self) -> Self:
        if len(set(self.user_ids)) != len(self.user_ids):
            raise ValueError("user_ids must not repeat")
        return self


# --- Schedules ---------------------------------------------------------------------------


class ScheduleCreate(BaseModel):
    name: ItemName
    description: str | None = None
    cron_expression: CronExpression
    timezone: Timezone = "UTC"
    active_duration: Duration = DEFAULT_ACTIVE_DURATION
    priority: Priority = PRIORITY_DEFAULT
    is_active: bool = True
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    assignee_id: int | None = None
    created_by_id: int | None = None


class ScheduleUpdate(_Update):
    non_nullable = frozenset(
        {"name", "cron_expression", "timezone", "active_duration", "priority", "is_active"}
    )

    name: ItemName | None = None
    description: str | None = None
    cron_expression: CronExpression | None = None
    timezone: Timezone | None = None
    active_duration: Duration | None = None
    priority: Priority | None = None
    is_active: bool | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    assignee_id: int | None = None


class ScheduleRead(_Read):
    name: str
    description: str | None
    cron_expression: str
    timezone: str
    active_duration: timedelta
    priority: int
    is_active: bool
    starts_at: AwareDatetime | None
    ends_at: AwareDatetime | None
    last_generated_at: AwareDatetime | None
    next_occurrence: AwareDatetime | None  # None when paused or past ends_at
    assignee_id: int | None
    created_by_id: int | None


class Occurrences(BaseModel):
    schedule_id: int | None  # None for a preview of an unsaved schedule
    timezone: str
    occurrences: list[AwareDatetime]


class ScheduleEventCreate(BaseModel):
    starts_at: AwareDatetime


# --- Events ------------------------------------------------------------------------------


class EventCreate(BaseModel):
    name: ItemName
    description: str | None = None
    status: EventStatus = EventStatus.SCHEDULED
    priority: Priority = PRIORITY_DEFAULT
    starts_at: AwareDatetime | None = None
    active_duration: Duration | None = None
    completed_at: AwareDatetime | None = None
    schedule_id: int | None = None
    assignee_id: int | None = None
    created_by_id: int | None = None


class EventUpdate(_Update):
    non_nullable = frozenset({"name", "status", "priority"})

    name: ItemName | None = None
    description: str | None = None
    status: EventStatus | None = None
    priority: Priority | None = None
    starts_at: AwareDatetime | None = None
    active_duration: Duration | None = None
    completed_at: AwareDatetime | None = None
    assignee_id: int | None = None


class EventRead(_Read):
    name: str
    description: str | None
    status: EventStatus
    # Status derived from the active window at request time (e.g. "late" once it has passed),
    # independent of whether a background job has persisted that transition yet.
    effective_status: EventStatus = Field(validation_alias="current_status")
    priority: int
    starts_at: AwareDatetime | None
    active_duration: timedelta | None
    late_at: AwareDatetime | None
    completed_at: AwareDatetime | None
    schedule_id: int | None
    assignee_id: int | None
    created_by_id: int | None
