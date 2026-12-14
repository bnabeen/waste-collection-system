"""Algorithm stage 2: priority scoring (proposal §5.3.3, task T6 / V4).

    Priority = 0.30·Urgency + 0.25·WaitingTime + 0.20·EstimatedWasteAmount
             + 0.15·SanitationRisk + 0.10·MissedCollectionHistory

The weights are the proposal's. Each factor is first normalized to 0–1, so the score is also 0–1
(shown as 0–100). The normalization rules below are the team's own, because the proposal gives only
the weights; they are explained in the report (PROGRESS.md "Data needed by the priority score"):

* Urgency: set by the municipality when verifying, 1–5 → value ÷ 5.
* Waiting time: hours since verification ÷ 72, capped at 1 (three days of waiting reaches the maximum).
* Estimated waste amount: chosen by the citizen, small 0.33 / medium 0.66 / large 1.
* Sanitation risk: fixed per report type (`categories.SANITATION_RISK`).
* Missed-collection history: other missed-collection reports within 50 m in the last 30 days ÷ 3,
  capped at 1 (a place missed three times is as bad as it gets).

This module is pure (no database, no clock) so it can be unit-tested and reused by route planning.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from .categories import SANITATION_RISK, WASTE_AMOUNT_SCORE

WEIGHTS: dict[str, float] = {
    "urgency": 0.30,
    "waitingTime": 0.25,
    "wasteAmount": 0.20,
    "sanitationRisk": 0.15,
    "missedHistory": 0.10,
}
LABELS: dict[str, str] = {
    "urgency": "Urgency",
    "waitingTime": "Waiting time",
    "wasteAmount": "Estimated waste amount",
    "sanitationRisk": "Sanitation risk",
    "missedHistory": "Missed-collection history",
}

MAX_URGENCY = 5
FULL_WAIT = timedelta(hours=72)
MISSED_FULL_COUNT = 3
MISSED_RADIUS_M = 50
MISSED_WINDOW = timedelta(days=30)
SCORED_STATUSES = ("VERIFIED", "ASSIGNED")


@dataclass(frozen=True)
class Factor:
    key: str
    value: str  # the raw input, readable ("4 of 5", "18 h", ...)
    normalized: float  # 0–1
    weight: float

    @property
    def points(self) -> float:
        """This factor's share of the 0–100 score."""
        return self.normalized * self.weight * 100


def _clamp(x: float) -> float:
    return max(0.0, min(1.0, x))


def priority(
    *, urgency: int, verified_at: datetime, now: datetime, waste_amount: str, category: str, missed_nearby: int
) -> tuple[float, list[Factor]]:
    """The 0–100 priority score of a verified report and the factors it is made of."""
    waited = max(now - verified_at, timedelta())
    hours = waited.total_seconds() / 3600
    factors = [
        Factor("urgency", f"{urgency} of {MAX_URGENCY}", _clamp(urgency / MAX_URGENCY), WEIGHTS["urgency"]),
        Factor("waitingTime", f"{hours:.1f} h since verification", _clamp(waited / FULL_WAIT), WEIGHTS["waitingTime"]),
        Factor("wasteAmount", waste_amount.lower(), WASTE_AMOUNT_SCORE[waste_amount], WEIGHTS["wasteAmount"]),
        Factor("sanitationRisk", category.replace("_", " ").lower(), SANITATION_RISK[category], WEIGHTS["sanitationRisk"]),
        Factor("missedHistory", f"{missed_nearby} nearby in 30 days", _clamp(missed_nearby / MISSED_FULL_COUNT), WEIGHTS["missedHistory"]),
    ]
    return round(sum(f.points for f in factors), 1), factors


def to_dto(score: float, factors: list[Factor]) -> dict:
    return {
        "score": score,
        "factors": [
            {"key": f.key, "label": LABELS[f.key], "value": f.value, "weight": f.weight, "normalized": round(f.normalized, 3), "points": round(f.points, 1)}
            for f in factors
        ],
    }
