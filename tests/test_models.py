from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from huose.models import Event, EventStatus, Schedule, User, UserRole

T0 = datetime(2026, 3, 1, 12, 0, tzinfo=UTC)


def make_schedule(**kw) -> Schedule:
    defaults = {"name": "Water plants", "cron_expression": "0 9 * * *"}
    return Schedule(**(defaults | kw))


def test_user_defaults(session: Session):
    user = User(name="Ada")
    session.add(user)
    session.commit()
    assert user.role == UserRole.MEMBER
    assert user.created_at.tzinfo is not None


def test_one_off_event_defaults(session: Session):
    event = Event(name="Call plumber")
    session.add(event)
    session.commit()
    session.refresh(event)
    assert event.status == EventStatus.SCHEDULED
    assert event.priority == 3
    assert event.schedule_id is None


@pytest.mark.parametrize("priority", [0, 6])
def test_priority_out_of_range_rejected(priority: int):
    with pytest.raises(ValueError):
        Event(name="x", priority=priority)
    with pytest.raises(ValueError):
        make_schedule(priority=priority)


def test_priority_check_constraint_in_db(session: Session):
    session.add(Event(name="ok"))
    session.commit()
    with pytest.raises(IntegrityError):
        session.execute(Event.__table__.update().values(priority=9))


def test_invalid_cron_and_timezone_rejected():
    with pytest.raises(ValueError):
        make_schedule(cron_expression="not a cron")
    with pytest.raises(ValueError):
        make_schedule(timezone="Mars/Olympus_Mons")


def test_naive_datetime_rejected(session: Session):
    session.add(Event(name="x", starts_at=datetime(2026, 1, 1)))
    with pytest.raises(Exception, match="naive"):
        session.commit()


def test_next_occurrences_respects_dst():
    # US DST starts 2026-03-08; 09:00 New York is 14:00 UTC before, 13:00 UTC after.
    sched = make_schedule(timezone="America/New_York")
    after = datetime(2026, 3, 6, 15, 0, tzinfo=UTC)
    occ = sched.next_occurrences(after, count=3)
    assert occ == [
        datetime(2026, 3, 7, 14, 0, tzinfo=UTC),
        datetime(2026, 3, 8, 13, 0, tzinfo=UTC),
        datetime(2026, 3, 9, 13, 0, tzinfo=UTC),
    ]


def test_create_event_copies_template(session: Session):
    alice = User(name="Alice")
    sched = make_schedule(
        description="Both balconies",
        priority=2,
        active_duration=timedelta(hours=4),
        assignee=alice,
        created_by=alice,
    )
    session.add(sched)
    session.flush()
    event = sched.create_event(T0)
    session.add(event)
    session.commit()

    sched.name = "Renamed"
    sched.priority = 5
    session.commit()
    session.refresh(event)

    assert event.name == "Water plants"
    assert event.description == "Both balconies"
    assert event.priority == 2
    assert event.active_duration == timedelta(hours=4)
    assert event.assignee_id == alice.id
    assert event.schedule_id == sched.id
    assert event.starts_at == T0
    assert event.late_at == T0 + timedelta(hours=4)


def test_effective_status_window():
    event = Event(name="x", starts_at=T0, active_duration=timedelta(hours=2))
    event.status = EventStatus.SCHEDULED
    assert event.effective_status(T0 - timedelta(minutes=1)) == EventStatus.SCHEDULED
    assert event.effective_status(T0) == EventStatus.ACTIVE
    assert event.effective_status(T0 + timedelta(hours=1)) == EventStatus.ACTIVE
    assert event.effective_status(T0 + timedelta(hours=2)) == EventStatus.LATE

    for manual in (EventStatus.COMPLETED, EventStatus.IGNORED, EventStatus.BACKLOGGED):
        event.status = manual
        assert event.effective_status(T0 + timedelta(days=9)) == manual


def test_effective_status_without_window():
    event = Event(name="x", starts_at=T0, active_duration=None)
    event.status = EventStatus.SCHEDULED
    assert event.effective_status(T0 + timedelta(days=365)) == EventStatus.ACTIVE
    undated = Event(name="y")
    undated.status = EventStatus.SCHEDULED
    assert undated.effective_status(T0) == EventStatus.ACTIVE


def test_duplicate_occurrence_rejected(session: Session):
    sched = make_schedule()
    session.add_all([sched, sched.create_event(T0)])
    session.commit()
    session.add(sched.create_event(T0))
    with pytest.raises(IntegrityError):
        session.commit()


def test_deletes_null_foreign_keys(session: Session):
    bob = User(name="Bob")
    sched = make_schedule(assignee=bob)
    event = sched.create_event(T0)
    session.add_all([bob, sched, event])
    session.commit()

    session.delete(sched)
    session.delete(bob)
    session.commit()
    session.expire_all()

    event = session.get(Event, event.id)
    assert event.schedule_id is None
    assert event.assignee_id is None


def test_order_assignee_events_by_priority(session: Session):
    carol = User(name="Carol")
    session.add_all(
        [
            Event(name="low", priority=5, assignee=carol, starts_at=T0),
            Event(name="high-later", priority=1, assignee=carol, starts_at=T0 + timedelta(1)),
            Event(name="high-sooner", priority=1, assignee=carol, starts_at=T0),
            Event(name="someone else's", priority=1),
        ]
    )
    session.commit()
    names = session.scalars(
        select(Event.name)
        .where(Event.assignee_id == carol.id)
        .order_by(Event.priority, Event.starts_at)
    ).all()
    assert names == ["high-sooner", "high-later", "low"]
