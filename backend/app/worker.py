"""Background work inside the API process: pickup reminders and phone push delivery (task T18).

One thread with a short sleep, which is enough for one municipality and needs no extra service. Several API
processes may each run it: reminders are claimed with a unique row and pushes with row locks.
"""

import logging
import threading
import time
from collections.abc import Callable

from sqlalchemy.orm import Session

from .db import SessionLocal
from .modules.notifications.push import deliver_pending
from .modules.schedules.service import send_due_reminders

log = logging.getLogger("safairoute.worker")

TICK_S = 3
JOBS: list[tuple[str, float, Callable[[Session], object]]] = [
    ("pickup reminders", 60, send_due_reminders),
    ("push delivery", TICK_S, deliver_pending),
]


def run_job(name: str, job: Callable[[Session], object]) -> None:
    """Run one job with its own database session. A failure is logged and must not stop the worker."""
    try:
        with SessionLocal() as db:
            job(db)
    except Exception:
        log.exception("Background job failed: %s", name)


class Worker:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="safairoute-worker", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=5)

    def _loop(self) -> None:
        due = {name: 0.0 for name, _, _ in JOBS}
        while not self._stop.is_set():
            for name, every_s, job in JOBS:
                if time.monotonic() >= due[name]:
                    run_job(name, job)
                    due[name] = time.monotonic() + every_s
            self._stop.wait(TICK_S)
