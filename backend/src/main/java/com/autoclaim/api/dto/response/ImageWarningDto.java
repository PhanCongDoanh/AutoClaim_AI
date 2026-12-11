package com.autoclaim.api.dto.response;

import com.autoclaim.api.entity.InspectionImage;

/**
 * AI pre-validation warning kept on a saved photo ({@code is_valid = false}).
 *
 * @param errorCode      validate-slot code, e.g. WRONG_VIEWPOINT
 * @param detectedAngle  angle the AI thought it saw, when known
 * @param staffConfirmed true: staff pressed "Keep this photo"; false: the warning only came up on the final
 *                       re-check at submit time
 */
public record ImageWarningDto(String errorCode, String detectedAngle, boolean staffConfirmed) {

    /** The warning stored on an image, or null when the photo passed pre-validation (or was never checked). */
    public static ImageWarningDto of(InspectionImage image) {
        if (image == null || !Boolean.FALSE.equals(image.getIsValid())) {
            return null;
        }
        return new ImageWarningDto(image.getErrorCode(), image.getDetectedAngle(), image.isStaffConfirmed());
    }
}
