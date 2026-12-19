from fastapi import APIRouter, HTTPException, status
from sqlalchemy import delete, select

from huose.api.deps import SessionDep
from huose.models import BoardColumn, User
from huose.schemas import Board

router = APIRouter(prefix="/board", tags=["board"])


def _read(session: SessionDep) -> Board:
    stmt = select(BoardColumn.user_id).order_by(BoardColumn.position)
    return Board(user_ids=list(session.scalars(stmt)))


@router.get("")
def get_board(session: SessionDep) -> Board:
    return _read(session)


@router.put("")
def set_board(body: Board, session: SessionDep) -> Board:
    """Replace the board's columns with `user_ids`, in that order."""
    known = set(session.scalars(select(User.id).where(User.id.in_(body.user_ids))))
    missing = [uid for uid in body.user_ids if uid not in known]
    if missing:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"user_ids: User {', '.join(map(str, missing))} does not exist",
        )
    session.execute(delete(BoardColumn))
    session.add_all(BoardColumn(user_id=uid, position=i) for i, uid in enumerate(body.user_ids))
    session.commit()
    return _read(session)
