"""Database engine and the per-request session.

Each request gets one SQLAlchemy session. A service does all its writes and then calls
`db.commit()` once, so the writes and their audit event succeed or fail together.
"""

from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from .config import get_settings, sqlalchemy_url

engine = create_engine(sqlalchemy_url(get_settings().database_url), pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
