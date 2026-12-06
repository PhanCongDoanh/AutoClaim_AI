-- ====================================================================
-- V10: Quản lý gia hạn hợp đồng thuê xe và lịch sử gia hạn
-- ====================================================================

CREATE TABLE booking_extensions (
    extension_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_id UUID NOT NULL,
    previous_expected_return_at TIMESTAMP NOT NULL,
    new_expected_return_at TIMESTAMP NOT NULL,
    reason TEXT,
    extended_by UUID NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_booking_extension_booking FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE,
    CONSTRAINT fk_booking_extension_user FOREIGN KEY (extended_by) REFERENCES users(user_id)
);

CREATE INDEX idx_booking_extensions_booking_id ON booking_extensions(booking_id);
