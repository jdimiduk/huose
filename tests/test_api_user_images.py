from fastapi.testclient import TestClient

from huose.api.users import MAX_IMAGE_BYTES

PNG = b"\x89PNG\r\n\x1a\n" + b"rest-of-png"
JPEG = b"\xff\xd8\xff\xe0" + b"rest-of-jpeg"
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"rest"


def _user(client: TestClient, name: str = "Ada") -> int:
    return client.post("/api/users", json={"name": name}).json()["id"]


def _put(client: TestClient, uid: int, data: bytes, content_type: str):
    return client.put(
        f"/api/users/{uid}/image", content=data, headers={"Content-Type": content_type}
    )


def _version(client: TestClient, uid: int):
    return next(u for u in client.get("/api/users").json() if u["id"] == uid)["image_version"]


def test_upload_get_replace_delete(client: TestClient):
    uid = _user(client)
    assert _version(client, uid) is None
    assert client.get(f"/api/users/{uid}/image").status_code == 404

    r = _put(client, uid, PNG, "image/png")
    assert r.status_code == 200
    v1 = r.json()["image_version"]
    assert v1 is not None and _version(client, uid) == v1

    got = client.get(f"/api/users/{uid}/image")
    assert got.status_code == 200
    assert got.content == PNG
    assert got.headers["content-type"] == "image/png"
    assert "immutable" in got.headers["cache-control"]

    v2 = _put(client, uid, JPEG, "image/jpeg").json()["image_version"]
    assert v2 != v1
    got = client.get(f"/api/users/{uid}/image")
    assert (got.content, got.headers["content-type"]) == (JPEG, "image/jpeg")

    assert client.delete(f"/api/users/{uid}/image").status_code == 204
    assert _version(client, uid) is None
    assert client.get(f"/api/users/{uid}/image").status_code == 404
    assert client.delete(f"/api/users/{uid}/image").status_code == 204  # idempotent


def test_accepts_webp_and_gif(client: TestClient):
    uid = _user(client)
    assert _put(client, uid, WEBP, "image/webp").status_code == 200
    assert _put(client, uid, b"GIF89a...", "image/gif").status_code == 200


def test_rejects_non_images_and_mismatches(client: TestClient):
    uid = _user(client)
    assert _put(client, uid, b"hello", "text/plain").status_code == 415
    assert _put(client, uid, PNG, "image/jpeg").status_code == 415  # label doesn't match bytes
    assert _put(client, uid, b"RIFF\x00\x00\x00\x00WAVE", "image/webp").status_code == 415
    assert _put(client, uid, b"<svg/>", "image/svg+xml").status_code == 415
    assert _version(client, uid) is None


def test_rejects_oversized(client: TestClient):
    uid = _user(client)
    big = PNG + b"\0" * MAX_IMAGE_BYTES
    assert _put(client, uid, big, "image/png").status_code == 413
    assert _version(client, uid) is None


def test_unknown_user(client: TestClient):
    assert _put(client, 999, PNG, "image/png").status_code == 404
    assert client.get("/api/users/999/image").status_code == 404
    assert client.delete("/api/users/999/image").status_code == 404


def test_deleting_user_removes_picture(client: TestClient, api_session_factory):
    from huose.models import UserImage

    uid = _user(client)
    _put(client, uid, PNG, "image/png")
    assert client.delete(f"/api/users/{uid}").status_code == 204
    with api_session_factory() as s:
        assert s.get(UserImage, uid) is None
