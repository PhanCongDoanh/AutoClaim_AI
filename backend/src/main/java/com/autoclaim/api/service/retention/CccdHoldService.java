package com.autoclaim.api.service.retention;

import com.autoclaim.api.config.CccdRetentionProperties;
import com.autoclaim.api.dto.response.CccdStatusDto;
import com.autoclaim.api.entity.Booking;
import com.autoclaim.api.entity.InspectionSession;
import com.autoclaim.api.entity.User;
import com.autoclaim.api.entity.enums.SessionType;
import com.autoclaim.api.exception.BadRequestException;
import com.autoclaim.api.exception.ConflictException;
import com.autoclaim.api.exception.ResourceNotFoundException;
import com.autoclaim.api.exception.UnauthorizedException;
import com.autoclaim.api.repository.BookingRepository;
import com.autoclaim.api.repository.InspectionSessionRepository;
import com.autoclaim.api.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.UUID;

/** Admin "Giữ hồ sơ CCCD": keeps a booking's ID card photos past retention (dispute, traffic fine in progress…). */
@Slf4j
@Service
@RequiredArgsConstructor
public class CccdHoldService {

    private static final int MAX_REASON_LENGTH = 255;

    private final BookingRepository bookingRepository;
    private final InspectionSessionRepository inspectionSessionRepository;
    private final UserRepository userRepository;
    private final CccdRetentionProperties properties;

    /** Puts the booking on hold; holding again replaces the reason, holder and time. */
    @Transactional(rollbackFor = Exception.class)
    public CccdStatusDto hold(UUID bookingId, String reason) {
        String trimmed = reason != null ? reason.trim() : "";
        if (!StringUtils.hasText(trimmed)) {
            throw new BadRequestException("Vui lòng nhập lý do giữ hồ sơ CCCD.");
        }
        if (trimmed.length() > MAX_REASON_LENGTH) {
            throw new BadRequestException("Lý do giữ hồ sơ CCCD tối đa 255 ký tự.");
        }

        Booking booking = lockBooking(bookingId);
        if (booking.getCccdPurgedAt() != null) {
            throw new ConflictException("Ảnh CCCD của lượt thuê này đã được xoá, không thể giữ.");
        }
        User admin = currentUser();
        booking.setCccdHold(true);
        booking.setCccdHoldReason(trimmed);
        booking.setCccdHoldBy(admin);
        booking.setCccdHoldAt(LocalDateTime.now());
        bookingRepository.save(booking);
        log.info("CCCD hold set on booking {} by user {}", bookingId, admin.getUserId());
        return toStatus(booking);
    }

    /** Releases the hold (no-op if not held); the booking is purged on the next run if already expired. */
    @Transactional(rollbackFor = Exception.class)
    public CccdStatusDto release(UUID bookingId) {
        Booking booking = lockBooking(bookingId);
        if (booking.isCccdHold()) {
            booking.setCccdHold(false);
            booking.setCccdHoldReason(null);
            booking.setCccdHoldBy(null);
            booking.setCccdHoldAt(null);
            bookingRepository.save(booking);
            log.info("CCCD hold released on booking {} by user {}", bookingId, currentUser().getUserId());
        }
        return toStatus(booking);
    }

    private Booking lockBooking(UUID bookingId) {
        return bookingRepository.findByIdForUpdate(bookingId)
                .orElseThrow(() -> new ResourceNotFoundException("Booking", bookingId));
    }

    private CccdStatusDto toStatus(Booking booking) {
        LocalDateTime checkOutAt = inspectionSessionRepository
                .findFirstByBooking_BookingIdAndSessionTypeOrderByCreatedAtDesc(booking.getBookingId(),
                        SessionType.CHECK_OUT)
                .map(InspectionSession::getCreatedAt)
                .orElse(null);
        return new CccdStatusDto(
                booking.getBookingId(),
                booking.getCccdPurgedAt(),
                booking.isCccdHold(),
                booking.getCccdHoldReason(),
                booking.getCccdHoldBy() != null ? booking.getCccdHoldBy().getName() : null,
                booking.getCccdHoldAt(),
                CccdRetentionPolicy.scheduledPurgeAt(booking.getStatus(), checkOutAt, booking.isCccdHold(),
                        booking.getCccdPurgedAt(), properties.retention()));
    }

    /** The logged-in admin; the endpoints require the ADMIN role, so a token is always present. */
    private User currentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !StringUtils.hasText(authentication.getName())) {
            throw new UnauthorizedException("Vui lòng đăng nhập lại.");
        }
        return userRepository.findByEmailAndIsDeletedFalse(authentication.getName())
                .orElseThrow(() -> new UnauthorizedException("Vui lòng đăng nhập lại."));
    }
}
