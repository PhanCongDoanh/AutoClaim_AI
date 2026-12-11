package com.autoclaim.api.dto.response;

import com.autoclaim.api.entity.enums.SlotSeverity;
import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
/**
 * Pre-validation result of one photo slot. Read from the AI service in snake_case ({@link JsonAlias}) and
 * returned to the frontend in camelCase.
 */
public class SlotValidationResponseDto {
    private boolean valid;

    /** BLOCK / WARN / PASS; set by the AI service, completed by the backend ({@code SlotSeverityPolicy}). */
    private SlotSeverity severity;

    @JsonAlias("expected_angle")
    private String expectedAngle;

    @JsonAlias("detected_angle")
    private String detectedAngle;

    @JsonAlias("viewpoint_verified")
    private boolean viewpointVerified;

    @JsonAlias("viewpoint_score")
    private Double viewpointScore;

    @JsonAlias("viewpoint_score_type")
    private String viewpointScoreType;

    @JsonAlias("quality_passed")
    private boolean qualityPassed;

    @JsonAlias("quality_details")
    private Map<String, Object> qualityDetails;

    private boolean aligned;

    @JsonAlias("alignment_reliable")
    private boolean alignmentReliable;

    private Integer inliers;

    @JsonAlias("deviation_percent")
    private Double deviationPercent;

    @JsonAlias("comparable_coverage_percent")
    private Double comparableCoveragePercent;

    @JsonAlias("max_deviation_percent")
    private Double maxDeviationPercent;

    @JsonAlias("error_code")
    private String errorCode;

    private String message;

    @JsonAlias("image_hash")
    private String imageHash;
}
