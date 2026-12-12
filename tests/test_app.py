from fastapi.testclient import TestClient

from huose.main import app


def test_health():
    assert TestClient(app).get("/health").json() == {"status": "ok"}


def test_mount_frontend_serves_spa(tmp_path):
    from fastapi import FastAPI

    from huose.api import api_router
    from huose.main import mount_frontend

    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    (tmp_path / "favicon.svg").write_text("<svg/>")
    (tmp_path.parent / "secret.txt").write_text("nope")

    spa_app = FastAPI()
    spa_app.include_router(api_router)
    mount_frontend(spa_app, tmp_path)
    c = TestClient(spa_app)

    assert c.get("/").text == "<html>app</html>"
    assert c.get("/new").text == "<html>app</html>"  # client-side route
    assert c.get("/assets/app.js").text == "console.log(1)"
    assert c.get("/favicon.svg").text == "<svg/>"
    assert c.get("/../secret.txt").text != "nope"
    r = c.get("/api/does-not-exist")
    assert r.status_code == 404 and r.json() == {"detail": "Not Found"}
