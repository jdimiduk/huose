from typing import Annotated, Any

from fastapi import Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from huose.db import get_session
from huose.models import Base, Schedule, User

SessionDep = Annotated[Session, Depends(get_session)]
Limit = Annotated[int, Query(ge=1, le=200)]
Offset = Annotated[int, Query(ge=0)]


def get_or_404[M: Base](session: Session, model: type[M], obj_id: int) -> M:
    obj = session.get(model, obj_id)
    if obj is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{model.__name__} {obj_id} not found")
    return obj


_REFERENCES: dict[str, type[Base]] = {
    "assignee_id": User,
    "created_by_id": User,
    "schedule_id": Schedule,
}


def check_references(session: Session, data: dict[str, Any]) -> None:
    """Raise 422 if any foreign-key id in `data` points at a row that doesn't exist."""
    for field, model in _REFERENCES.items():
        ref_id = data.get(field)
        if ref_id is not None and session.get(model, ref_id) is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"{field}: {model.__name__} {ref_id} does not exist",
            )


def apply_changes(obj: Base, data: dict[str, Any]) -> None:
    for key, value in data.items():
        setattr(obj, key, value)
