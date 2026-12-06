from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from huose.api import api_router
from huose.api.deps import SessionDep

app = FastAPI(title="Huose", version="0.1.0")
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
