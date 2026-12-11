-- ====================================================================
-- V12: Ảnh AI cảnh báo (WARN) nhưng nhân viên xác nhận giữ lại
--      + bỏ bộ ảnh gốc mẫu đã bị tự động gán cho mọi xe
-- ====================================================================

-- TRUE: AI cảnh báo ảnh này (is_valid = FALSE, error_code giữ nguyên) và nhân viên đã bấm "Giữ ảnh này".
-- FALSE với is_valid = FALSE: AI chỉ cảnh báo lúc kiểm tra lại khi gửi, nhân viên chưa xác nhận.
ALTER TABLE inspection_images
    ADD COLUMN staff_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

-- DatabaseSeeder từng gán cùng một bộ ảnh mẫu (của một chiếc Toyota) cho mọi xe thiếu ảnh gốc.
-- Ảnh gốc chỉ là hướng dẫn chụp, nên xoá các dòng trỏ tới bộ ảnh mẫu đó; xe không có ảnh gốc sẽ hiện sơ đồ góc.
-- Chỉ xoá dòng trong DB, file trên S3 giữ nguyên.
DELETE FROM vehicle_reference_images
WHERE image_url LIKE '%/vehicles/references/standard/%';
