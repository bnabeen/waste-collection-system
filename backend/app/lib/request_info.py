from datetime import UTC, datetime

from fastapi import Request


def client_ip(request: Request) -> str | None:
    return request.client.host[:45] if request.client else None


def user_agent(request: Request) -> str | None:
    value = request.headers.get("user-agent")
    return value[:255] if value else None


def utcnow() -> datetime:
    return datetime.now(UTC)


def iso(value: datetime | None) -> str | None:
    """JSON date format shared with the clients, e.g. 2026-12-14T05:30:00.000Z."""
    if value is None:
        return None
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
