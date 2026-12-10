package com.autoclaim.api.service.retention;

import com.autoclaim.api.entity.enums.AngleCode;
import com.autoclaim.api.entity.enums.BookingStatus;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CccdRetentionPolicyTest {

    private static final Duration RETENTION = Duration.ofDays(12);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 20, 3, 0);
    private static final LocalDateTime EXPIRED_CHECK_OUT = NOW.minusDays(13);

    @Test
    void eligibleWhenReturnedPastRetentionNotHeldWithPhotosLeft() {
        assertTrue(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, EXPIRED_CHECK_OUT, false, 2, NOW, RETENTION));
    }

    @Test
    void eligibleExactlyAtRetentionBoundary() {
        assertTrue(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, NOW.minus(RETENTION), false, 2, NOW, RETENTION));
    }

    @Test
    void notEligibleWhenHeld() {
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, EXPIRED_CHECK_OUT, true, 2, NOW, RETENTION));
    }

    @Test
    void notEligibleWhileRentalOngoing() {
        // Active booking: never purged, with or without a check-out session (AI review still in progress)
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.ACTIVE, null, false, 2, NOW, RETENTION));
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.ACTIVE, EXPIRED_CHECK_OUT, false, 2, NOW, RETENTION));
        // Completed without a check-out session (bad data): no return time, so never purged
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, null, false, 2, NOW, RETENTION));
    }

    @Test
    void notEligibleBeforeRetentionIsOver() {
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, NOW.minus(RETENTION).plusSeconds(1), false, 2, NOW, RETENTION));
    }

    @Test
    void notEligibleWhenAlreadyPurged() {
        assertFalse(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, EXPIRED_CHECK_OUT, false, 0, NOW, RETENTION));
    }

    @Test
    void stillEligibleWhenOnlyOnePhotoLeftAfterAPartialFailure() {
        assertTrue(CccdRetentionPolicy.isEligibleForPurge(
                BookingStatus.COMPLETED, EXPIRED_CHECK_OUT, false, 1, NOW, RETENTION));
    }

    @Test
    void scheduledPurgeAtIsCheckOutPlusRetention() {
        LocalDateTime checkOut = LocalDateTime.of(2026, 12, 1, 10, 30);
        assertEquals(LocalDateTime.of(2026, 12, 13, 10, 30),
                CccdRetentionPolicy.scheduledPurgeAt(BookingStatus.COMPLETED, checkOut, false, null, RETENTION));
    }

    @Test
    void noScheduledPurgeWhenHeldOngoingOrPurged() {
        LocalDateTime checkOut = LocalDateTime.of(2026, 12, 1, 10, 30);
        assertNull(CccdRetentionPolicy.scheduledPurgeAt(BookingStatus.COMPLETED, checkOut, true, null, RETENTION));
        assertNull(CccdRetentionPolicy.scheduledPurgeAt(BookingStatus.ACTIVE, null, false, null, RETENTION));
        assertNull(CccdRetentionPolicy.scheduledPurgeAt(BookingStatus.COMPLETED, checkOut, false, NOW, RETENTION));
    }

    @Test
    void onlyIdCardAnglesArePurged() {
        assertTrue(CccdRetentionPolicy.isIdCardAngle(AngleCode.CCCD_FRONT));
        assertTrue(CccdRetentionPolicy.isIdCardAngle(AngleCode.CCCD_BACK));
        assertFalse(CccdRetentionPolicy.isIdCardAngle(AngleCode.ANGLE_1));
        assertFalse(CccdRetentionPolicy.isIdCardAngle(null));
    }
}
