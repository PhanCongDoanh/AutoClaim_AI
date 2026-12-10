package com.autoclaim.api.dto.response;

import com.autoclaim.api.entity.enums.BookingStatus;
import com.autoclaim.api.entity.enums.SessionType;
import lombok.Builder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Everything the check-out screens (AI progress, results, report) need, so they can be rebuilt after a
 * page reload even once the booking is COMPLETED.
 */
@Builder
public record SessionResultResponseDto(
        UUID sessionId,
        SessionType sessionType,
        /** PENDING | PROCESSING | DONE | FAILED for CHECK_OUT (null in DB is reported as FAILED); null for CHECK_IN. */
        String aiStatus,
        /** When this session was created (the check-out time for a CHECK_OUT session). */
        LocalDateTime createdAt,
        UUID bookingId,
        BookingStatus bookingStatus,
        LocalDateTime expectedReturnAt,
        /** Latest CHECK_IN session of the same booking (equals {@code sessionId} for a CHECK_IN session). */
        UUID checkInSessionId,
        LocalDateTime checkInAt,
        UUID vehicleId,
        /** Vehicle fields only (rental fields are null); status is the vehicle's current status. */
        VehicleResponseDto vehicle,
        String renterName,
        String renterPhone,
        /** Staff member who created this session. */
        String staffName,
        /** Staff member who created the CHECK_IN session of the booking (handed the vehicle over). */
        String checkInStaffName,
        /** {@code bookings.handover_notes}; may be null. */
        String handoverNotes,
        /** {@code bookings.maintenance_notes} (set when the vehicle came back from maintenance); may be null. */
        String maintenanceNotes,
        /** When the booking's ID card photos were deleted (their {@code imageUrl} is then null); null otherwise. */
        LocalDateTime cccdPurgedAt,
        /** Admin "Giữ hồ sơ CCCD": the photos are kept past retention while true. */
        boolean cccdHold,
        String cccdHoldReason,
        String cccdHoldByName,
        /** Check-out time + retention; null while held, while the rental is ongoing or once purged. */
        LocalDateTime cccdScheduledPurgeAt,
        List<ImageResultDto> images
) {
}
