from fastapi.testclient import TestClient


def _users(client: TestClient, *names: str) -> list[int]:
    return [client.post("/api/users", json={"name": n}).json()["id"] for n in names]


def test_board_starts_empty(client: TestClient):
    assert client.get("/api/board").json() == {"user_ids": []}


def test_set_board_keeps_order_and_replaces(client: TestClient):
    ada, bo, cy = _users(client, "Ada", "Bo", "Cy")
    r = client.put("/api/board", json={"user_ids": [cy, ada, bo]})
    assert r.status_code == 200
    assert r.json() == {"user_ids": [cy, ada, bo]}
    assert client.get("/api/board").json() == {"user_ids": [cy, ada, bo]}

    client.put("/api/board", json={"user_ids": [bo, cy]})
    assert client.get("/api/board").json() == {"user_ids": [bo, cy]}
    client.put("/api/board", json={"user_ids": []})
    assert client.get("/api/board").json() == {"user_ids": []}


def test_set_board_rejects_bad_ids(client: TestClient):
    (ada,) = _users(client, "Ada")
    client.put("/api/board", json={"user_ids": [ada]})
    assert client.put("/api/board", json={"user_ids": [ada, ada]}).status_code == 422
    r = client.put("/api/board", json={"user_ids": [ada, 999]})
    assert r.status_code == 422
    assert "999" in r.json()["detail"]
    assert client.get("/api/board").json() == {"user_ids": [ada]}  # unchanged


def test_deleting_a_user_removes_their_column(client: TestClient):
    ada, bo = _users(client, "Ada", "Bo")
    client.put("/api/board", json={"user_ids": [ada, bo]})
    assert client.delete(f"/api/users/{ada}").status_code == 204
    assert client.get("/api/board").json() == {"user_ids": [bo]}
