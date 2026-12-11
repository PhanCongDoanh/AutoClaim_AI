package com.autoclaim.api.service.validation;

import com.autoclaim.api.dto.response.SlotValidationResponseDto;
import com.autoclaim.api.entity.enums.SlotSeverity;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class SlotSeverityPolicyTest {

    @Test
    void validIsPass() {
        assertThat(SlotSeverityPolicy.classify(true, null)).isEqualTo(SlotSeverity.PASS);
    }

    @ParameterizedTest
    @ValueSource(strings = {"INVALID_IMAGE", "LOW_RESOLUTION", "DUPLICATE_IMAGE", "DUPLICATE_CCCD_IMAGE",
            "REUSED_REFERENCE_IMAGE", "VEHICLE_NOT_DETECTED", "MISSING_BOOKING_ID", "SOMETHING_NEW"})
    void blockCodes(String code) {
        assertThat(SlotSeverityPolicy.classify(false, code)).isEqualTo(SlotSeverity.BLOCK);
    }

    @ParameterizedTest
    @ValueSource(strings = {"VIEWPOINT_UNCERTAIN", "WRONG_VIEWPOINT", "EXCESSIVE_DEVIATION", "ALIGNMENT_FAILED",
            "ALIGNMENT_UNRELIABLE", "IMAGE_TOO_BLURRY", "IMAGE_TOO_DARK", "IMAGE_TOO_BRIGHT",
            "REFERENCE_IMAGE_MISSING", "MISSING_REFERENCE_IMAGE", "AI_SERVICE_UNAVAILABLE", "AI_VALIDATION_ERROR"})
    void warnCodes(String code) {
        assertThat(SlotSeverityPolicy.classify(false, code)).isEqualTo(SlotSeverity.WARN);
    }

    @Test
    void invalidWithoutCodeIsBlock() {
        assertThat(SlotSeverityPolicy.classify(false, null)).isEqualTo(SlotSeverity.BLOCK);
    }

    @Test
    void resolveKeepsConsistentAiSeverity() {
        SlotValidationResponseDto res = SlotValidationResponseDto.builder()
                .valid(false).errorCode("WRONG_VIEWPOINT").severity(SlotSeverity.WARN).build();
        assertThat(SlotSeverityPolicy.resolve(res)).isEqualTo(SlotSeverity.WARN);
    }

    @Test
    void resolveDerivesWhenAiSentNoSeverity() {
        SlotValidationResponseDto res = SlotValidationResponseDto.builder()
                .valid(false).errorCode("VEHICLE_NOT_DETECTED").build();
        assertThat(SlotSeverityPolicy.resolve(res)).isEqualTo(SlotSeverity.BLOCK);
    }

    @Test
    void invalidResultIsNeverPass() {
        SlotValidationResponseDto res = SlotValidationResponseDto.builder()
                .valid(false).errorCode("LOW_RESOLUTION").severity(SlotSeverity.PASS).build();
        assertThat(SlotSeverityPolicy.resolve(res)).isEqualTo(SlotSeverity.BLOCK);
    }

    @Test
    void nullResultIsWarn() {
        assertThat(SlotSeverityPolicy.resolve(null)).isEqualTo(SlotSeverity.WARN);
    }
}
