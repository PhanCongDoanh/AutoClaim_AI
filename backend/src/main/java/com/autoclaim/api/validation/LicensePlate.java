package com.autoclaim.api.validation;

import com.autoclaim.api.exception.BadRequestException;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Vietnamese car plates: 2 digits (province) + 1–2 letters (series) + "-" + 4 digits or 3.2 digits,
 * e.g. {@code 30A-1234}, {@code 92A-112.34}, {@code 51LD-123.45}. Motorbike series with a digit (29E1) are rejected.
 * <p>
 * Any spelling is accepted on input (case, "-", ".", spaces) and stored in the canonical form; the same rule runs in
 * V13 (existing data) and in {@code frontend/src/pages/admin/vehicles/licensePlate.ts}.
 */
public final class LicensePlate {

    public static final String INVALID_MESSAGE = "Biển số không đúng định dạng (vd 43A-123.45).";

    /** Input without spaces / "." / "-": series group, then the 4–5 digit number. */
    private static final Pattern COMPACT = Pattern.compile("^(\\d{2}[A-Z]{1,2})(\\d{4,5})$");
    private static final Pattern SEPARATORS = Pattern.compile("[\\s.\\-]");
    private static final Pattern NOT_ALNUM = Pattern.compile("[^A-Z0-9]");

    private LicensePlate() {
    }

    /** Canonical plate ("92a 11234" → "92A-112.34"), or null when it is not a valid car plate. */
    public static String normalizeOrNull(String raw) {
        if (raw == null) {
            return null;
        }
        String compact = SEPARATORS.matcher(raw.toUpperCase(Locale.ROOT)).replaceAll("");
        Matcher m = COMPACT.matcher(compact);
        if (!m.matches()) {
            return null;
        }
        String number = m.group(2);
        String formatted = number.length() == 5 ? number.substring(0, 3) + "." + number.substring(3) : number;
        return m.group(1) + "-" + formatted;
    }

    /** Canonical plate; 400 with a Vietnamese message when the input is not a valid car plate. */
    public static String normalize(String raw) {
        String canonical = normalizeOrNull(raw);
        if (canonical == null) {
            throw new BadRequestException(INVALID_MESSAGE);
        }
        return canonical;
    }

    /** Letters and digits only, upper case ("92a 112.34" → "92A11234"): for search, never for storage. */
    public static String searchKey(String raw) {
        return raw == null ? "" : NOT_ALNUM.matcher(raw.toUpperCase(Locale.ROOT)).replaceAll("");
    }
}
