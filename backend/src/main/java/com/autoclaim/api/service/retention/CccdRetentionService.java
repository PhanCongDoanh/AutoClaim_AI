package com.autoclaim.api.service.retention;

import com.autoclaim.api.config.CccdRetentionProperties;
import com.autoclaim.api.dto.response.CccdPurgeResultDto;
import com.autoclaim.api.entity.Booking;
import com.autoclaim.api.entity.InspectionImage;
import com.autoclaim.api.entity.InspectionSession;
import com.autoclaim.api.entity.enums.SessionType;
import com.autoclaim.api.exception.ConflictException;
import com.autoclaim.api.repository.BookingRepository;
import com.autoclaim.api.repository.InspectionImageRepository;
import com.autoclaim.api.repository.InspectionSessionRepository;
import com.autoclaim.api.service.S3StorageService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Deletes renters' ID card (CCCD) photos once the retention period after the vehicle return is over.
 *
 * <p>Each booking is processed in its own transaction with the booking row locked, and re-checked against
 * {@link CccdRetentionPolicy} first (an admin may have put it on hold in the meantime). A photo is marked purged
 * ({@code image_url = NULL}, {@code purged_at = now}; row and {@code angle_code} kept as a trace) only once the object
 * is verified gone from the bucket; on any storage error it is left as is and retried on the next run, so running the
 * job again is always safe. Logs never contain URLs or renter names.
 */
@Slf4j
@Service
public class CccdRetentionService {

    private final BookingRepository bookingRepository;
    private final InspectionImageRepository inspectionImageRepository;
    private final InspectionSessionRepository inspectionSessionRepository;
    private final S3StorageService s3StorageService;
    private final CccdRetentionProperties properties;
    private final TransactionTemplate transactionTemplate;

    /** One run at a time (e.g. the startup run and an admin click at the same moment). */
    private final ReentrantLock runLock = new ReentrantLock();

    public CccdRetentionService(BookingRepository bookingRepository,
                                InspectionImageRepository inspectionImageRepository,
                                InspectionSessionRepository inspectionSessionRepository,
                                S3StorageService s3StorageService,
                                CccdRetentionProperties properties,
                                PlatformTransactionManager transactionManager) {
        this.bookingRepository = bookingRepository;
        this.inspectionImageRepository = inspectionImageRepository;
        this.inspectionSessionRepository = inspectionSessionRepository;
        this.s3StorageService = s3StorageService;
        this.properties = properties;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
    }

    /**
     * Purges every expired booking. If another run is in progress: MANUAL gets a 409, SCHEDULED / STARTUP are skipped
     * (the running one does the same work).
     */
    public CccdPurgeResultDto purgeExpired(CccdPurgeTrigger trigger) {
        if (!runLock.tryLock()) {
            if (trigger == CccdPurgeTrigger.MANUAL) {
                throw new ConflictException("Đang có một lượt dọn dữ liệu CCCD chạy, vui lòng thử lại sau ít phút.");
            }
            log.info("CCCD retention [{}]: another run is in progress, skipped", trigger);
            return new CccdPurgeResultDto(0, 0, 0, 0);
        }
        try {
            return doPurge(trigger);
        } finally {
            runLock.unlock();
        }
    }

    private CccdPurgeResultDto doPurge(CccdPurgeTrigger trigger) {
        LocalDateTime now = LocalDateTime.now();
        List<UUID> candidates = bookingRepository.findCccdPurgeCandidates(
                now.minus(properties.retention()), CccdRetentionPolicy.ID_CARD_ANGLES);
        log.info("CCCD retention [{}]: {} booking(s) past retention {}", trigger, candidates.size(),
                properties.retention());

        int purgedBookings = 0;
        int purgedImages = 0;
        int failed = 0;
        for (UUID bookingId : candidates) {
            try {
                BookingOutcome outcome = transactionTemplate.execute(status -> purgeBooking(bookingId, trigger));
                if (outcome == null) {
                    continue;
                }
                purgedImages += outcome.purgedImages();
                if (outcome.bookingPurged()) {
                    purgedBookings++;
                }
                if (outcome.failedImages() > 0) {
                    failed++;
                }
            } catch (RuntimeException ex) {
                failed++;
                log.warn("CCCD retention [{}]: booking {} failed, retried on the next run: {}", trigger, bookingId,
                        ex.getMessage());
            }
        }

        log.info("CCCD retention [{}]: done, checked={} purgedBookings={} purgedImages={} failed={}", trigger,
                candidates.size(), purgedBookings, purgedImages, failed);
        return new CccdPurgeResultDto(candidates.size(), purgedBookings, purgedImages, failed);
    }

    /** Runs inside its own transaction. Returns null when the booking is no longer eligible. */
    private BookingOutcome purgeBooking(UUID bookingId, CccdPurgeTrigger trigger) {
        Booking booking = bookingRepository.findByIdForUpdate(bookingId).orElse(null);
        if (booking == null) {
            return null;
        }
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime checkOutAt = inspectionSessionRepository
                .findFirstByBooking_BookingIdAndSessionTypeOrderByCreatedAtDesc(bookingId, SessionType.CHECK_OUT)
                .map(InspectionSession::getCreatedAt)
                .orElse(null);
        List<InspectionImage> images = inspectionImageRepository.findNotPurgedByBookingAndAngles(
                bookingId, CccdRetentionPolicy.ID_CARD_ANGLES);

        if (!CccdRetentionPolicy.isEligibleForPurge(booking.getStatus(), checkOutAt, booking.isCccdHold(),
                images.size(), now, properties.retention())) {
            log.info("CCCD retention [{}]: booking {} no longer eligible (held or changed), skipped", trigger,
                    bookingId);
            return null;
        }

        int purged = 0;
        int failedImages = 0;
        for (InspectionImage image : images) {
            boolean gone = !StringUtils.hasText(image.getImageUrl())
                    || s3StorageService.deleteAndVerify(image.getImageUrl(),
                            "booking " + bookingId + " image " + image.getImageId())
                    == S3StorageService.DeleteResult.DELETED;
            if (gone) {
                image.setImageUrl(null);
                image.setPurgedAt(now);
                purged++;
            } else {
                failedImages++;
            }
        }
        inspectionImageRepository.saveAll(images);

        boolean bookingPurged = failedImages == 0;
        if (bookingPurged) {
            booking.setCccdPurgedAt(now);
            bookingRepository.save(booking);
        }

        if (failedImages > 0) {
            log.warn("CCCD retention [{}]: booking {} purged {} image(s), {} failed (retried on the next run)",
                    trigger, bookingId, purged, failedImages);
        } else {
            log.info("CCCD retention [{}]: booking {} purged {} image(s)", trigger, bookingId, purged);
        }
        return new BookingOutcome(purged, failedImages, bookingPurged);
    }

    private record BookingOutcome(int purgedImages, int failedImages, boolean bookingPurged) {
    }
}
