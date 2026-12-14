package com.autoclaim.api.service.admin;

import com.autoclaim.api.exception.BadRequestException;
import org.springframework.util.StringUtils;

/** Checks of the vehicle form fields (create / edit), Vietnamese 400 messages. */
final class VehicleInputs {

    static final int MODEL_MAX_LENGTH = 100;
    static final int MIN_SEATS = 2;
    static final int MAX_SEATS = 16;
    static final int DEFAULT_SEATS = 5;

    static final String MODEL_REQUIRED = "Vui lòng nhập tên xe.";
    static final String MODEL_TOO_LONG = "Tên xe tối đa " + MODEL_MAX_LENGTH + " ký tự.";
    static final String PLATE_REQUIRED = "Vui lòng nhập biển số.";
    static final String SEATS_OUT_OF_RANGE = "Số chỗ ngồi phải từ " + MIN_SEATS + " đến " + MAX_SEATS + ".";

    private VehicleInputs() {
    }

    /** Trimmed model name (1–100 characters). */
    static String model(String raw) {
        if (!StringUtils.hasText(raw)) {
            throw new BadRequestException(MODEL_REQUIRED);
        }
        String model = raw.trim();
        if (model.length() > MODEL_MAX_LENGTH) {
            throw new BadRequestException(MODEL_TOO_LONG);
        }
        return model;
    }

    static void requirePlate(String raw) {
        if (!StringUtils.hasText(raw)) {
            throw new BadRequestException(PLATE_REQUIRED);
        }
    }

    /**
     * @param fallback value used when {@code seats} is null: 5 on create, the current value on edit
     * @return seats within 2–16; an out-of-range value is rejected, never silently ignored
     */
    static int seats(Integer seats, int fallback) {
        if (seats == null) {
            return fallback;
        }
        if (seats < MIN_SEATS || seats > MAX_SEATS) {
            throw new BadRequestException(SEATS_OUT_OF_RANGE);
        }
        return seats;
    }
}
