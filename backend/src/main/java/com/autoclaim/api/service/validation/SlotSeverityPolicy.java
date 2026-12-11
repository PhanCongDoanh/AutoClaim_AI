package com.autoclaim.api.service.validation;

import com.autoclaim.api.dto.response.SlotValidationResponseDto;
import com.autoclaim.api.entity.enums.SlotSeverity;

import java.util.Set;

/**
 * BLOCK / WARN / PASS for validate-slot results. Mirrors {@code ai-service/slot_severity.py}; used for codes the
 * backend produces itself and when the AI response carries no severity (older AI service).
 * Unknown codes are BLOCK (fail closed).
 */
public final class SlotSeverityPolicy {

    /** The AI service could not give an answer: never block the rental because of our own infrastructure. */
    public static final Set<String> INFRASTRUCTURE_CODES = Set.of("AI_SERVICE_UNAVAILABLE", "AI_VALIDATION_ERROR");

    private static final Set<String> WARN_CODES = Set.of(
            "VIEWPOINT_UNCERTAIN",
            "WRONG_VIEWPOINT",
            "EXCESSIVE_DEVIATION",
            "ALIGNMENT_FAILED",
            "ALIGNMENT_UNRELIABLE",
            "IMAGE_TOO_BLURRY",
            "IMAGE_TOO_DARK",
            "IMAGE_TOO_BRIGHT",
            // A missing check-in photo must not stop a renter from returning the car.
            "REFERENCE_IMAGE_MISSING",
            "MISSING_REFERENCE_IMAGE",
            "AI_SERVICE_UNAVAILABLE",
            "AI_VALIDATION_ERROR"
    );

    private SlotSeverityPolicy() {
    }

    public static SlotSeverity classify(boolean valid, String errorCode) {
        if (valid) {
            return SlotSeverity.PASS;
        }
        return errorCode != null && WARN_CODES.contains(errorCode) ? SlotSeverity.WARN : SlotSeverity.BLOCK;
    }

    /**
     * Severity of a result: the AI's own value when present and consistent with {@code valid}, otherwise derived
     * from the error code. A result marked invalid is never treated as PASS.
     */
    public static SlotSeverity resolve(SlotValidationResponseDto result) {
        if (result == null) {
            return SlotSeverity.WARN;
        }
        SlotSeverity reported = result.getSeverity();
        if (reported == null || (reported == SlotSeverity.PASS) != result.isValid()) {
            return classify(result.isValid(), result.getErrorCode());
        }
        return reported;
    }
}
