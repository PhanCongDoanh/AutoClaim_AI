package com.autoclaim.api.dto.response;

import java.util.List;

public record StaffEmailPolicyResponseDto(List<String> allowedDomains) {
}
