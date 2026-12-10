package com.autoclaim.api.service.retention;

import com.autoclaim.api.entity.enums.AngleCode;
import com.autoclaim.api.entity.enums.BookingStatus;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;

/**
 * Pure rules of the ID card (CCCD) retention policy: photos are kept {@code retention} after the vehicle is returned,
 * never while the rental is ongoing, and never while an admin holds the file. The selection query of
 * {@code BookingRepository.findCccdPurgeCandidates} mirrors {@link #isEligibleForPurge}; the job re-checks every
 * candidate with this method under a row lock.
 */
public final class CccdRetentionPolicy {

    public static final Set<AngleCode> ID_CARD_ANGLES =
            Collections.unmodifiableSet(EnumSet.of(AngleCode.CCCD_FRONT, AngleCode.CCCD_BACK));

    private CccdRetentionPolicy() {
    }

    public static boolean isIdCardAngle(AngleCode angle) {
        return angle != null && ID_CARD_ANGLES.contains(angle);
    }

    /**
     * @param status                  booking status
     * @param checkOutAt              creation time of the latest CHECK_OUT session, null if the vehicle is not returned
     * @param hold                    admin "Giữ hồ sơ CCCD"
     * @param remainingIdCardImages   ID card photos of the booking not purged yet
     */
    public static boolean isEligibleForPurge(BookingStatus status, LocalDateTime checkOutAt, boolean hold,
                                             long remainingIdCardImages, LocalDateTime now, Duration retention) {
        return status == BookingStatus.COMPLETED
                && checkOutAt != null
                && !hold
                && remainingIdCardImages > 0
                && !checkOutAt.plus(retention).isAfter(now);
    }

    /**
     * When the photos will be deleted automatically: check-out time + retention; null while the rental is ongoing,
     * while held, or once purged.
     */
    public static LocalDateTime scheduledPurgeAt(BookingStatus status, LocalDateTime checkOutAt, boolean hold,
                                                 LocalDateTime cccdPurgedAt, Duration retention) {
        if (status != BookingStatus.COMPLETED || checkOutAt == null || hold || cccdPurgedAt != null) {
            return null;
        }
        return checkOutAt.plus(retention);
    }
}
