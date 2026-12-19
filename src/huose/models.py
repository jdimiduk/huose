"""Core data model: users, recurring schedules, and concrete events (activities)."""

from __future__ import annotations

import enum
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from itertools import islice
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from croniter import croniter
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Interval,
    LargeBinary,
    MetaData,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, validates

# Stable constraint names so Alembic migrations (incl. SQLite batch mode) can reference them.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

PRIORITY_HIGHEST = 1
PRIORITY_LOWEST = 5
PRIORITY_DEFAULT = 3
DEFAULT_ACTIVE_DURATION = timedelta(days=1)


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Stores datetimes as UTC and always returns timezone-aware values.

    SQLite has no timezone support, so values come back naive; this normalizes them.
    Naive datetimes passed in are rejected to avoid silent local-time bugs.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime not allowed; use a timezone-aware value")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class UserRole(enum.StrEnum):
    ADMIN = "admin"
    MEMBER = "member"


class EventStatus(enum.StrEnum):
    SCHEDULED = "scheduled"  # created, active window not yet open
    ACTIVE = "active"  # inside its active window
    LATE = "late"  # active window passed without completion
    COMPLETED = "completed"
    IGNORED = "ignored"
    BACKLOGGED = "backlogged"  # deliberately deferred


TIME_DRIVEN_STATUSES = frozenset({EventStatus.SCHEDULED, EventStatus.ACTIVE, EventStatus.LATE})


def _str_enum(enum_cls: type[enum.StrEnum], name: str) -> Enum:
    # Stored as plain strings (no native/CHECK enum) so new values need no migration.
    return Enum(
        enum_cls,
        name=name,
        native_enum=False,
        create_constraint=False,
        length=32,
        values_callable=lambda e: [m.value for m in e],
        validate_strings=True,
    )


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map = {datetime: UTCDateTime}


class TimestampMixin:
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        default=utcnow, onupdate=utcnow, server_default=func.now()
    )


def validate_priority(value: int) -> int:
    if not PRIORITY_HIGHEST <= value <= PRIORITY_LOWEST:
        raise ValueError(f"priority must be between {PRIORITY_HIGHEST} and {PRIORITY_LOWEST}")
    return value


def validate_cron(value: str) -> str:
    if not croniter.is_valid(value):
        raise ValueError(f"invalid cron expression: {value!r}")
    return value


def validate_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"unknown timezone: {value!r}") from exc
    return value


def _priority_check() -> CheckConstraint:
    return CheckConstraint(
        f"priority BETWEEN {PRIORITY_HIGHEST} AND {PRIORITY_LOWEST}", name="priority_range"
    )


class User(TimestampMixin, Base):
    __tablename__ = "users"

    name: Mapped[str] = mapped_column(String(100))
    role: Mapped[UserRole] = mapped_column(
        _str_enum(UserRole, "user_role"), default=UserRole.MEMBER
    )

    assigned_schedules: Mapped[list[Schedule]] = relationship(
        back_populates="assignee", foreign_keys="Schedule.assignee_id", passive_deletes=True
    )
    assigned_events: Mapped[list[Event]] = relationship(
        back_populates="assignee", foreign_keys="Event.assignee_id", passive_deletes=True
    )
    # Loaded with the user (without the bytes) so listings can report whether a picture exists.
    image: Mapped[UserImage | None] = relationship(
        lazy="selectin", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def image_version(self) -> int | None:
        """Changes whenever the picture does (ms timestamp), for cache-busting its URL."""
        return int(self.image.updated_at.timestamp() * 1000) if self.image else None

    def __repr__(self) -> str:
        return f"User(id={self.id!r}, name={self.name!r}, role={self.role!r})"


class Schedule(TimestampMixin, Base):
    """A recurring activity template plus the cron rule that generates events from it."""

    __tablename__ = "schedules"
    __table_args__ = (_priority_check(),)

    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    cron_expression: Mapped[str] = mapped_column(String(100))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    active_duration: Mapped[timedelta] = mapped_column(Interval, default=DEFAULT_ACTIVE_DURATION)
    priority: Mapped[int] = mapped_column(Integer, default=PRIORITY_DEFAULT)
    is_active: Mapped[bool] = mapped_column(default=True)
    starts_at: Mapped[datetime | None]
    ends_at: Mapped[datetime | None]
    last_generated_at: Mapped[datetime | None]

    assignee_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    assignee: Mapped[User | None] = relationship(
        back_populates="assigned_schedules", foreign_keys=[assignee_id]
    )
    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_id])
    events: Mapped[list[Event]] = relationship(back_populates="schedule", passive_deletes=True)

    @validates("cron_expression")
    def _validate_cron(self, _key: str, value: str) -> str:
        return validate_cron(value)

    @validates("timezone")
    def _validate_timezone(self, _key: str, value: str) -> str:
        return validate_timezone(value)

    @validates("priority")
    def _validate_priority(self, _key: str, value: int) -> int:
        return validate_priority(value)

    def iter_occurrences(self, after: datetime) -> Iterator[datetime]:
        """Endless cron fire times strictly after `after`, evaluated in the schedule's
        timezone (so DST is respected) and yielded in UTC."""
        if after.tzinfo is None:
            raise ValueError("`after` must be timezone-aware")
        tz = ZoneInfo(self.timezone or "UTC")
        it = croniter(self.cron_expression, after.astimezone(tz))
        while True:
            yield it.get_next(datetime).astimezone(UTC)

    @property
    def next_occurrence(self) -> datetime | None:
        """Next time this schedule will fire from now, honouring its start/end window;
        None when paused or finished."""
        if not self.is_active:
            return None
        after = utcnow()
        if self.starts_at is not None and self.starts_at > after:
            after = self.starts_at - timedelta(microseconds=1)
        occurrence = next(self.iter_occurrences(after))
        if self.ends_at is not None and occurrence > self.ends_at:
            return None
        return occurrence

    def next_occurrences(self, after: datetime, count: int = 1) -> list[datetime]:
        """The next `count` fire times strictly after `after`, in UTC."""
        return list(islice(self.iter_occurrences(after), count))

    def create_event(self, starts_at: datetime) -> Event:
        """Build (but don't add/flush) an event for one occurrence. Template fields are
        copied so later edits to the schedule don't rewrite history."""
        return Event(
            name=self.name,
            status=EventStatus.SCHEDULED,
            description=self.description,
            # Column defaults only apply at flush, so fall back for unsaved schedules.
            priority=self.priority if self.priority is not None else PRIORITY_DEFAULT,
            active_duration=(
                self.active_duration
                if self.active_duration is not None
                else DEFAULT_ACTIVE_DURATION
            ),
            starts_at=starts_at,
            schedule=self,
            assignee=self.assignee,
            created_by=self.created_by,
        )

    def __repr__(self) -> str:
        return f"Schedule(id={self.id!r}, name={self.name!r}, cron={self.cron_expression!r})"


class Event(TimestampMixin, Base):
    """A concrete activity instance, generated by a schedule or created one-off."""

    __tablename__ = "events"
    __table_args__ = (
        _priority_check(),
        UniqueConstraint("schedule_id", "starts_at"),
        Index("ix_events_assignee_status_priority", "assignee_id", "status", "priority"),
    )

    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[EventStatus] = mapped_column(
        _str_enum(EventStatus, "event_status"), default=EventStatus.SCHEDULED, index=True
    )
    priority: Mapped[int] = mapped_column(Integer, default=PRIORITY_DEFAULT, index=True)
    starts_at: Mapped[datetime | None] = mapped_column(index=True)
    active_duration: Mapped[timedelta | None] = mapped_column(Interval)
    completed_at: Mapped[datetime | None]

    schedule_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedules.id", ondelete="SET NULL"), index=True
    )
    assignee_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    schedule: Mapped[Schedule | None] = relationship(back_populates="events")
    assignee: Mapped[User | None] = relationship(
        back_populates="assigned_events", foreign_keys=[assignee_id]
    )
    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_id])

    @validates("priority")
    def _validate_priority(self, _key: str, value: int) -> int:
        return validate_priority(value)

    @property
    def late_at(self) -> datetime | None:
        """When the active window closes; None means the event never becomes late."""
        if self.starts_at is None or self.active_duration is None:
            return None
        return self.starts_at + self.active_duration

    def sync_time_status(self, now: datetime | None = None) -> None:
        """If the stored status is time-driven (scheduled/active/late), replace it with the
        one the active window implies at `now`. Manual statuses are left alone."""
        if self.status in TIME_DRIVEN_STATUSES:
            self.status = self.effective_status(now)

    @property
    def current_status(self) -> EventStatus:
        """`effective_status()` evaluated now."""
        return self.effective_status()

    def effective_status(self, now: datetime | None = None) -> EventStatus:
        """Status as it should be at `now`. Manual/terminal statuses (completed, ignored,
        backlogged) are returned unchanged; time-driven ones are derived from the window."""
        if self.status not in TIME_DRIVEN_STATUSES:
            return self.status
        now = now or utcnow()
        if self.starts_at is not None and now < self.starts_at:
            return EventStatus.SCHEDULED
        late_at = self.late_at
        if late_at is not None and now >= late_at:
            return EventStatus.LATE
        if self.starts_at is None:
            # Undated one-off: no window, so it is simply open.
            return EventStatus.ACTIVE if self.status == EventStatus.SCHEDULED else self.status
        return EventStatus.ACTIVE

    def __repr__(self) -> str:
        return f"Event(id={self.id!r}, name={self.name!r}, status={self.status!r})"


class BoardColumn(Base):
    """One person's column on the shared board. Deleting the user removes their column."""

    __tablename__ = "board_columns"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer)

    def __repr__(self) -> str:
        return f"BoardColumn(user_id={self.user_id!r}, position={self.position!r})"


class UserImage(Base):
    """A user's optional picture, shown behind their board column."""

    __tablename__ = "user_images"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    content_type: Mapped[str] = mapped_column(String(50))
    # Deferred so loading users (and their image rows) never pulls in the bytes.
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    updated_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)

    def __repr__(self) -> str:
        return f"UserImage(user_id={self.user_id!r}, content_type={self.content_type!r})"
