import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from huose.api import api_router
from huose.api.deps import SessionDep
from huose.config import get_settings
from huose.scheduler import run_forever


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    task = asyncio.create_task(run_forever()) if get_settings().scheduler_enabled else None
    yield
    if task is not None:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Huose", version="0.1.0", lifespan=lifespan)
app.include_router(api_router)


@app.exception_handler(IntegrityError)
async def integrity_error_handler(_request: Request, exc: IntegrityError) -> JSONResponse:
    # e.g. generating the same schedule occurrence twice (unique schedule_id + starts_at).
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"detail": "conflicts with existing data", "error": str(exc.orig)},
    )


@app.get("/health")
def health(session: SessionDep) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


def mount_frontend(app: FastAPI, dist: Path) -> None:
    """Serve the built single-page app: static assets, plus index.html for any other
    non-API path so client-side routes like /new work on reload."""
    dist = dist.resolve()
    index = dist / "index.html"
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and candidate.is_relative_to(dist):
            return FileResponse(candidate)  # e.g. favicon.svg
        return FileResponse(index)


if (get_settings().frontend_dist / "index.html").is_file():
    mount_frontend(app, get_settings().frontend_dist)
