from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient


def iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def test_event_crud(client: TestClient):
    r = client.post("/api/events", json={"name": "Call plumber"})
    assert r.status_code == 201
    event = r.json()
    assert event["status"] == "active"  # undated: open right away
    assert event["effective_status"] == "active"  # undated one-off is simply open
    assert event["late_at"] is None and event["completed_at"] is None

    r = client.patch(f"/api/events/{event['id']}", json={"description": "leaky tap"})
    assert r.json()["description"] == "leaky tap"

    assert client.delete(f"/api/events/{event['id']}").status_code == 204
    assert client.get(f"/api/events/{event['id']}").status_code == 404


def test_effective_status_reflects_window(client: TestClient):
    now = datetime.now(UTC)
    late = client.post(
        "/api/events",
        json={"name": "late", "starts_at": iso(now - timedelta(hours=3)), "active_duration": 3600},
    ).json()
    assert late["status"] == "late"
    assert late["effective_status"] == "late"
    assert late["late_at"] == iso(now - timedelta(hours=2))

    future = client.post(
        "/api/events", json={"name": "future", "starts_at": iso(now + timedelta(days=1))}
    ).json()
    assert future["effective_status"] == "scheduled"


def test_completion_stamps_completed_at(client: TestClient):
    eid = client.post("/api/events", json={"name": "x"}).json()["id"]
    done = client.patch(f"/api/events/{eid}", json={"status": "completed"}).json()
    assert done["status"] == "completed" and done["completed_at"] is not None

    again = client.patch(f"/api/events/{eid}", json={"status": "completed"}).json()
    assert again["completed_at"] == done["completed_at"]

    reopened = client.patch(f"/api/events/{eid}", json={"status": "backlogged"}).json()
    assert reopened["completed_at"] is None

    created_done = client.post("/api/events", json={"name": "y", "status": "completed"}).json()
    assert created_done["completed_at"] is not None


def test_event_validation(client: TestClient):
    bad = [
        {"name": ""},
        {"name": "x", "status": "overdue"},
        {"name": "x", "priority": 6},
        {"name": "x", "starts_at": "2026-01-01T09:00:00"},
        {"name": "x", "assignee_id": 7},
        {"name": "x", "schedule_id": 7},
    ]
    for body in bad:
        assert client.post("/api/events", json=body).status_code == 422, body
    eid = client.post("/api/events", json={"name": "x"}).json()["id"]
    assert client.patch(f"/api/events/{eid}", json={"status": None}).status_code == 422


def test_list_events_filters_and_order(client: TestClient):
    uid = client.post("/api/users", json={"name": "Ada"}).json()["id"]
    t0 = datetime(2026, 3, 1, tzinfo=UTC)

    def mk(name, **kw):
        return client.post("/api/events", json={"name": name, **kw}).json()["id"]

    mk("low", priority=5, assignee_id=uid, starts_at=iso(t0))
    mk("high-undated", priority=1, assignee_id=uid)
    mk("high-later", priority=1, assignee_id=uid, starts_at=iso(t0 + timedelta(days=1)))
    mk("high-sooner", priority=1, assignee_id=uid, starts_at=iso(t0))
    done = mk("other", priority=1, starts_at=iso(t0))
    client.patch(f"/api/events/{done}", json={"status": "completed"})

    names = [e["name"] for e in client.get("/api/events", params={"assignee_id": uid}).json()]
    assert names == ["high-sooner", "high-later", "high-undated", "low"]

    completed = client.get("/api/events", params={"status": "completed"}).json()
    assert [e["name"] for e in completed] == ["other"]
    multi = client.get("/api/events", params=[("status", "completed"), ("status", "active")])
    assert len(multi.json()) == 5

    window = client.get(
        "/api/events",
        params={"starts_after": iso(t0), "starts_before": iso(t0 + timedelta(hours=1))},
    ).json()
    assert {e["name"] for e in window} == {"low", "high-sooner", "other"}


def test_list_events_for_several_assignees(client: TestClient):
    ada, bo, cy = (
        client.post("/api/users", json={"name": n}).json()["id"] for n in ("Ada", "Bo", "Cy")
    )
    t0 = datetime(2026, 3, 1, tzinfo=UTC)
    for name, uid, prio in [("ada", ada, 3), ("bo", bo, 1), ("cy", cy, 2), ("nobody", None, 1)]:
        body = {"name": name, "assignee_id": uid, "priority": prio, "starts_at": iso(t0)}
        client.post("/api/events", json=body)

    both = client.get("/api/events", params=[("assignee_id", ada), ("assignee_id", bo)]).json()
    assert [e["name"] for e in both] == ["bo", "ada"]  # still priority order across people
    assert len(client.get("/api/events").json()) == 4


def test_stored_status_matches_window_on_write(client: TestClient):
    now = datetime.now(UTC)
    undated = client.post("/api/events", json={"name": "undated"}).json()
    assert undated["status"] == "active"  # visible in the default active/late view

    started = client.post(
        "/api/events", json={"name": "started", "starts_at": iso(now - timedelta(hours=1))}
    ).json()
    assert started["status"] == "active"

    future = client.post(
        "/api/events", json={"name": "future", "starts_at": iso(now + timedelta(hours=1))}
    ).json()
    assert future["status"] == "scheduled"

    overdue = client.post(
        "/api/events",
        json={"name": "overdue", "starts_at": iso(now - timedelta(hours=3)), "active_duration": 60},
    ).json()
    assert overdue["status"] == "late"
    client.patch(f"/api/events/{overdue['id']}", json={"status": "completed"})
    reopened = client.patch(f"/api/events/{overdue['id']}", json={"status": "active"}).json()
    assert reopened["status"] == "late"

    # Manual statuses are kept as given.
    shelved = client.post("/api/events", json={"name": "s", "status": "backlogged"}).json()
    assert shelved["status"] == "backlogged"
