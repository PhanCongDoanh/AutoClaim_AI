package com.autoclaim.api.dto.request;

import jakarta.validation.constraints.NotNull;

import java.time.LocalDateTime;

public record ExtendBookingRequest(
        @NotNull(message = "Thời gian gia hạn trả xe không được để trống")
        LocalDateTime newExpectedReturnAt,

        String reason
) {}
