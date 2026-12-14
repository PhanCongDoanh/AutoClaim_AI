package com.autoclaim.api.validation;

import com.autoclaim.api.exception.BadRequestException;
import org.springframework.util.StringUtils;

import java.util.regex.Pattern;

/** Staff phone numbers, same rule as {@code PHONE_PATTERN} in the staff form: 10 digits starting with 0. */
public final class PhoneNumber {

    public static final String INVALID_MESSAGE = "Số điện thoại không hợp lệ (vd 0901234567).";

    private static final Pattern VALID = Pattern.compile("^0\\d{9}$");
    private static final Pattern SEPARATORS = Pattern.compile("[\\s.\\-]");

    private PhoneNumber() {
    }

    /**
     * Strips spaces, "." and "-", turns a leading +84 into 0, then checks {@code ^0\d{9}$}.
     *
     * @return the normalized number, or null when blank (the phone is optional)
     */
    public static String normalizeOptional(String raw) {
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        String phone = SEPARATORS.matcher(raw).replaceAll("");
        if (phone.startsWith("+84")) {
            phone = "0" + phone.substring(3);
        }
        if (!VALID.matcher(phone).matches()) {
            throw new BadRequestException(INVALID_MESSAGE);
        }
        return phone;
    }
}
