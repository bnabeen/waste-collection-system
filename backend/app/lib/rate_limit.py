"""A small in-memory rate limiter for the public sign-in and registration endpoints.

Each client IP may make `limit` requests per `window_seconds` (sliding window). Kept in memory,
which is enough for a single API process. Switched off while tests run.
"""

import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request

from ..config import get_settings
from ..errors import AppError
from .request_info import client_ip


class RateLimit:
    def __init__(self, limit: int, window_seconds: int):
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def __call__(self, request: Request) -> None:
        if get_settings().is_test:
            return
        key = client_ip(request) or "unknown"
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                raise AppError(429, "RATE_LIMITED", "Too many attempts. Please wait and try again.")
            hits.append(now)
