package com.autoclaim.api.dto.response;

import java.time.LocalDateTime;
import java.util.UUID;

/** ID card retention state of a booking, returned by the hold / release endpoints. */
public record CccdStatusDto(
        UUID bookingId,
        LocalDateTime cccdPurgedAt,
        boolean cccdHold,
        String cccdHoldReason,
        String cccdHoldByName,
        LocalDateTime cccdHoldAt,
        /** Check-out time + retention; null while held, while the rental is ongoing or once purged. */
        LocalDateTime cccdScheduledPurgeAt
) {
}
