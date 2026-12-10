package com.autoclaim.api.validation;

import com.autoclaim.api.exception.BadRequestException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

/**
 * Enforces allowed email domains when an Admin creates (or changes) a staff account.
 * Does not affect login or pre-existing accounts.
 */
@Component
public class StaffEmailDomainPolicy {

    private final List<String> allowedDomains;

    public StaffEmailDomainPolicy(
            @Value("${app.staff.allowed-email-domains:autoclaim.vn}") String rawAllowedDomains) {
        this.allowedDomains = parseDomains(rawAllowedDomains);
    }

    public List<String> getAllowedDomains() {
        return allowedDomains;
    }

    /**
     * Normalizes (trim + lowercase) and checks that the part after the single '@' matches
     * one of the configured domains exactly (no subdomains, no suffix spoofing).
     *
     * @return the normalized email address
     * @throws BadRequestException if the email does not belong to an allowed domain
     */
    public String validateAndNormalize(String rawEmail) {
        String normalized = normalize(rawEmail);
        if (!isAllowed(normalized)) {
            throw new BadRequestException(buildErrorMessage());
        }
        return normalized;
    }

    public boolean isAllowed(String rawEmail) {
        String normalized = normalize(rawEmail);
        if (normalized.isEmpty()) {
            return false;
        }
        for (int i = 0; i < normalized.length(); i++) {
            if (Character.isWhitespace(normalized.charAt(i))) {
                return false;
            }
        }
        int atIndex = normalized.indexOf('@');
        if (atIndex <= 0 || atIndex != normalized.lastIndexOf('@')) {
            return false;
        }
        String domain = normalized.substring(atIndex + 1);
        if (domain.isEmpty()) {
            return false;
        }
        return allowedDomains.contains(domain);
    }

    public String buildErrorMessage() {
        String domains = allowedDomains.stream()
                .map(domain -> "@" + domain)
                .collect(Collectors.joining(", "));
        return "Email phải thuộc tên miền " + domains;
    }

    private static String normalize(String rawEmail) {
        return rawEmail == null ? "" : rawEmail.trim().toLowerCase(Locale.ROOT);
    }

    private static List<String> parseDomains(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        return Arrays.stream(raw.split(","))
                .map(part -> part.trim().toLowerCase(Locale.ROOT))
                .map(part -> part.startsWith("@") ? part.substring(1) : part)
                .filter(part -> !part.isEmpty())
                .distinct()
                .toList();
    }
}
