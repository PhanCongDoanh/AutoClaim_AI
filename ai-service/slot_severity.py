"""
Severity of a validate-slot result, so staff are only hard-blocked by problems a person cannot judge away.

    BLOCK: the photo cannot be used at all (unreadable, too small, reused, no vehicle in frame).
    WARN : the AI is unsure or disagrees (viewpoint, alignment / deviation, blur / lighting); staff may keep the
           photo after looking at it themselves.
    PASS : valid.

Codes not listed here are treated as BLOCK (fail closed). The Spring backend keeps the same table in
SlotSeverityPolicy for codes it produces itself and for responses without a severity.
"""
from __future__ import annotations

BLOCK = "BLOCK"
WARN = "WARN"
PASS = "PASS"

WARN_CODES = frozenset({
    "VIEWPOINT_UNCERTAIN",
    "WRONG_VIEWPOINT",
    "EXCESSIVE_DEVIATION",
    "ALIGNMENT_FAILED",
    "ALIGNMENT_UNRELIABLE",
    "IMAGE_TOO_BLURRY",
    "IMAGE_TOO_DARK",
    "IMAGE_TOO_BRIGHT",
    # Missing check-in photo must not stop a renter from returning the car.
    "REFERENCE_IMAGE_MISSING",
})


def classify(result: dict) -> str:
    """Severity for one `validate_slot_pipeline` result."""
    if result.get("valid") is True:
        return PASS
    return WARN if result.get("error_code") in WARN_CODES else BLOCK


def with_severity(result: dict) -> dict:
    """Returns the result with a `severity` field added (the original dict is not modified)."""
    return {**result, "severity": classify(result)}
