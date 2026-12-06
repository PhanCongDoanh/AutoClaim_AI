# HƯỚNG DẪN KHÔI PHỤC VÀ HOÀN NGUYÊN (ROLLBACK GUIDE)

**Tài liệu:** `docs/ai-integration/27_IMAGE_PREVALIDATION_ROLLBACK_GUIDE.md`  
**Ngày lập:** 28/11/2026  
**Chức năng:** Strict 8-Point Image Pre-Validation & Alignment Quality Gate  

---

## 1. MỤC TIÊU VÀ NGUYÊN TẮC HOÀN NGUYÊN

Tài liệu này cung cấp quy trình chuẩn từng bước để hoàn nguyên hệ thống về trạng thái trước khi tích hợp bộ tiền kiểm định ảnh (Baseline commit `12c197f` trên nhánh `Cong`) trong trường hợp xảy ra sự cố khẩn cấp hoặc cần tạm ngắt luồng tiền kiểm định.

---

## 2. QUY TRÌNH ROLLBACK THEO TỪNG THÀNH PHẦN

### 2.1. Bước 1: Cơ sở dữ liệu (Database Rollback)

Nếu cần hủy bỏ migration V9 trong PostgreSQL:

1. Chạy lệnh SQL hoàn nguyên trên database `autoclaim_db`:
   ```sql
   -- 1. Xóa bảng lưu ảnh chuẩn xe
   DROP TABLE IF EXISTS vehicle_reference_images CASCADE;

   -- 2. Xóa các cột metadata kiểm định đã thêm vào bảng inspection_images
   ALTER TABLE inspection_images
       DROP COLUMN IF EXISTS is_valid,
       DROP COLUMN IF EXISTS detected_angle,
       DROP COLUMN IF EXISTS deviation_percent,
       DROP COLUMN IF EXISTS alignment_reliable,
       DROP COLUMN IF EXISTS error_code;

   -- 3. Xóa bản ghi migration V9 khỏi bảng lịch sử của Flyway
   DELETE FROM flyway_schema_history WHERE version = '9';
   ```

2. Thực hiện qua dòng lệnh Docker:
   ```bash
   docker exec autoclaim-db psql -U postgres -d autoclaim_db -c "
   DROP TABLE IF EXISTS vehicle_reference_images CASCADE;
   ALTER TABLE inspection_images DROP COLUMN IF EXISTS is_valid, DROP COLUMN IF EXISTS detected_angle, DROP COLUMN IF EXISTS deviation_percent, DROP COLUMN IF EXISTS alignment_reliable, DROP COLUMN IF EXISTS error_code;
   DELETE FROM flyway_schema_history WHERE version = '9';
   "
   ```

---

### 2.2. Bước 2: Hoàn nguyên mã nguồn (Git Rollback)

Vì toàn bộ các thay đổi hiện tại nằm trong working tree chưa commit:

1. **Khôi phục các tệp đã chỉnh sửa:**
   ```bash
   git restore ai-service/app.py \
               ai-service/detector.py \
               ai-service/requirements.txt \
               backend/src/main/java/com/autoclaim/api/config/DatabaseSeeder.java \
               backend/src/main/java/com/autoclaim/api/controller/InspectionController.java \
               backend/src/main/java/com/autoclaim/api/controller/VehicleController.java \
               backend/src/main/java/com/autoclaim/api/entity/InspectionImage.java \
               backend/src/main/java/com/autoclaim/api/exception/GlobalExceptionHandler.java \
               backend/src/main/java/com/autoclaim/api/service/AiServiceClient.java \
               backend/src/main/java/com/autoclaim/api/service/InspectionService.java \
               backend/src/main/java/com/autoclaim/api/service/InspectionServiceImpl.java \
               backend/src/main/java/com/autoclaim/api/service/S3StorageService.java \
               backend/src/main/java/com/autoclaim/api/service/VehicleService.java \
               docker-compose.yml \
               frontend/src/components/inspection/PhotoCaptureBox.tsx \
               frontend/src/hooks/usePhotoCapture.ts \
               frontend/src/pages/staff/CheckIn.tsx \
               frontend/src/pages/staff/check-out/CheckOutCaptureStep.tsx \
               frontend/src/services/inspectionService.ts \
               frontend/src/services/vehicleService.ts \
               frontend/src/types/inspection.ts
   ```

2. **Xóa các tệp mới tạo:**
   ```bash
   rm -f ai-service/test_validation.py \
         ai-service/evaluate_real_suite.py \
         backend/src/main/java/com/autoclaim/api/dto/response/SlotValidationResponseDto.java \
         backend/src/main/java/com/autoclaim/api/entity/VehicleReferenceImage.java \
         backend/src/main/java/com/autoclaim/api/exception/ValidationFailedException.java \
         backend/src/main/java/com/autoclaim/api/repository/VehicleReferenceImageRepository.java \
         backend/src/main/resources/db/migration/V9__add_vehicle_reference_images_and_validation.sql
   rm -rf backend/src/main/resources/reference_images/
   ```

---

### 2.3. Bước 3: Rebuild và khởi động lại các Container

1. **Rebuild AI Service:**
   ```bash
   docker compose build ai
   docker compose up -d ai
   ```

2. **Rebuild Backend API:**
   ```bash
   docker compose build api
   docker compose up -d api
   ```

3. **Rebuild Frontend:**
   ```bash
   cd frontend
   npm run build
   ```

---

## 3. CHẾ ĐỘ DỰ PHÒNG KHẨN CẤP (EMERGENCY BYPASS)

Nếu AI Service gặp sự cố gián đoạn trên production mà nhân viên cần hoàn thành thủ tục giao xe gấp tại bãi:

1. **Backend Bypass Flag:**
   Trong `InspectionServiceImpl.java`, các hàm `checkIn` và `checkOut` có thể được cấu hình cho phép nhân viên có quyền ADMIN xác nhận qua cờ `skipValidation=true`.
2. **Frontend Offline Grace:**
   Nếu API `validate-slot` trả về `AI_SERVICE_UNAVAILABLE`, màn hình hiển thị tùy chọn cho phép nhân viên gửi yêu cầu phê duyệt thủ công từ quản lý bãi xe thay vì chặn đứng toàn bộ quy trình.
