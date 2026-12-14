"""Report categories, statuses and the fixed values the priority score uses (proposal §5.3.3).

Sanitation risk is fixed per category (0–1). These numbers are the team's own judgement, not
given in the proposal; explain them in the report. Illegal dumping and roadside piles are open
to animals and rain, so they rank highest; an extra-collection request is planned demand.
"""

from typing import Literal

Category = Literal["ADDITIONAL_COLLECTION", "MISSED_COLLECTION", "ILLEGAL_DUMPING", "ROADSIDE_WASTE", "OVERFLOWING_BIN", "OTHER"]
WasteAmount = Literal["SMALL", "MEDIUM", "LARGE"]
Status = Literal["SUBMITTED", "VERIFIED", "ASSIGNED", "CLOSED", "REJECTED"]

CATEGORY_LABEL: dict[str, str] = {
    "ADDITIONAL_COLLECTION": "Extra collection request",
    "MISSED_COLLECTION": "Missed collection",
    "ILLEGAL_DUMPING": "Illegal dumping",
    "ROADSIDE_WASTE": "Roadside waste pile",
    "OVERFLOWING_BIN": "Overflowing bin",
    "OTHER": "Other waste problem",
}

SANITATION_RISK: dict[str, float] = {
    "ILLEGAL_DUMPING": 0.9,
    "ROADSIDE_WASTE": 0.8,
    "OVERFLOWING_BIN": 0.7,
    "MISSED_COLLECTION": 0.6,
    "OTHER": 0.5,
    "ADDITIONAL_COLLECTION": 0.4,
}

# Estimated waste amount normalized to 0–1 (PROGRESS.md §5.0).
WASTE_AMOUNT_SCORE: dict[str, float] = {"SMALL": 0.33, "MEDIUM": 0.66, "LARGE": 1.0}

# Statuses in which the report still needs work (used for "open" filters).
OPEN_STATUSES = ("SUBMITTED", "VERIFIED", "ASSIGNED")
