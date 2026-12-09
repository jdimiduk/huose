import asyncio
import contextlib
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from huose.config import Settings
from huose.db import make_engine
from huose.models import Base, Event, EventStatus, Schedule
from huose.scheduler import run_forever, run_tick

NOW = datetime(2026, 3, 10, 8, 0, tzinfo=UTC)


def settings(**kw) -> Settings:
    return Settings(**({"generation_lookahead": timedelta(hours=24)} | kw))


def daily(**kw) -> Schedule:
    return Schedule(**({"name": "Chore", "cron_expression": "0 9 * * *"} | kw))


def events(session: Session) -> list[tuple[datetime, EventStatus]]:
    rows = session.scalars(select(Event).order_by(Event.starts_at)).all()
    return [(e.starts_at, e.status) for e in rows]


def at(day: int, hour: int = 9) -> datetime:
    return datetime(2026, 3, day, hour, tzinfo=UTC)


def test_generates_within_lookahead_and_is_idempotent(session: Session):
    sched = daily(created_at=NOW - timedelta(hours=1))
    session.add(sched)
    session.commit()

    result = run_tick(session, NOW, settings())
    assert len(result.created) == 1
    assert events(session) == [(at(10), EventStatus.SCHEDULED)]
    assert sched.last_generated_at == at(10)

    assert run_tick(session, NOW, settings()).created == []
    assert len(events(session)) == 1


def test_occurrence_exactly_at_start_is_included(session: Session):
    session.add(daily(created_at=at(1), starts_at=at(10)))
    session.commit()
    run_tick(session, NOW, settings())
    assert [s for s, _ in events(session)] == [at(10)]


def test_backfills_missed_occurrences_with_statuses(session: Session):
    session.add(daily(created_at=at(1), last_generated_at=at(5)))
    session.commit()
    run_tick(session, NOW, settings())
    assert events(session) == [
        (at(6), EventStatus.LATE),
        (at(7), EventStatus.LATE),
        (at(8), EventStatus.LATE),
        (at(9), EventStatus.ACTIVE),  # default 1-day window still open at 08:00 on the 10th
        (at(10), EventStatus.SCHEDULED),
    ]


def test_backfill_cap_keeps_most_recent(session: Session):
    session.add(daily(created_at=at(1), last_generated_at=at(5)))
    session.commit()
    run_tick(session, NOW, settings(max_backfill_per_schedule=2))
    assert [s for s, _ in events(session)] == [at(8), at(9), at(10)]


def test_respects_window_and_inactive(session: Session):
    session.add_all(
        [
            daily(name="windowed", created_at=at(1), starts_at=at(12), ends_at=at(13, 12)),
            daily(name="paused", created_at=at(1), is_active=False),
        ]
    )
    session.commit()
    run_tick(session, NOW, settings(generation_lookahead=timedelta(days=7)))
    rows = session.scalars(select(Event).order_by(Event.starts_at)).all()
    assert [(e.name, e.starts_at) for e in rows] == [("windowed", at(12)), ("windowed", at(13))]


def test_dst_aware_generation(session: Session):
    now = datetime(2026, 3, 7, 1, 0, tzinfo=UTC)
    session.add(daily(timezone="America/New_York", created_at=now - timedelta(hours=1)))
    session.commit()
    run_tick(session, now, settings(generation_lookahead=timedelta(days=3)))
    assert [s for s, _ in events(session)] == [
        datetime(2026, 3, 7, 14, tzinfo=UTC),
        datetime(2026, 3, 8, 13, tzinfo=UTC),  # DST starts: 09:00 EDT
        datetime(2026, 3, 9, 13, tzinfo=UTC),
    ]


def test_skips_occurrence_that_already_exists(session: Session):
    sched = daily(created_at=NOW - timedelta(hours=1))
    session.add_all([sched, sched.create_event(at(10))])
    session.commit()
    assert run_tick(session, NOW, settings()).created == []
    assert len(events(session)) == 1
    assert sched.last_generated_at == at(10)


def test_status_transitions(session: Session):
    window = timedelta(hours=2)
    upcoming = Event(name="upcoming", starts_at=NOW + timedelta(hours=1), active_duration=window)
    starting = Event(name="starting", starts_at=NOW - timedelta(hours=1), active_duration=window)
    overdue = Event(name="overdue", starts_at=NOW - timedelta(hours=3), active_duration=window)
    was_active = Event(
        name="was-active",
        status=EventStatus.ACTIVE,
        starts_at=NOW - timedelta(hours=5),
        active_duration=window,
    )
    done = Event(
        name="done",
        status=EventStatus.COMPLETED,
        starts_at=NOW - timedelta(hours=5),
        active_duration=window,
    )
    shelved = Event(name="shelved", status=EventStatus.BACKLOGGED, starts_at=NOW - window * 3)
    undated = Event(name="undated")
    session.add_all([upcoming, starting, overdue, was_active, done, shelved, undated])
    session.commit()

    result = run_tick(session, NOW, settings())
    changes = {e.name: (old, new) for e, old, new in result.transitions}
    assert changes == {
        "starting": (EventStatus.SCHEDULED, EventStatus.ACTIVE),
        "overdue": (EventStatus.SCHEDULED, EventStatus.LATE),
        "was-active": (EventStatus.ACTIVE, EventStatus.LATE),
    }
    assert upcoming.status == EventStatus.SCHEDULED
    assert done.status == EventStatus.COMPLETED
    assert shelved.status == EventStatus.BACKLOGGED
    assert undated.status == EventStatus.SCHEDULED

    assert run_tick(session, NOW, settings()).transitions == []


def test_resuming_paused_schedule_skips_paused_period(client: TestClient):
    sid = client.post("/api/schedules", json={"name": "x", "cron_expression": "0 9 * * *"}).json()[
        "id"
    ]
    client.patch(f"/api/schedules/{sid}", json={"is_active": False})
    resumed = client.patch(f"/api/schedules/{sid}", json={"is_active": True}).json()
    resumed_cursor = datetime.fromisoformat(resumed["last_generated_at"])
    assert abs(datetime.now(UTC) - resumed_cursor) < timedelta(minutes=1)

    # Patching other fields of an active schedule leaves the cursor alone.
    again = client.patch(f"/api/schedules/{sid}", json={"is_active": True, "priority": 2}).json()
    assert again["last_generated_at"] == resumed["last_generated_at"]


def test_run_forever_generates_in_background(tmp_path):
    # File DB: the job runs in a worker thread while this test polls from the main thread.
    engine = make_engine(f"sqlite:///{tmp_path / 'job.db'}")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    with factory() as s:
        s.add(Schedule(name="every minute", cron_expression="* * * * *"))
        s.commit()

    async def run_briefly():
        task = asyncio.create_task(
            run_forever(settings(scheduler_interval_seconds=0.01), session_factory=factory)
        )
        for _ in range(200):
            await asyncio.sleep(0.01)
            with factory() as s:
                if s.scalars(select(Event)).first() is not None:
                    break
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task

    asyncio.run(run_briefly())
    with factory() as s:
        # ~24h lookahead of a per-minute cron.
        assert len(s.scalars(select(Event)).all()) >= 1439
    engine.dispose()
