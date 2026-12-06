from fastapi import APIRouter

from huose.api import events, schedules, users

api_router = APIRouter(prefix="/api")
api_router.include_router(users.router)
api_router.include_router(schedules.router)
api_router.include_router(events.router)
