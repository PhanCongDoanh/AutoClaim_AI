package com.autoclaim.api.controller.admin;

import com.autoclaim.api.dto.request.CccdHoldRequest;
import com.autoclaim.api.dto.response.CccdPurgeResultDto;
import com.autoclaim.api.dto.response.CccdStatusDto;
import com.autoclaim.api.service.retention.CccdHoldService;
import com.autoclaim.api.service.retention.CccdPurgeTrigger;
import com.autoclaim.api.service.retention.CccdRetentionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** ID card (CCCD) retention: manual purge and per-booking hold. ADMIN role required (see SecurityConfig). */
@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
@Tag(name = "Admin – CCCD retention", description = "Deletion of renters' ID card photos after the retention period")
public class AdminCccdController {

    private final CccdRetentionService retentionService;
    private final CccdHoldService holdService;

    @Operation(
            summary = "Purge expired ID card photos now",
            description = "Runs the retention job immediately (same as the daily cron) and returns "
                    + "{ checked, purgedBookings, purgedImages, failed }. 409 if a run is already in progress."
    )
    @PostMapping("/cccd-retention/run")
    public ResponseEntity<CccdPurgeResultDto> runPurge() {
        return ResponseEntity.ok(retentionService.purgeExpired(CccdPurgeTrigger.MANUAL));
    }

    @Operation(
            summary = "Hold a booking's ID card photos",
            description = "Keeps the photos past the retention period; reason required (≤ 255). "
                    + "409 if the photos were already deleted."
    )
    @PostMapping("/bookings/{bookingId}/cccd-hold")
    public ResponseEntity<CccdStatusDto> hold(@PathVariable UUID bookingId,
                                              @Valid @RequestBody CccdHoldRequest request) {
        return ResponseEntity.ok(holdService.hold(bookingId, request.reason()));
    }

    @Operation(summary = "Release the hold", description = "The booking is purged on the next run if already expired.")
    @DeleteMapping("/bookings/{bookingId}/cccd-hold")
    public ResponseEntity<CccdStatusDto> release(@PathVariable UUID bookingId) {
        return ResponseEntity.ok(holdService.release(bookingId));
    }
}
