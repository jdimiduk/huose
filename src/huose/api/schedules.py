from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import AwareDatetime
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from huose.api.deps import (
    Limit,
    Offset,
    SessionDep,
    apply_changes,
    check_references,
    get_or_404,
)
from huose.models import Event, EventStatus, Schedule, utcnow
from huose.schemas import (
    CronExpression,
    EventRead,
    Occurrences,
    ScheduleCreate,
    ScheduleEventCreate,
    ScheduleRead,
    ScheduleUpdate,
    Timezone,
)

router = APIRouter(prefix="/schedules", tags=["schedules"])


def _discard_future_events(session: Session, schedule: Schedule, now: datetime) -> None:
    """Drop this schedule's pre-generated tasks that haven't started yet (still `scheduled`),
    and rewind the generator cursor so the background job recreates upcoming tasks from the
    schedule's current settings. Started, completed or otherwise handled tasks are kept."""
    session.execute(
        delete(Event).where(
            Event.schedule_id == schedule.id,
            Event.status == EventStatus.SCHEDULED,
            Event.starts_at > now,
        )
    )
    schedule.last_generated_at = now


@router.post("", status_code=status.HTTP_201_CREATED)
def create_schedule(body: ScheduleCreate, session: SessionDep) -> ScheduleRead:
    data = body.model_dump()
    check_references(session, data)
    schedule = Schedule(**data)
    session.add(schedule)
    session.commit()
    return ScheduleRead.model_validate(schedule)


@router.get("")
def list_schedules(
    session: SessionDep,
    assignee_id: int | None = None,
    is_active: bool | None = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> list[ScheduleRead]:
    stmt = select(Schedule).order_by(Schedule.priority, Schedule.name, Schedule.id)
    if assignee_id is not None:
        stmt = stmt.where(Schedule.assignee_id == assignee_id)
    if is_active is not None:
        stmt = stmt.where(Schedule.is_active == is_active)
    stmt = stmt.limit(limit).offset(offset)
    return [ScheduleRead.model_validate(s) for s in session.scalars(stmt)]


@router.get("/preview")
def preview_unsaved(
    cron_expression: Annotated[CronExpression, Query()],
    timezone: Annotated[Timezone, Query()] = "UTC",
    after: AwareDatetime | None = None,
    count: Annotated[int, Query(ge=1, le=50)] = 5,
) -> Occurrences:
    """Next fire times for a cron/timezone pair before the schedule is saved (for forms)."""
    draft = Schedule(name="preview", cron_expression=cron_expression, timezone=timezone)
    return Occurrences(
        schedule_id=None,
        timezone=timezone,
        occurrences=draft.next_occurrences(after or utcnow(), count),
    )


@router.get("/{schedule_id}")
def get_schedule(schedule_id: int, session: SessionDep) -> ScheduleRead:
    return ScheduleRead.model_validate(get_or_404(session, Schedule, schedule_id))


@router.patch("/{schedule_id}")
def update_schedule(schedule_id: int, body: ScheduleUpdate, session: SessionDep) -> ScheduleRead:
    schedule = get_or_404(session, Schedule, schedule_id)
    data = body.changes()
    check_references(session, data)
    now = utcnow()
    resuming = data.get("is_active") is True and not schedule.is_active
    pausing = data.get("is_active") is False and schedule.is_active
    edited = bool(data.keys() - {"is_active"})
    apply_changes(schedule, data)
    if pausing or edited:
        # Upcoming tasks were generated from the old settings (or shouldn't exist while paused).
        _discard_future_events(session, schedule, now)
    elif resuming:
        # Don't backfill occurrences missed during a deliberate pause.
        schedule.last_generated_at = now
    session.commit()
    return ScheduleRead.model_validate(schedule)


@router.delete("/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(schedule_id: int, session: SessionDep) -> None:
    # Upcoming untouched tasks go with it; past/handled ones are kept as history and their
    # schedule_id is set NULL by the DB.
    schedule = get_or_404(session, Schedule, schedule_id)
    _discard_future_events(session, schedule, utcnow())
    session.delete(schedule)
    session.commit()


@router.get("/{schedule_id}/occurrences")
def preview_occurrences(
    schedule_id: int,
    session: SessionDep,
    after: AwareDatetime | None = None,
    count: Annotated[int, Query(ge=1, le=50)] = 5,
) -> Occurrences:
    schedule = get_or_404(session, Schedule, schedule_id)
    return Occurrences(
        schedule_id=schedule.id,
        timezone=schedule.timezone,
        occurrences=schedule.next_occurrences(after or utcnow(), count),
    )


@router.post("/{schedule_id}/events", status_code=status.HTTP_201_CREATED)
def generate_event(schedule_id: int, body: ScheduleEventCreate, session: SessionDep) -> EventRead:
    """Create the event for one occurrence of this schedule (409 if it already exists)."""
    schedule = get_or_404(session, Schedule, schedule_id)
    event = schedule.create_event(body.starts_at)
    event.sync_time_status()
    session.add(event)
    session.commit()
    return EventRead.model_validate(event)
