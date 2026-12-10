package com.autoclaim.api.dto.response;

/**
 * Result of one run of the CCCD retention job.
 *
 * @param checked        bookings selected as expired (status COMPLETED, returned more than the retention ago,
 *                       not held, with ID card photos left)
 * @param purgedBookings bookings whose ID card photos are now all deleted
 * @param purgedImages   photos deleted (and verified gone) in this run
 * @param failed         bookings with at least one photo that could not be deleted; retried on the next run
 */
public record CccdPurgeResultDto(int checked, int purgedBookings, int purgedImages, int failed) {
}
