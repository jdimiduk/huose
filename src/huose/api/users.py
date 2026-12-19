from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select

from huose.api.deps import Limit, Offset, SessionDep, apply_changes, get_or_404
from huose.models import User, UserImage, UserRole, utcnow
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


# --- Pictures ----------------------------------------------------------------------------

MAX_IMAGE_BYTES = 5 * 1024 * 1024
# Allowed types and how each file format starts, so a mislabelled upload is refused.
_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/gif": (b"GIF87a", b"GIF89a"),
    "image/webp": (b"RIFF",),  # plus "WEBP" at offset 8, checked below
}


def _check_image(content_type: str, data: bytes) -> None:
    signatures = _SIGNATURES.get(content_type)
    ok = signatures is not None and data.startswith(signatures)
    if content_type == "image/webp":
        ok = ok and data[8:12] == b"WEBP"
    if not ok:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "picture must be a PNG, JPEG, WebP or GIF image",
        )


@router.put("/{user_id}/image")
async def set_user_image(user_id: int, request: Request, session: SessionDep) -> UserRead:
    """Set or replace the user's picture. The request body is the image file itself."""
    user = get_or_404(session, User, user_id)
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_IMAGE_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "picture must be 5 MB or less")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "picture must be 5 MB or less")
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    _check_image(content_type, bytes(data))

    if user.image is None:
        user.image = UserImage(content_type=content_type, data=bytes(data))
    else:
        user.image.content_type = content_type
        user.image.data = bytes(data)
        user.image.updated_at = utcnow()  # also bumps image_version for cache-busting
    session.commit()
    return UserRead.model_validate(user)


@router.get("/{user_id}/image", response_class=Response)
def get_user_image(user_id: int, session: SessionDep) -> Response:
    image = session.get(UserImage, user_id)
    if image is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"User {user_id} has no picture")
    return Response(
        content=image.data,
        media_type=image.content_type,
        # Clients request it as ?v=<image_version>, so a given URL never changes.
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.delete("/{user_id}/image", status_code=status.HTTP_204_NO_CONTENT)
def delete_user_image(user_id: int, session: SessionDep) -> None:
    user = get_or_404(session, User, user_id)
    user.image = None
    session.commit()
