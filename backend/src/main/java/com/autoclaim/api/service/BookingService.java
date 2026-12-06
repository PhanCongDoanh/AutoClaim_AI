package com.autoclaim.api.service;

import com.autoclaim.api.dto.request.ExtendBookingRequest;
import com.autoclaim.api.dto.response.BookingExtensionResponseDto;
import com.autoclaim.api.entity.Booking;
import com.autoclaim.api.entity.BookingExtension;
import com.autoclaim.api.entity.User;
import com.autoclaim.api.entity.enums.BookingStatus;
import com.autoclaim.api.exception.BadRequestException;
import com.autoclaim.api.exception.ResourceNotFoundException;
import com.autoclaim.api.repository.BookingExtensionRepository;
import com.autoclaim.api.repository.BookingRepository;
import com.autoclaim.api.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingService {

    private final BookingRepository bookingRepository;
    private final BookingExtensionRepository bookingExtensionRepository;
    private final UserRepository userRepository;

    @Transactional
    public BookingExtensionResponseDto extendBooking(UUID bookingId, ExtendBookingRequest request) {
        Booking booking = bookingRepository.findByIdForUpdate(bookingId)
                .orElseThrow(() -> new ResourceNotFoundException("Booking", bookingId));

        if (booking.getStatus() != BookingStatus.ACTIVE) {
            throw new BadRequestException("Lượt thuê này không ở trạng thái ACTIVE nên không thể gia hạn.");
        }

        LocalDateTime newExpectedReturnAt = request.newExpectedReturnAt();
        if (newExpectedReturnAt == null) {
            throw new BadRequestException("Vui lòng chọn thời gian gia hạn trả xe.");
        }

        LocalDateTime oldExpectedReturnAt = booking.getExpectedReturnAt();
        if (oldExpectedReturnAt != null && !newExpectedReturnAt.isAfter(oldExpectedReturnAt)) {
            throw new BadRequestException("Thời gian gia hạn mới phải sau thời hạn trả hiện tại (%s)."
                    .formatted(oldExpectedReturnAt));
        }

        if (!newExpectedReturnAt.isAfter(LocalDateTime.now())) {
            throw new BadRequestException("Thời gian gia hạn phải ở tương lai.");
        }

        User currentUser = resolveCurrentUser();

        BookingExtension extension = BookingExtension.builder()
                .booking(booking)
                .previousExpectedReturnAt(oldExpectedReturnAt != null ? oldExpectedReturnAt : LocalDateTime.now())
                .newExpectedReturnAt(newExpectedReturnAt)
                .reason(StringUtils.hasText(request.reason()) ? request.reason().trim() : null)
                .extendedBy(currentUser)
                .build();

        BookingExtension saved = bookingExtensionRepository.saveAndFlush(extension);

        booking.setExpectedReturnAt(newExpectedReturnAt);
        bookingRepository.saveAndFlush(booking);

        log.info("Booking {} extended to {} by user {}", bookingId, newExpectedReturnAt, currentUser.getEmail());
        return BookingExtensionResponseDto.fromEntity(saved);
    }

    public List<BookingExtensionResponseDto> getBookingExtensions(UUID bookingId) {
        if (!bookingRepository.existsById(bookingId)) {
            throw new ResourceNotFoundException("Booking", bookingId);
        }
        return bookingExtensionRepository.findByBooking_BookingIdOrderByCreatedAtDesc(bookingId)
                .stream()
                .map(BookingExtensionResponseDto::fromEntity)
                .toList();
    }

    private User resolveCurrentUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.isAuthenticated()
                && StringUtils.hasText(authentication.getName())
                && !"anonymousUser".equals(authentication.getName())) {
            var userOpt = userRepository.findByEmailAndIsDeletedFalse(authentication.getName());
            if (userOpt.isPresent()) {
                return userOpt.get();
            }
        }
        return userRepository.findByIsDeletedFalse().stream().findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("User", "active"));
    }
}
