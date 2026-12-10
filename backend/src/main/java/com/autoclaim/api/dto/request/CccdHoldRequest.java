package com.autoclaim.api.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@Schema(description = "Reason for keeping a booking's ID card photos past the retention period")
public record CccdHoldRequest(
        @Schema(description = "Why the file is kept", example = "Đang xử lý phạt nguội")
        @NotBlank(message = "Vui lòng nhập lý do giữ hồ sơ CCCD.")
        @Size(max = 255, message = "Lý do tối đa 255 ký tự.")
        String reason
) {
}
