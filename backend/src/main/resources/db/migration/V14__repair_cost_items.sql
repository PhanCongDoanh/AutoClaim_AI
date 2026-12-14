-- V14: repair costs per vehicle part (annex of the damage report) + the moment a rental was completed.
--
-- 1. bookings.completed_at: set when the booking becomes COMPLETED (Booking.markCompleted). The report's
--    "Ngày lập" uses it, so it no longer changes with the download date. Existing COMPLETED bookings get the
--    created_at of their latest CHECK_OUT session (the return day; the exact click time was never stored).
ALTER TABLE bookings ADD COLUMN completed_at TIMESTAMP;

UPDATE bookings b
SET completed_at = latest.created_at
FROM (SELECT DISTINCT ON (s.booking_id) s.booking_id, s.created_at
      FROM inspection_sessions s
      WHERE s.session_type = 'CHECK_OUT'
      ORDER BY s.booking_id, s.created_at DESC) latest
WHERE latest.booking_id = b.booking_id
  AND b.status = 'COMPLETED'
  AND b.completed_at IS NULL;

-- 2. Repair cost of one part of one returned rental, entered by an admin from the repair invoice.
--    part_name = the part as shown in the report (DamageParts.displayPartName), e.g. "Kính cửa sau phải".
CREATE TABLE repair_cost_items (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_id  UUID         NOT NULL REFERENCES bookings (booking_id) ON DELETE CASCADE,
    part_name   VARCHAR(100) NOT NULL,
    amount_vnd  BIGINT       NOT NULL CHECK (amount_vnd BETWEEN 0 AND 1000000000),
    note        VARCHAR(255),
    updated_by  UUID REFERENCES users (user_id),
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_repair_cost_items_booking_part UNIQUE (booking_id, part_name)
);
