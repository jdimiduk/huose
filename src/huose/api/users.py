from fastapi import APIRouter, status
from sqlalchemy import select

from huose.api.deps import Limit, Offset, SessionDep, apply_changes, get_or_404
from huose.models import User, UserRole
from huose.schemas import UserCreate, UserRead, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])


@router.post("", status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, session: SessionDep) -> UserRead:
    user = User(**body.model_dump())
    session.add(user)
    session.commit()
    return UserRead.model_validate(user)


@router.get("")
def list_users(
    session: SessionDep, role: UserRole | None = None, limit: Limit = 50, offset: Offset = 0
) -> list[UserRead]:
    stmt = select(User).order_by(User.name, User.id).limit(limit).offset(offset)
    if role is not None:
        stmt = stmt.where(User.role == role)
    return [UserRead.model_validate(u) for u in session.scalars(stmt)]


@router.get("/{user_id}")
def get_user(user_id: int, session: SessionDep) -> UserRead:
    return UserRead.model_validate(get_or_404(session, User, user_id))


@router.patch("/{user_id}")
def update_user(user_id: int, body: UserUpdate, session: SessionDep) -> UserRead:
    user = get_or_404(session, User, user_id)
    apply_changes(user, body.changes())
    session.commit()
    return UserRead.model_validate(user)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, session: SessionDep) -> None:
    # Schedules/events keep existing; their assignee/creator FKs are set NULL by the DB.
    session.delete(get_or_404(session, User, user_id))
    session.commit()
