"""Audit trail: every important change is recorded in the same transaction as the change."""

import uuid
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from ..models import AuditEvent
from .request_info import client_ip


def write_audit(
    db: Session,
    request: Request,
    *,
    organization_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None = None,
    changes: Any = None,
) -> None:
    db.add(
        AuditEvent(
            organization_id=organization_id,
            actor_id=actor_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            change_summary=changes,
            request_id=getattr(request.state, "request_id", None),
            ip_address=client_ip(request),
        )
    )
