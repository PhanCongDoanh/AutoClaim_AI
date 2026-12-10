-- ====================================================================
-- V11: Thời hạn lưu trữ ảnh CCCD (tự động xoá sau khi trả xe) + giữ hồ sơ
-- ====================================================================

-- Giữ hồ sơ CCCD (Admin) và mốc đã xoá CCCD của lượt thuê
ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS cccd_hold BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS cccd_hold_reason VARCHAR(255),
    ADD COLUMN IF NOT EXISTS cccd_hold_by UUID,
    ADD COLUMN IF NOT EXISTS cccd_hold_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cccd_purged_at TIMESTAMP;

ALTER TABLE bookings
    ADD CONSTRAINT fk_booking_cccd_hold_by FOREIGN KEY (cccd_hold_by) REFERENCES users(user_id);

-- Ảnh đã xoá khỏi bucket: image_url = NULL, purged_at = thời điểm xoá (dòng và angle_code được giữ làm dấu vết)
ALTER TABLE inspection_images
    ADD COLUMN IF NOT EXISTS purged_at TIMESTAMP;

-- image_url đã cho phép NULL từ V4; đảm bảo lại cho chắc chắn
ALTER TABLE inspection_images ALTER COLUMN image_url DROP NOT NULL;

-- CronJob chỉ tìm ảnh CCCD chưa xoá
CREATE INDEX IF NOT EXISTS idx_inspection_images_cccd_not_purged
    ON inspection_images (session_id)
    WHERE angle_code IN ('CCCD_FRONT', 'CCCD_BACK') AND purged_at IS NULL;
