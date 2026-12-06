from fastapi.testclient import TestClient


def test_user_crud(client: TestClient):
    r = client.post("/api/users", json={"name": "Ada"})
    assert r.status_code == 201
    user = r.json()
    assert user["role"] == "member"

    assert client.get(f"/api/users/{user['id']}").json()["name"] == "Ada"

    r = client.patch(f"/api/users/{user['id']}", json={"role": "admin"})
    assert r.status_code == 200
    assert r.json() == user | {"role": "admin", "updated_at": r.json()["updated_at"]}

    assert client.delete(f"/api/users/{user['id']}").status_code == 204
    assert client.get(f"/api/users/{user['id']}").status_code == 404


def test_list_users_filters_and_orders(client: TestClient):
    for name, role in [("Zed", "admin"), ("Amy", "member"), ("Bo", "admin")]:
        client.post("/api/users", json={"name": name, "role": role})
    assert [u["name"] for u in client.get("/api/users").json()] == ["Amy", "Bo", "Zed"]
    admins = client.get("/api/users", params={"role": "admin"}).json()
    assert [u["name"] for u in admins] == ["Bo", "Zed"]
    assert len(client.get("/api/users", params={"limit": 1, "offset": 1}).json()) == 1


def test_user_validation(client: TestClient):
    assert client.post("/api/users", json={"name": ""}).status_code == 422
    assert client.post("/api/users", json={"name": "x", "role": "boss"}).status_code == 422
    uid = client.post("/api/users", json={"name": "x"}).json()["id"]
    assert client.patch(f"/api/users/{uid}", json={"name": None}).status_code == 422
    assert client.patch("/api/users/999", json={"name": "y"}).status_code == 404
    assert client.delete("/api/users/999").status_code == 404
