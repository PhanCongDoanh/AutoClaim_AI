-- ====================================================================
-- V13: Email / biển số chỉ phải duy nhất trong các bản ghi CHƯA XOÁ
--      + đưa biển số về dạng chuẩn ô tô: 2 số + 1–2 chữ + "-" + (4 số | 3 số.2 số)
--        vd 30A-1234, 92A-112.34, 51LD-123.45
-- Chạy trong 1 transaction (Flyway): lỗi ở bất kỳ bước nào thì không thay đổi gì.
-- Không xoá cứng dòng nào, không sửa booking / phiên kiểm định.
-- ====================================================================

-- 1. Tính dạng chuẩn của mọi biển số --------------------------------------------------------------
--    Bỏ khoảng trắng, "." và "-", viết hoa, rồi tách: 2 số + 1–2 chữ | 4–5 số.
--    Không khớp (biển xe máy, biển nhập sai…) → canonical = NULL: giữ nguyên biển, chỉ liệt kê ở bước 6.
CREATE TEMP TABLE v13_vehicle ON COMMIT DROP AS
SELECT x.vehicle_id,
       x.license_plate,
       x.is_deleted,
       x.created_at,
       CASE
           WHEN m IS NULL THEN NULL
           WHEN length(m[2]) = 5 THEN m[1] || '-' || left(m[2], 3) || '.' || right(m[2], 2)
           ELSE m[1] || '-' || m[2]
       END AS canonical,
       (SELECT count(*) FROM bookings b WHERE b.vehicle_id = x.vehicle_id) AS booking_count
FROM vehicles x
CROSS JOIN LATERAL regexp_match(
        upper(regexp_replace(x.license_plate, '[\s.\-]', '', 'g')),
        '^([0-9]{2}[A-Z]{1,2})([0-9]{4,5})$') AS m;

-- 2. Xe trùng: nhóm theo DẠNG CHUẨN (biển không chuẩn hoá được thì theo nguyên văn), chỉ xe chưa xoá ------------
--    Một nhóm có từ 2 xe trở lên đã có booking → dừng, không tự chọn.
DO $$
DECLARE
    conflicts TEXT;
BEGIN
    SELECT string_agg(plate_group || ' (' || plates || ')', '; ')
    INTO conflicts
    FROM (
        SELECT COALESCE(canonical, license_plate) AS plate_group,
               string_agg(license_plate, ', ' ORDER BY created_at) AS plates
        FROM v13_vehicle
        WHERE is_deleted = FALSE
        GROUP BY COALESCE(canonical, license_plate)
        HAVING count(*) FILTER (WHERE booking_count > 0) >= 2
    ) g;

    IF conflicts IS NOT NULL THEN
        RAISE EXCEPTION 'V13 dừng: các nhóm biển số trùng sau đây có từ 2 xe trở lên đã có booking, cần chọn tay xe giữ lại (xoá mềm các xe còn lại) rồi chạy lại: %', conflicts;
    END IF;
END $$;

--    Mỗi nhóm giữ 1 xe: xe có booking, nếu không có thì xe tạo sớm nhất; các xe còn lại → is_deleted = TRUE.
WITH ranked AS (
    SELECT vehicle_id,
           row_number() OVER (
               PARTITION BY COALESCE(canonical, license_plate)
               ORDER BY (booking_count > 0) DESC, created_at ASC NULLS LAST, vehicle_id
           ) AS rn
    FROM v13_vehicle
    WHERE is_deleted = FALSE
)
UPDATE vehicles v
SET is_deleted = TRUE,
    updated_at = CURRENT_TIMESTAMP
FROM ranked r
WHERE r.vehicle_id = v.vehicle_id
  AND r.rn > 1;

-- 3. Tài khoản trùng email (không phân biệt hoa/thường), chỉ tài khoản chưa xoá -----------------------
--    "Có lịch sử" = xuất hiện ở booking (tạo / giữ CCCD), phiên kiểm định, gia hạn, loại lỗi AI.
CREATE TEMP TABLE v13_user ON COMMIT DROP AS
SELECT x.user_id,
       x.email,
       lower(x.email) AS email_key,
       x.created_at,
       (SELECT count(*) FROM bookings b            WHERE b.created_by    = x.user_id)
     + (SELECT count(*) FROM inspection_sessions s WHERE s.staff_id      = x.user_id)
     + (SELECT count(*) FROM booking_extensions e  WHERE e.extended_by   = x.user_id)
     + (SELECT count(*) FROM damage_detections d   WHERE d.overridden_by = x.user_id)
     + (SELECT count(*) FROM bookings h            WHERE h.cccd_hold_by  = x.user_id) AS history_count
FROM users x
WHERE x.is_deleted = FALSE;

DO $$
DECLARE
    conflicts TEXT;
BEGIN
    SELECT string_agg(email_key || ' (' || emails || ')', '; ')
    INTO conflicts
    FROM (
        SELECT email_key, string_agg(email, ', ' ORDER BY created_at) AS emails
        FROM v13_user
        GROUP BY email_key
        HAVING count(*) FILTER (WHERE history_count > 0) >= 2
    ) g;

    IF conflicts IS NOT NULL THEN
        RAISE EXCEPTION 'V13 dừng: các email trùng sau đây có từ 2 tài khoản trở lên đã có lịch sử, cần chọn tay tài khoản giữ lại (xoá mềm các tài khoản còn lại) rồi chạy lại: %', conflicts;
    END IF;
END $$;

WITH ranked AS (
    SELECT user_id,
           row_number() OVER (
               PARTITION BY email_key
               ORDER BY (history_count > 0) DESC, created_at ASC NULLS LAST, user_id
           ) AS rn
    FROM v13_user
)
UPDATE users u
SET is_deleted = TRUE,
    updated_at = CURRENT_TIMESTAMP
FROM ranked r
WHERE r.user_id = u.user_id
  AND r.rn > 1;

-- 4. Bỏ ràng buộc UNIQUE cũ trên users.email và vehicles.license_plate ---------------------------------------
--    Phải làm TRƯỚC khi đổi biển về dạng chuẩn: ràng buộc cũ tính cả dòng đã xoá, nên một xe đang dùng
--    "92A-11234" không đổi được thành "92A-112.34" khi đã có một xe ĐÃ XOÁ mang đúng "92A-112.34".
--    Tên ràng buộc tra trong pg_constraint (mặc định users_email_key / vehicles_license_plate_key).
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT c.conname, c.conrelid::regclass AS tbl
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND ((c.conrelid = 'users'::regclass AND a.attname = 'email')
            OR (c.conrelid = 'vehicles'::regclass AND a.attname = 'license_plate'))
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    END LOOP;
END $$;

-- 5. Đưa biển số về dạng chuẩn (cả xe đã xoá, để lịch sử hiển thị thống nhất) ---------------------------------
UPDATE vehicles v
SET license_plate = t.canonical,
    updated_at = CURRENT_TIMESTAMP
FROM v13_vehicle t
WHERE t.vehicle_id = v.vehicle_id
  AND t.canonical IS NOT NULL
  AND v.license_plate <> t.canonical;

-- 6. Liệt kê biển không đúng định dạng (giữ nguyên, không sửa) – hiện trong log Flyway dạng "DB: ..." ----------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN SELECT license_plate, is_deleted FROM v13_vehicle WHERE canonical IS NULL ORDER BY license_plate
    LOOP
        RAISE NOTICE 'V13: biển số không đúng định dạng ô tô, giữ nguyên: % (đã xoá: %)', r.license_plate, r.is_deleted;
    END LOOP;
END $$;

-- 7. Duy nhất trong các bản ghi chưa xoá ----------------------------------------------------------------------
--    Tên 2 index được GlobalExceptionHandler dùng để trả thông báo trùng cụ thể.
CREATE UNIQUE INDEX uq_users_email_active ON users (lower(email)) WHERE is_deleted = FALSE;
CREATE UNIQUE INDEX uq_vehicles_license_plate_active ON vehicles (license_plate) WHERE is_deleted = FALSE;
