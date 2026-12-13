from fastapi.testclient import TestClient

BASE = {"name": "Water plants", "cron_expression": "0 9 * * *"}


def test_schedule_crud(client: TestClient):
    uid = client.post("/api/users", json={"name": "Ada"}).json()["id"]
    r = client.post(
        "/api/schedules",
        json=BASE | {"timezone": "America/New_York", "active_duration": "PT4H", "assignee_id": uid},
    )
    assert r.status_code == 201
    sched = r.json()
    assert sched["active_duration"] == "PT4H"
    assert sched["priority"] == 3 and sched["is_active"] is True

    r = client.patch(f"/api/schedules/{sched['id']}", json={"is_active": False, "priority": 1})
    assert r.json()["is_active"] is False and r.json()["priority"] == 1

    r = client.patch(f"/api/schedules/{sched['id']}", json={"assignee_id": None})
    assert r.json()["assignee_id"] is None

    assert client.delete(f"/api/schedules/{sched['id']}").status_code == 204
    assert client.get(f"/api/schedules/{sched['id']}").status_code == 404


def test_schedule_validation(client: TestClient):
    bad = [
        {"cron_expression": "nope"},
        {"timezone": "Mars/Base"},
        {"priority": 0},
        {"active_duration": 0},
        {"starts_at": "2026-01-01T00:00:00"},  # naive
        {"assignee_id": 42},  # unknown user
    ]
    for override in bad:
        assert client.post("/api/schedules", json=BASE | override).status_code == 422, override
    sid = client.post("/api/schedules", json=BASE).json()["id"]
    assert client.patch(f"/api/schedules/{sid}", json={"cron_expression": "x"}).status_code == 422
    assert client.patch(f"/api/schedules/{sid}", json={"timezone": None}).status_code == 422


def test_list_schedules_filters(client: TestClient):
    uid = client.post("/api/users", json={"name": "Ada"}).json()["id"]
    client.post("/api/schedules", json=BASE | {"name": "b", "priority": 2, "assignee_id": uid})
    client.post("/api/schedules", json=BASE | {"name": "a", "priority": 2})
    client.post("/api/schedules", json=BASE | {"name": "z", "priority": 1, "is_active": False})
    assert [s["name"] for s in client.get("/api/schedules").json()] == ["z", "a", "b"]
    mine = client.get("/api/schedules", params={"assignee_id": uid}).json()
    assert [s["name"] for s in mine] == ["b"]
    active = client.get("/api/schedules", params={"is_active": True}).json()
    assert [s["name"] for s in active] == ["a", "b"]


def test_occurrences_preview(client: TestClient):
    sid = client.post("/api/schedules", json=BASE | {"timezone": "America/New_York"}).json()["id"]
    r = client.get(
        f"/api/schedules/{sid}/occurrences",
        params={"after": "2026-03-06T15:00:00Z", "count": 3},
    )
    assert r.status_code == 200
    assert r.json()["occurrences"] == [
        "2026-03-07T14:00:00Z",
        "2026-03-08T13:00:00Z",
        "2026-03-09T13:00:00Z",
    ]
    assert client.get(f"/api/schedules/{sid}/occurrences", params={"count": 99}).status_code == 422


def test_generate_event_and_conflict(client: TestClient):
    uid = client.post("/api/users", json={"name": "Ada"}).json()["id"]
    sid = client.post(
        "/api/schedules", json=BASE | {"priority": 2, "assignee_id": uid, "description": "d"}
    ).json()["id"]
    body = {"starts_at": "2026-03-01T09:00:00Z"}

    r = client.post(f"/api/schedules/{sid}/events", json=body)
    assert r.status_code == 201
    event = r.json()
    assert event["schedule_id"] == sid
    assert event["name"] == "Water plants" and event["description"] == "d"
    assert event["priority"] == 2 and event["assignee_id"] == uid
    assert event["active_duration"] == "P1D"

    assert client.post(f"/api/schedules/{sid}/events", json=body).status_code == 409
    assert client.post("/api/schedules/999/events", json=body).status_code == 404

    # Deleting the schedule keeps the event as history.
    client.delete(f"/api/schedules/{sid}")
    assert client.get(f"/api/events/{event['id']}").json()["schedule_id"] is None


def test_preview_unsaved_schedule(client: TestClient):
    r = client.get(
        "/api/schedules/preview",
        params={
            "cron_expression": "0 9 * * *",
            "timezone": "America/New_York",
            "after": "2026-03-06T15:00:00Z",
            "count": 2,
        },
    )
    assert r.status_code == 200
    assert r.json() == {
        "schedule_id": None,
        "timezone": "America/New_York",
        "occurrences": ["2026-03-07T14:00:00Z", "2026-03-08T13:00:00Z"],
    }
    assert client.get("/api/schedules").json() == []  # nothing persisted
    bad = client.get("/api/schedules/preview", params={"cron_expression": "nope"})
    assert bad.status_code == 422
    bad_tz = client.get(
        "/api/schedules/preview", params={"cron_expression": "* * * * *", "timezone": "Nope/X"}
    )
    assert bad_tz.status_code == 422


def _seed_schedule_with_tasks(client: TestClient, session_factory):
    """Daily 09:00 schedule with one past completed task, one started task, and two
    upcoming pre-generated ones. Returns (schedule id, now)."""
    from datetime import UTC, datetime, timedelta

    from huose.models import Event, EventStatus

    now = datetime.now(UTC)
    sid = client.post("/api/schedules", json=BASE).json()["id"]
    with session_factory() as s:
        rows = [
            (now - timedelta(days=2), EventStatus.COMPLETED),
            (now - timedelta(hours=1), EventStatus.ACTIVE),
            (now + timedelta(hours=2), EventStatus.SCHEDULED),
            (now + timedelta(hours=26), EventStatus.SCHEDULED),
        ]
        s.add_all(
            Event(name="t", schedule_id=sid, starts_at=at, status=status) for at, status in rows
        )
        s.commit()
    return sid, now


def _event_statuses(client: TestClient) -> list[str]:
    params = [("status", s) for s in ("scheduled", "active", "late", "completed")]
    return sorted(e["status"] for e in client.get("/api/events", params=params).json())


def test_next_occurrence(client: TestClient):
    sched = client.post("/api/schedules", json=BASE).json()
    assert sched["next_occurrence"] is not None
    paused = client.patch(f"/api/schedules/{sched['id']}", json={"is_active": False}).json()
    assert paused["next_occurrence"] is None
    ended = client.post("/api/schedules", json=BASE | {"ends_at": "2020-01-01T00:00:00Z"}).json()
    assert ended["next_occurrence"] is None
    future = client.post("/api/schedules", json=BASE | {"starts_at": "2099-01-01T00:00:00Z"}).json()
    assert future["next_occurrence"] == "2099-01-01T09:00:00Z"


def test_editing_schedule_discards_upcoming_tasks_only(client: TestClient, api_session_factory):
    from datetime import datetime

    sid, now = _seed_schedule_with_tasks(client, api_session_factory)
    assert _event_statuses(client) == ["active", "completed", "scheduled", "scheduled"]

    updated = client.patch(f"/api/schedules/{sid}", json={"cron_expression": "0 18 * * *"}).json()
    assert _event_statuses(client) == ["active", "completed"]
    assert datetime.fromisoformat(updated["last_generated_at"]) >= now

    # The job then regenerates upcoming tasks from the new settings.
    from huose.scheduler import run_tick

    with api_session_factory() as s:
        created = run_tick(s).created
        assert created and all(e.starts_at.hour == 18 for e in created)


def test_pausing_and_deleting_discard_upcoming_tasks(client: TestClient, api_session_factory):
    sid, _ = _seed_schedule_with_tasks(client, api_session_factory)
    client.patch(f"/api/schedules/{sid}", json={"is_active": False})
    assert _event_statuses(client) == ["active", "completed"]

    sid2, _ = _seed_schedule_with_tasks(client, api_session_factory)
    assert client.delete(f"/api/schedules/{sid2}").status_code == 204
    events = client.get("/api/events", params=[("status", "active"), ("status", "completed")])
    # Second schedule's history is kept (schedule link cleared); first schedule's remains linked.
    assert sorted((e["schedule_id"] is None) for e in events.json()) == [False, False, True, True]
    assert _event_statuses(client) == ["active", "active", "completed", "completed"]
