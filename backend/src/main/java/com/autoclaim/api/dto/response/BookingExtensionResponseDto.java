package com.autoclaim.api.dto.response;

import com.autoclaim.api.entity.BookingExtension;
import lombok.Builder;

import java.time.LocalDateTime;
import java.util.UUID;

@Builder
public record BookingExtensionResponseDto(
        UUID extensionId,
        UUID bookingId,
        LocalDateTime previousExpectedReturnAt,
        LocalDateTime newExpectedReturnAt,
        String reason,
        UUID extendedById,
        String extendedByName,
        LocalDateTime createdAt
) {
    public static BookingExtensionResponseDto fromEntity(BookingExtension ext) {
        return BookingExtensionResponseDto.builder()
                .extensionId(ext.getExtensionId())
                .bookingId(ext.getBooking().getBookingId())
                .previousExpectedReturnAt(ext.getPreviousExpectedReturnAt())
                .newExpectedReturnAt(ext.getNewExpectedReturnAt())
                .reason(ext.getReason())
                .extendedById(ext.getExtendedBy() != null ? ext.getExtendedBy().getUserId() : null)
                .extendedByName(ext.getExtendedBy() != null ? ext.getExtendedBy().getName() : null)
                .createdAt(ext.getCreatedAt())
                .build();
    }
}
