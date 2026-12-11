package com.autoclaim.api.entity.enums;

/** Outcome level of a pre-validation (validate-slot) check. */
public enum SlotSeverity {
    /** The photo cannot be used; check-in / check-out is rejected. */
    BLOCK,
    /** The AI is unsure or disagrees; staff may keep the photo after checking it themselves. */
    WARN,
    PASS
}
