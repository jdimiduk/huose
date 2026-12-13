from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from pydantic import AwareDatetime
from sqlalchemy import select

from huose.api.deps import (
    Limit,
    Offset,
    SessionDep,
    apply_changes,
    check_references,
    get_or_404,
)
from huose.models import Event, EventStatus, utcnow
from huose.schemas import EventCreate, EventRead, EventUpdate

router = APIRouter(prefix="/events", tags=["events"])


def _sync_completed_at(data: dict[str, Any], current: Event | None = None) -> None:
    """Completing stamps completed_at (unless given); leaving `completed` clears it."""
    new_status = data.get("status")
    if new_status is None:
        return
    if new_status == EventStatus.COMPLETED:
        already_done = current is not None and current.status == EventStatus.COMPLETED
        if data.get("completed_at") is None and not already_done:
            data["completed_at"] = utcnow()
    else:
        data["completed_at"] = None


@router.post("", status_code=status.HTTP_201_CREATED)
def create_event(body: EventCreate, session: SessionDep) -> EventRead:
    data = body.model_dump()
    check_references(session, data)
    _sync_completed_at(data)
    event = Event(**data)
    # e.g. an undated or already-started event is stored as active, not scheduled.
    event.sync_time_status()
    session.add(event)
    session.commit()
    return EventRead.model_validate(event)


@router.get("")
def list_events(
    session: SessionDep,
    assignee_id: Annotated[list[int] | None, Query()] = None,
    schedule_id: int | None = None,
    status_: Annotated[list[EventStatus] | None, Query(alias="status")] = None,
    starts_after: AwareDatetime | None = None,
    starts_before: AwareDatetime | None = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> list[EventRead]:
    """Events in priority order, then soonest first. `status` filters on the stored status;
    repeat `status` or `assignee_id` to match any of several values."""
    stmt = select(Event).order_by(Event.priority, Event.starts_at.asc().nulls_last(), Event.id)
    if assignee_id:
        stmt = stmt.where(Event.assignee_id.in_(assignee_id))
    if schedule_id is not None:
        stmt = stmt.where(Event.schedule_id == schedule_id)
    if status_:
        stmt = stmt.where(Event.status.in_(status_))
    if starts_after is not None:
        stmt = stmt.where(Event.starts_at >= starts_after)
    if starts_before is not None:
        stmt = stmt.where(Event.starts_at < starts_before)
    stmt = stmt.limit(limit).offset(offset)
    return [EventRead.model_validate(e) for e in session.scalars(stmt)]


@router.get("/{event_id}")
def get_event(event_id: int, session: SessionDep) -> EventRead:
    return EventRead.model_validate(get_or_404(session, Event, event_id))


@router.patch("/{event_id}")
def update_event(event_id: int, body: EventUpdate, session: SessionDep) -> EventRead:
    event = get_or_404(session, Event, event_id)
    data = body.changes()
    check_references(session, data)
    _sync_completed_at(data, current=event)
    apply_changes(event, data)
    # e.g. "reopen" (status=active) on an event whose window has passed is stored as late.
    event.sync_time_status()
    session.commit()
    return EventRead.model_validate(event)


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event(event_id: int, session: SessionDep) -> None:
    session.delete(get_or_404(session, Event, event_id))
    session.commit()
