"""Background job: generate events from schedules and persist time-driven status changes.

Each tick:
1. For every active schedule, create events for cron occurrences up to `now + lookahead`
   (bounded by the schedule's `ends_at`). Occurrences missed while the server was down are
   backfilled, keeping at most `max_backfill_per_schedule` of the most recent ones.
2. Move stored statuses `scheduled -> active -> late` based on each event's active window.

The job runs as one asyncio task inside the API process (see `huose.main`), or once from the
command line with `python -m huose.scheduler --once`. Running it in several processes at once
is safe but redundant: duplicate occurrences are rejected by the unique
(schedule_id, starts_at) constraint and that schedule is simply skipped for the tick.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from huose.config import Settings, get_settings
from huose.models import TIME_DRIVEN_STATUSES, Event, EventStatus, Schedule, utcnow

log = logging.getLogger(__name__)

Transition = tuple[Event, EventStatus, EventStatus]  # (event, old status, new status)


@dataclass
class TickResult:
    created: list[Event] = field(default_factory=list)
    # Hook point for reminders/notifications later.
    transitions: list[Transition] = field(default_factory=list)


def _cursor(schedule: Schedule) -> datetime:
    """Occurrences strictly after this instant still need generating."""
    if schedule.last_generated_at is not None:
        return schedule.last_generated_at
    # Nudge back so an occurrence exactly at the start time is included.
    return (schedule.starts_at or schedule.created_at) - timedelta(microseconds=1)


def _pending_occurrences(
    schedule: Schedule, now: datetime, lookahead: timedelta, max_backfill: int
) -> list[datetime]:
    horizon = now + lookahead
    if schedule.ends_at is not None:
        horizon = min(horizon, schedule.ends_at)

    missed: deque[datetime] = deque(maxlen=max_backfill)
    missed_total = 0
    upcoming: list[datetime] = []
    for occ in schedule.iter_occurrences(_cursor(schedule)):
        if occ > horizon:
            break
        if schedule.starts_at is not None and occ < schedule.starts_at:
            continue
        if occ <= now:
            missed.append(occ)
            missed_total += 1
        else:
            upcoming.append(occ)

    if missed_total > len(missed):
        log.warning(
            "schedule %s: %d missed occurrences, backfilling only the latest %d",
            schedule.id,
            missed_total,
            len(missed),
        )
    return [*missed, *upcoming]


def _generate_for_schedule(
    session: Session, schedule: Schedule, now: datetime, lookahead: timedelta, max_backfill: int
) -> list[Event]:
    occurrences = _pending_occurrences(schedule, now, lookahead, max_backfill)
    if not occurrences:
        return []

    # Occurrences may already exist, e.g. created via POST /api/schedules/{id}/events.
    existing = set(
        session.scalars(
            select(Event.starts_at).where(
                Event.schedule_id == schedule.id,
                Event.starts_at >= occurrences[0],
                Event.starts_at <= occurrences[-1],
            )
        )
    )
    created = []
    for occ in occurrences:
        if occ in existing:
            continue
        event = schedule.create_event(occ)
        event.status = event.effective_status(now)  # backfilled events start active/late
        session.add(event)
        created.append(event)
    schedule.last_generated_at = occurrences[-1]
    return created


def generate_events(
    session: Session, now: datetime, *, lookahead: timedelta, max_backfill: int
) -> list[Event]:
    schedules = session.scalars(
        select(Schedule).where(Schedule.is_active.is_(True)).order_by(Schedule.id)
    ).all()
    created: list[Event] = []
    for schedule in schedules:
        # Savepoint per schedule so one failure doesn't abort the whole tick.
        try:
            with session.begin_nested():
                created += _generate_for_schedule(session, schedule, now, lookahead, max_backfill)
        except IntegrityError:
            log.warning(
                "schedule %s: occurrence created concurrently; retrying next tick", schedule.id
            )
            session.expire(schedule)
    return created


def update_statuses(session: Session, now: datetime) -> list[Transition]:
    """Persist scheduled/active/late from each event's window. Manual statuses (completed,
    ignored, backlogged) and undated events are never touched."""
    candidates = session.scalars(
        select(Event).where(
            Event.status.in_([EventStatus.SCHEDULED, EventStatus.ACTIVE]),
            Event.starts_at <= now,
        )
    )
    transitions: list[Transition] = []
    for event in candidates:
        new = event.effective_status(now)
        if new != event.status and new in TIME_DRIVEN_STATUSES:
            transitions.append((event, event.status, new))
            event.status = new
    return transitions


def run_tick(
    session: Session, now: datetime | None = None, settings: Settings | None = None
) -> TickResult:
    now = now or utcnow()
    settings = settings or get_settings()
    result = TickResult()
    result.created = generate_events(
        session,
        now,
        lookahead=settings.generation_lookahead,
        max_backfill=settings.max_backfill_per_schedule,
    )
    session.flush()
    result.transitions = update_statuses(session, now)
    session.commit()
    if result.created or result.transitions:
        log.info(
            "scheduler tick: %d events created, %d status changes",
            len(result.created),
            len(result.transitions),
        )
    return result


def _tick_in_new_session(session_factory: Callable[[], Session], settings: Settings) -> TickResult:
    with session_factory() as session:
        return run_tick(session, settings=settings)


async def run_forever(
    settings: Settings | None = None,
    session_factory: Callable[[], Session] | None = None,
) -> None:
    """Run ticks every `scheduler_interval_seconds` until cancelled. Errors are logged and the
    loop keeps going."""
    settings = settings or get_settings()
    if session_factory is None:
        from huose.db import SessionLocal

        session_factory = SessionLocal
    log.info("scheduler started (every %ss)", settings.scheduler_interval_seconds)
    while True:
        try:
            await asyncio.to_thread(_tick_in_new_session, session_factory, settings)
        except Exception:
            log.exception("scheduler tick failed")
        await asyncio.sleep(settings.scheduler_interval_seconds)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Generate events from schedules.")
    parser.add_argument("--once", action="store_true", help="run a single tick and exit")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if args.once:
        from huose.db import SessionLocal

        result = _tick_in_new_session(SessionLocal, get_settings())
        print(f"created {len(result.created)} events, {len(result.transitions)} status changes")
    else:
        asyncio.run(run_forever())


if __name__ == "__main__":
    main()
