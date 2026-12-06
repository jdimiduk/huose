from collections.abc import Iterator

import pytest
from sqlalchemy.orm import Session

from huose.db import make_engine
from huose.models import Base


@pytest.fixture
def session() -> Iterator[Session]:
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as s:
        yield s
    engine.dispose()
