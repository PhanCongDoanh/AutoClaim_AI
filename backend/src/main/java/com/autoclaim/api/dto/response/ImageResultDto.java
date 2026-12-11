package com.autoclaim.api.dto.response;

import com.autoclaim.api.entity.enums.AngleCode;
import lombok.Builder;

import java.util.List;
import java.util.UUID;

@Builder
public record ImageResultDto(
        UUID imageId,
        String imageUrl,
        UUID checkInImageId,
        String checkInImageUrl,
        AngleCode angleCode,
        List<DamageDto> damages,
        /** AI warning on this (check-out) photo that was kept anyway; null when it passed. */
        ImageWarningDto warning,
        /** Same for the check-in photo of this angle. */
        ImageWarningDto checkInWarning
) {
}
