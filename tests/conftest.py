import os

# Must be set before huose modules read settings; tests drive the scheduler explicitly.
os.environ["HUOSE_SCHEDULER_ENABLED"] = "false"

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from huose.db import get_session, make_engine
from huose.main import app
from huose.models import Base


@pytest.fixture
def session() -> Iterator[Session]:
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as s:
        yield s
    engine.dispose()


@pytest.fixture
def api_session_factory() -> Iterator[sessionmaker[Session]]:
    """Sessions on the same in-memory database the `client` fixture's API uses."""
    # One shared connection so every request (and the test) sees the same database.
    engine = make_engine("sqlite://", poolclass=StaticPool)
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, expire_on_commit=False)
    engine.dispose()


@pytest.fixture
def client(api_session_factory: sessionmaker[Session]) -> Iterator[TestClient]:
    def override() -> Iterator[Session]:
        with api_session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
