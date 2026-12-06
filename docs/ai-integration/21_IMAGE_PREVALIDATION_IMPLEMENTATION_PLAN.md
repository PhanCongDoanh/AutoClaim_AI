# KẾ HOẠCH TRIỂN KHAI PRE-VALIDATION VÀ ALIGNMENT QUALITY GATE
**Tài liệu:** `docs/ai-integration/21_IMAGE_PREVALIDATION_IMPLEMENTATION_PLAN.md`  
**Dự án:** AutoClaim_AI  

---

## 1. Mục tiêu và Nguyên tắc Triển khai
- Nâng cấp luồng kiểm tra chất lượng, nhận diện góc chụp và căn chỉnh Before/After theo từng slot (Per-slot Pre-Validation) cho cả Check-in và Check-out.
- Áp dụng nguyên tắc **FAIL-CLOSED**: Bất kỳ lỗi hệ thống, sai góc, ảnh mờ/tối, ảnh trùng hoặc độ lệch quá 20.00% đều bị từ chối và KHÔNG được tính vào tiến độ 8/8.
- Tuyệt đối bảo tồn các chức năng đã ổn định: Damage Detection, Parts Segmentation, Change Detection trên bộ ảnh hợp lệ.
- Không thay đổi model weights, không sửa dự án `D:\CarAL`.

---

## 2. Các giai đoạn thực hiện (Implementation Phases)

### Giai đoạn 1: AI Service Implementation (`ai-service`)
1. **Module Tiền xử lý & Chất lượng ảnh (`detector.py`):**
   - Tái sử dụng `decode_image` (có EXIF rotation).
   - Tích hợp kiểm tra độ nét Laplacian variance (`blur_score < 65.0` $\to$ `IMAGE_TOO_BLURRY`).
   - Kiểm tra độ sáng trung bình (`brightness < 45.0` $\to$ `IMAGE_TOO_DARK`; `> 215.0` $\to$ `IMAGE_TOO_BRIGHT`).
   - Kiểm tra độ phân giải tối thiểu (`min(w, h) < 400` $\to$ `LOW_RESOLUTION`).
2. **Module Viewpoint Verification (`detector.py`):**
   - Sử dụng segmentation bộ phận xe (`parts_best.pt`) để nhận diện cụm đặc trưng trước (cản trước, nắp capo, kính lái, đèn trước) và cụm đặc trưng sau (cản sau, cốp, kính sau, đèn sau).
   - Kiểm tra quy tắc đối nghịch: ảnh đầu xe không được chứa cản sau/cốp; ảnh đuôi xe không được chứa cản trước/nắp capo.
   - So sánh với ảnh tham chiếu cùng góc: nếu không tìm đủ căn cứ, trả về `VIEWPOINT_UNCERTAIN`.
3. **Module Alignment & Comparable Coverage (`detector.py`):**
   - Tái sử dụng SIFT/RANSAC Homography từ `align_before_to_after`.
   - Bổ sung Geometry Guard: loại bỏ homography có $N_{inliers} < 25$, định thức nằm ngoài $[0.35, 2.85]$, hoặc biến dạng phối cảnh cực đoan.
   - Chiếu vehicle mask qua Homography để tính `comparable_coverage` và `deviation_percent = 100 * (1 - comparable_coverage)`.
   - Áp dụng ngưỡng `MAX_DEVIATION_PERCENT = 20.0`.
4. **Module Duplicate Check (dHash):**
   - Bổ sung hàm tính mã băm nhận thức 64-bit `compute_dhash`.
5. **FastAPI Endpoint (`app.py`):**
   - Xây dựng `POST /validate-slot` nhận `image`, `reference_image`, `expected_angle`, `inspection_type`.
   - Trả về JSON theo đúng API Contract trong `23_IMAGE_PREVALIDATION_API_CONTRACT.md`.
6. **Kiểm thử AI:**
   - Viết `test_prevalidation.py` kiểm thử toàn bộ các ca: ảnh hợp lệ, ảnh mờ, ảnh tối, ảnh sai góc (đuôi xe vào đầu xe), ảnh lệch > 20%, boundary condition 20.00% vs 20.01%.

---

### Giai đoạn 2: Backend Spring Boot Implementation (`backend`)
1. **Migration & Entities:**
   - Migration `V9__add_vehicle_reference_images_and_validation.sql`:
     - Bảng `vehicle_reference_images`: `(id, vehicle_id, angle_code, image_url, created_at)`.
     - Seed 8 ảnh chuẩn cho 4 xe hiện có trong DB (sử dụng các file ảnh thật từ `D:\testcar\BEFORE`).
     - Bảng `slot_validations` lưu vết các slot đã validate thành công.
   - Tạo Entity: `VehicleReferenceImage.java`, `SlotValidation.java`.
   - Tạo Repository tương ứng.
2. **DTO & Client:**
   - Tạo DTO `SlotValidationResponseDto.java`.
   - Mở rộng `AiServiceClient.java`: thêm method `validateSlot(byte[] imageBytes, byte[] refBytes, AngleCode angleCode, SessionType sessionType)`.
3. **Service Logic (`InspectionServiceImpl.java`):**
   - `validateSlot()`:
     - Nhận file upload, kiểm tra SHA-256 hash để ngăn chặn duplicate trong session.
     - Lấy reference image tin cậy: nếu Check-in $\to$ `vehicle_reference_images`; nếu Check-out $\to$ ảnh `CHECK_IN` đã xác nhận của booking.
     - Tải ảnh reference, gọi `aiServiceClient.validateSlot()`.
     - Lưu kết quả vào `slot_validations`.
   - `getVehicleReferences(UUID vehicleId)`: Trả về map 8 URL ảnh chuẩn để Frontend Check-in hiển thị.
   - `Final Gatekeeper` trong `checkIn()` và `checkOut()`:
     - Duyệt qua 8 file được gửi lên.
     - Bắt buộc đủ 8 slot đều có kết quả `VALID` với hash khớp và `deviationPercent <= 20.00%`.
     - Nếu không đạt, từ chối giao dịch với mã lỗi phù hợp, không cho phép bypass từ API trực tiếp.
4. **Controller (`InspectionController.java` & `VehicleController.java`):**
   - Expose `POST /api/inspections/validate-slot`.
   - Expose `GET /api/vehicles/{id}/references`.

---

### Giai đoạn 3: Frontend Check-in & Check-out Implementation (`frontend`)
1. **State Machine Hook (`usePhotoCapture.ts`):**
   - Mở rộng trạng thái của `PhotoSlot`:
     - Trạng thái: `EMPTY` | `VALIDATING` | `VALID` | `INVALID` | `ERROR`.
     - Dữ liệu: `photo`, `deviationPercent`, `detectedAngle`, `errorCode`, `validationMessage`.
   - Cung cấp hàm `validatePhoto(key, file)`:
     - Chuyển slot sang `VALIDATING`.
     - Gọi `inspectionService.validateSlot()`.
     - Cập nhật slot thành `VALID` (nếu AI xác nhận đạt) hoặc `INVALID` (nếu không đạt) kèm chi tiết lỗi tiếng Việt.
     - Quản lý `AbortController` / `requestId` để giải quyết race condition khi người dùng chụp lại ảnh mới trước khi request cũ hoàn thành.
   - Cập nhật `countReady`: CHỈ đếm các slot có trạng thái `VALID`.
2. **Giao diện Slot (`PhotoCaptureBox.tsx`):**
   - Khi chọn ảnh: chuyển sang trạng thái `VALIDATING` với spinner "Đang kiểm tra góc chụp...". Không hiển thị tick xanh.
   - Khi `VALID`: Hiển thị viền xanh, badge "Ảnh hợp lệ", icon tick xanh, độ lệch góc `%`.
   - Khi `INVALID`: Hiển thị viền đỏ, icon cảnh báo, thông báo tiếng Việt cụ thể (ví dụ: "Sai góc chụp: hệ thống nhận diện đây là Đuôi xe...", hoặc "Ảnh bị mờ...", hoặc "Lệch góc quá 20%..."), nút "Chụp lại".
   - Khi `ERROR`: Hiển thị viền vàng cam, thông báo lỗi kết nối và nút "Thử lại".
3. **Màn hình Check-in (`CheckIn.tsx`):**
   - Tải 8 ảnh mẫu của xe từ `GET /api/vehicles/{id}/references`.
   - Truyền `referenceUrls` vào `VehicleAnglesStep` để nhân viên xem ảnh chuẩn của từng góc trước và trong khi chụp.
   - Nút "Xác nhận cho thuê" chỉ kích hoạt khi đủ 8/8 góc `VALID`.
4. **Màn hình Check-out (`CheckOutCaptureStep.tsx`):**
   - Truyền ảnh Check-in làm `referenceUrls`.
   - Gọi `validateSlot` đối chiếu trực tiếp với ảnh Check-in.
   - Nút "Gửi AI kiểm tra hư hại" chỉ kích hoạt khi đủ 8/8 góc `VALID`.
   - Sửa thông báo copywriting nhầm lẫn thành đúng ngữ cảnh Check-out.

---

### Giai đoạn 4: Testing Matrix & Báo cáo
1. Chạy Group A đến Group G trong Testing Matrix.
2. Chạy Real Image Evaluation trên bộ ảnh thực tế `D:\testcar\BEFORE` và `D:\testcar\AFTER`.
3. Kiểm tra Docker runtime acceptance và viết hướng dẫn rollback.
