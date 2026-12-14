package com.autoclaim.api.exception;

import java.util.Locale;

/**
 * User-facing message for a database constraint violation. Looks for the constraint/index name anywhere
 * in the cause chain; never returns the SQL or the driver message itself.
 */
public final class DataIntegrityMessages {

    public static final String EMAIL_IN_USE = "Email đã được dùng bởi một tài khoản đang hoạt động.";
    public static final String PLATE_EXISTS = "Biển số đã tồn tại.";
    public static final String GENERIC = "Dữ liệu không hợp lệ hoặc bị trùng, vui lòng kiểm tra lại.";

    static final String EMAIL_INDEX = "uq_users_email_active";
    static final String PLATE_INDEX = "uq_vehicles_license_plate_active";

    private static final int MAX_DEPTH = 10;

    private DataIntegrityMessages() {
    }

    public static String resolve(Throwable ex) {
        Throwable current = ex;
        for (int depth = 0; current != null && depth < MAX_DEPTH; depth++) {
            String text = current.getMessage();
            if (text != null) {
                String lower = text.toLowerCase(Locale.ROOT);
                if (lower.contains(EMAIL_INDEX)) {
                    return EMAIL_IN_USE;
                }
                if (lower.contains(PLATE_INDEX)) {
                    return PLATE_EXISTS;
                }
            }
            if (current.getCause() == current) {
                break;
            }
            current = current.getCause();
        }
        return GENERIC;
    }
}
